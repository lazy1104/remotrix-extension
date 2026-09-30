import {
  addDownload,
  getStat,
  pauseAll,
  ping,
  resumeAll,
  type AddPayload,
} from '@/lib/remotrix-api';
import { isSupportedScheme, loadSettings, saveSettings } from '@/lib/settings';
import { DownloadContext, type WebRequestLike } from '@/lib/download-context';
import { DownloadOrchestrator } from '@/lib/download-orchestrator';

const MENU_ID = 'remotrix-download-link';

type MessageKey = Parameters<typeof browser.i18n.getMessage>[0];
const t = (key: MessageKey, ...subs: string[]): string =>
  browser.i18n.getMessage(key, subs);

interface MenuMessage {
  type: 'remotrix/add-from-context';
  payload: AddPayload;
  autoSubmit: boolean;
}

interface SettingsMessage {
  type: 'remotrix/settings/get';
}

interface SaveSettingsMessage {
  type: 'remotrix/settings/save';
  settings: Parameters<typeof saveSettings>[0];
}

interface PingMessage {
  type: 'remotrix/ping';
}

interface StatMessage {
  type: 'remotrix/stat';
}

interface PauseMessage {
  type: 'remotrix/pause-all';
}

interface ResumeMessage {
  type: 'remotrix/resume-all';
}

interface AddMessage {
  type: 'remotrix/add';
  payload: AddPayload;
}

type BackgroundRequest =
  | MenuMessage
  | SettingsMessage
  | SaveSettingsMessage
  | PingMessage
  | StatMessage
  | PauseMessage
  | ResumeMessage
  | AddMessage;

const b: typeof browser | undefined =
  typeof browser !== 'undefined'
    ? browser
    : typeof globalThis !== 'undefined' && (globalThis as { chrome?: typeof browser }).chrome
      ? ((globalThis as { chrome?: typeof browser }).chrome as typeof browser)
      : undefined;

if (!b) {
  console.warn('[remotrix] no browser/chrome global — background will be inert');
}

async function notify(title: string, message: string): Promise<void> {
  if (!b) return;
  try {
    await b.notifications.create({
      type: 'basic',
      iconUrl: b.runtime.getURL('icon/icon-48.png' as never),
      title,
      message,
    });
  } catch (err) {
    console.warn('[remotrix] notification failed:', err);
  }
}

async function ensureContextMenu(): Promise<void> {
  if (!b) return;
  try {
    await b.contextMenus.removeAll();
    await b.contextMenus.create({
      id: MENU_ID,
      title: t('menuDownload'),
      contexts: ['link'],
    });
  } catch (err) {
    console.warn('[remotrix] ensureContextMenu failed:', err);
  }
}

