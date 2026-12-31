import {
  addDownload,
  getStat,
  pauseAll,
  ping,
  resumeAll,
  wake,
} from '@/lib/remotrix-api';
import { isSupportedScheme, loadSettings, saveSettings, type ExtensionSettings } from '@/lib/settings';
import { DownloadContext, type WebRequestLike } from '@/lib/download-context';
import { DownloadOrchestrator } from '@/lib/download-orchestrator';

const MENU_ID = 'remotrix-download-link';

const STALE_REPLAY_MAX_AGE_MS = 5 * 60 * 1000;

function isFreshDownload(startTime: string | undefined): boolean {
  if (!startTime) return false;
  const startedAt = Date.parse(startTime);
  if (!Number.isFinite(startedAt)) return false;
  return Date.now() - startedAt <= STALE_REPLAY_MAX_AGE_MS;
}

const b: typeof browser | undefined =
  typeof browser !== 'undefined'
    ? browser
    : typeof globalThis !== 'undefined' && (globalThis as { chrome?: typeof browser }).chrome
      ? ((globalThis as { chrome?: typeof browser }).chrome as typeof browser)
      : undefined;

if (!b) {
  console.warn('[remotrix] no browser/chrome global — background will be inert');
}

type MessageKey = Parameters<NonNullable<typeof b>['i18n']['getMessage']>[0];
const t = (key: MessageKey, ...subs: string[]): string =>
  b ? b.i18n.getMessage(key, subs) : '';

interface SettingsMessage {
  type: 'remotrix/settings/get';
}

interface SaveSettingsMessage {
  type: 'remotrix/settings/save';
  settings: Parameters<typeof saveSettings>[0];
}

interface PingMessage {
  type: 'remotrix/ping';
  settings?: ExtensionSettings;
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

interface WakeMessage {
  type: 'remotrix/wake';
}

interface NotifyMessage {
  type: 'remotrix/notify';
  title: string;
  message: string;
}

type BackgroundRequest =
  | SettingsMessage
  | SaveSettingsMessage
  | PingMessage
  | StatMessage
  | PauseMessage
  | ResumeMessage
  | WakeMessage
  | NotifyMessage;

async function notify(title: string, message: string): Promise<void> {
  if (!b) return;
  try {
    await b.notifications.create({
      type: 'basic',
      iconUrl: (b.runtime as { getURL: (path: string) => string }).getURL('icon/icon-48.png'),
      title,
      message,
    });
  } catch (err) {
    console.warn('[remotrix] notification failed:', err);
  }
}

let contextMenuTask: Promise<void> | undefined;

function ensureContextMenu(): Promise<void> {
  contextMenuTask ??= createContextMenu();
  return contextMenuTask;
}

async function createContextMenu(): Promise<void> {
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
        if (info.pageUrl) {
          const page = new URL(info.pageUrl);
          page.hash = '';
          referer = page.href;
        } else {
          referer = `${new URL(url).origin}/`;
        }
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
                sendResponse(await ping(message.settings));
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
              case 'remotrix/wake':
                sendResponse(await wake());
                return;
              case 'remotrix/notify':
                await notify(message.title, message.message);
                sendResponse({ ok: true });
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
      t: (key, ...subs) => t(key as MessageKey, ...subs),
    });

    const isFirefox = (import.meta.env as { FIREFOX?: boolean }).FIREFOX === true;
    const isChrome = (import.meta.env as { CHROME?: boolean }).CHROME === true;

    context.registerListeners(b.webRequest as unknown as WebRequestLike | undefined);

    const setShelfHidden = async (hidden: boolean): Promise<void> => {
      if (!isChrome || !downloadsApi) return;
      const uiTyper = downloadsApi as unknown as {
        setUIOptions?: (opts: { enabled: boolean }) => Promise<void> | void;
      };
      try {
        await uiTyper.setUIOptions?.({ enabled: !hidden });
      } catch {
        /* ignore */
      }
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
          async (details) => {
            const s = await loadSettings();
            if (!s.interceptDownloads) return undefined;
            return orchestrator.handleFirefoxResponse(details, s.minimumFileSize, s.useAppDownloadPath);
          },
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
      if (!changes['remotrix.settings']) return;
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
        if (item.state && item.state !== 'in_progress' && !isFreshDownload(item.startTime)) {
          console.log('[remotrix][download] skip-stale', {
            url: item.url,
            state: item.state,
            startTime: item.startTime,
          });
          return;
        }
        if (!settings.interceptDownloads) return;
        await orchestrator.handleCreated(
          {
            id: item.id,
            url: item.url,
            finalUrl: item.finalUrl,
            filename: item.filename,
            referrer: item.referrer,
            state: item.state,
            totalBytes: item.totalBytes,
          },
          settings.minimumFileSize,
          settings.useAppDownloadPath,
        );
      })();
    });
  } catch (err) {
    console.error('[remotrix] background init failed:', err);
  }
});