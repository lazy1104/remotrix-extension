import {
  addDownload,
  getStat,
  pauseAll,
  ping,
  resumeAll,
  type AddPayload,
} from '@/lib/remotrix-api';
import { isSupportedScheme, loadSettings, saveSettings } from '@/lib/settings';

const MENU_ID = 'remotrix-download-link';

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
      title: '用 Remotrix 下载',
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
        await notify('Remotrix', `不支持的协议: ${url}`);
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
          await notify('Remotrix', '已添加到下载列表');
        } else if (result.data.action === 'prompt') {
          await notify('Remotrix', '已在 Remotrix 中打开添加对话框');
        } else {
          await notify('Remotrix', `错误: ${result.data.message ?? '未知错误'}`);
        }
      } else {
        await notify('Remotrix', `提交失败: ${result.error ?? '未知错误'}`);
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
                sendResponse({ ok: false, error: '未知消息类型' });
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
    downloadsApi?.onCreated?.addListener?.((item) => {
      void (async () => {
        const settings = await loadSettings();
        if (!settings.interceptDownloads) return;
        const url = item.url;
        if (!url || !url.startsWith('http')) return;
        if (!isSupportedScheme(url)) return;
        if (!downloadsApi) return;
        const result = await addDownload({ url }, settings);
        if (result.ok && result.data?.action === 'added') {
          try {
            await downloadsApi.removeFile(item.id);
          } catch {
            try {
              await downloadsApi.cancel(item.id);
            } catch (err) {
              console.warn('[remotrix] discard download failed:', err);
            }
          }
          await notify('Remotrix', '已接管浏览器下载');
        }
      })();
    });
  } catch (err) {
    console.error('[remotrix] background init failed:', err);
  }
});