export default defineBackground(() => {
  try {
    if (!b) return;

    b.runtime.onInstalled.addListener(() => {
      void ensureContextMenu();
    });

    void ensureContextMenu();

    b.contextMenus.onClicked.addListener(async (info) => {
      if (info.menuItemId !== MENU_ID) return;
      const url = info.linkUrl;
      if (!url) return;
      if (!isSupportedScheme(url)) {
        await notify('Remotrix', `${t('unsupportedProtocol')}${url}`);
        return;
      }
      const settings = await loadSettings();
      let referer: string | undefined;
      try {
        const parsed = new URL(url);
        referer = `${parsed.origin}/`;
      } catch {
        referer = undefined;
      }
      const result = await addDownload({ url, referer }, settings);
      if (result.ok && result.data) {
        if (result.data.action === 'added') {
          await notify('Remotrix', t('addedToQueue'));
        } else if (result.data.action === 'prompt') {
          await notify('Remotrix', t('openedAddDialog'));
        } else {
          await notify('Remotrix', `${t('errorPrefix')}${result.data.message ?? t('unknownError')}`);
        }
      } else {
        await notify('Remotrix', `${t('submitFailed')}${result.error ?? t('unknownError')}`);
      }
    });

    b.runtime.onMessage.addListener(
      (message: BackgroundRequest, _sender, sendResponse): boolean | undefined => {
        (async () => {
          try {
            switch (message.type) {
              case 'remotrix/settings/get':
                sendResponse({ ok: true, data: await loadSettings() });
                return;
              case 'remotrix/settings/save':
                await saveSettings(message.settings);
                sendResponse({ ok: true });
                return;
              case 'remotrix/ping':
                sendResponse(await ping());
                return;
              case 'remotrix/stat':
                sendResponse(await getStat());
                return;
              case 'remotrix/pause-all':
                sendResponse(await pauseAll());
                return;
              case 'remotrix/resume-all':
                sendResponse(await resumeAll());
                return;
              case 'remotrix/add':
              case 'remotrix/add-from-context':
                sendResponse(await addDownload(message.payload));
                return;
              default: {
                const exhaustive: never = message;
                void exhaustive;
                sendResponse({ ok: false, error: t('unknownMessageType') });
              }
            }
          } catch (err) {
            sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
          }
        })();
        return true;
      },
    );

    const downloadsApi = b.downloads as typeof browser.downloads | undefined;
    const HANDLED_KEY = 'remotrix.handledDownloadIds';
    const context = new DownloadContext();
    const orchestrator = new DownloadOrchestrator(context, {
      cancel: async (id) => {
        await downloadsApi?.cancel(id);
      },
      erase: async (query) => {
        await downloadsApi?.erase(query);
      },
      notify,
      readHandledIds: async () => {
        const stored = await b.storage?.local?.get(HANDLED_KEY);
        const raw = stored?.[HANDLED_KEY];
        return Array.isArray(raw) ? (raw as Array<{ id: number; at: number }>) : [];
      },
      writeHandledIds: async (entries) => {
        await b.storage?.local?.set({ [HANDLED_KEY]: entries });
      },
    });

    const isFirefox = (import.meta.env as { FIREFOX?: boolean }).FIREFOX === true;
    const isChrome = (import.meta.env as { CHROME?: boolean }).CHROME === true;

    context.registerListeners(b.webRequest as unknown as WebRequestLike | undefined);

    const setShelfHidden = async (hidden: boolean): Promise<void> => {
      if (!isChrome || !downloadsApi) return;
      const uiTyper = downloadsApi as unknown as {
        setUIOptions?: (opts: { enabled: boolean }) => Promise<void>;
      };
      await uiTyper.setUIOptions?.({ enabled: !hidden }).catch(() => undefined);
    };

    if (isFirefox) {
      type FirefoxHeadersReceived = {
        addListener: (
          cb: (
            details: { url: string; responseHeaders?: Array<{ name?: string; value?: string }> },
          ) => Promise<{ cancel: boolean } | undefined>,
          filter: { urls: string[]; types?: string[] },
          extraInfoSpec?: string[],
        ) => void;
      };
      const ffApi = b.webRequest as unknown as { onHeadersReceived?: FirefoxHeadersReceived };
      try {
        ffApi.onHeadersReceived?.addListener(
          (details) => orchestrator.handleFirefoxResponse(details),
          { urls: ['http://*/*', 'https://*/*'], types: ['main_frame', 'sub_frame'] },
          ['blocking', 'responseHeaders'],
        );
      } catch (err) {
        console.warn('[remotrix][download] firefox response hook failed:', err);
      }
    }

    const applySettings = async (): Promise<void> => {
      const settings = await loadSettings();
      context.enabled = settings.interceptDownloads;
      await setShelfHidden(settings.interceptDownloads);
    };

    b.storage?.onChanged?.addListener((changes, area) => {
      if (area !== 'local') return;
      if (!(changes['remotrix.settings']?.newValue)) return;
      void applySettings();
    });

    void applySettings();

    downloadsApi?.onCreated?.addListener((item) => {
      void (async () => {
        const settings = await loadSettings();
        console.log('[remotrix][download] created', {
          url: item.url,
          state: item.state,
          intercept: settings.interceptDownloads,
        });
        if (!settings.interceptDownloads) return;
        await orchestrator.handleCreated({
          id: item.id,
          url: item.url,
          finalUrl: item.finalUrl,
          filename: item.filename,
          referrer: item.referrer,
          state: item.state,
        });
      })();
    });
  } catch (err) {
    console.error('[remotrix] background init failed:', err);
  }
});