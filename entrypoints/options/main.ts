import { applyI18n } from '@/lib/dom-i18n';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  type ExtensionSettings,
  type MinimumSizeAction,
} from '@/lib/settings';

applyI18n();

const t = (key: Parameters<typeof browser.i18n.getMessage>[0]): string =>
  browser.i18n.getMessage(key);

const form = document.getElementById('settings-form') as HTMLFormElement;
const hostEl = document.getElementById('host') as HTMLInputElement;
const portEl = document.getElementById('port') as HTMLInputElement;
const secretEl = document.getElementById('secret') as HTMLInputElement;
const autoSubmitEl = document.getElementById('auto-submit') as HTMLInputElement;
const interceptEl = document.getElementById('intercept-downloads') as HTMLInputElement;
const useAppDownloadPathEl = document.getElementById('use-app-download-path') as HTMLInputElement;
const minSizeEnabledEl = document.getElementById('min-size-enabled') as HTMLInputElement;
const minSizeMbEl = document.getElementById('min-size-mb') as HTMLInputElement;
const unknownSizeActionEl = document.getElementById('unknown-size-action') as HTMLSelectElement;
const saveBtn = document.getElementById('save') as HTMLButtonElement;
const testBtn = document.getElementById('test') as HTMLButtonElement;
const statusEl = document.getElementById('status') as HTMLElement;

function readForm(): ExtensionSettings {
  const port = Number.parseInt(portEl.value, 10);
  const minSizeMb = Number.parseInt(minSizeMbEl.value, 10);
  const unknownSizeAction: MinimumSizeAction =
    unknownSizeActionEl.value === 'skip' ? 'skip' : 'intercept';
  return {
    host: hostEl.value.trim() || DEFAULT_SETTINGS.host,
    port: Number.isFinite(port) && port > 0 ? port : DEFAULT_SETTINGS.port,
    secret: secretEl.value,
    autoSubmit: autoSubmitEl.checked,
    interceptDownloads: interceptEl.checked,
    useAppDownloadPath: useAppDownloadPathEl.checked,
    minimumFileSize: {
      enabled: minSizeEnabledEl.checked,
      sizeMb: Number.isFinite(minSizeMb) && minSizeMb >= 0 ? minSizeMb : DEFAULT_SETTINGS.minimumFileSize.sizeMb,
      unknownSizeAction,
    },
  };
}

function paintForm(s: ExtensionSettings): void {
  hostEl.value = s.host;
  portEl.value = String(s.port);
  secretEl.value = s.secret;
  autoSubmitEl.checked = s.autoSubmit;
  interceptEl.checked = s.interceptDownloads;
  useAppDownloadPathEl.checked = s.useAppDownloadPath;
  minSizeEnabledEl.checked = s.minimumFileSize.enabled;
  minSizeMbEl.value = String(s.minimumFileSize.sizeMb);
  unknownSizeActionEl.value = s.minimumFileSize.unknownSizeAction;
  syncMinSizeDisabled();
}

function syncMinSizeDisabled(): void {
  const disabled = !minSizeEnabledEl.checked;
  minSizeMbEl.disabled = disabled;
  unknownSizeActionEl.disabled = disabled;
}

function setStatus(text: string, kind: 'ok' | 'err' | '' = ''): void {
  statusEl.textContent = text;
  statusEl.className = `status ${kind}`;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const next = readForm();
  saveBtn.disabled = true;
  try {
    await saveSettings(next);
    setStatus(t('saved'), 'ok');
  } catch (err) {
    setStatus(`${t('saveFailed')}${err instanceof Error ? err.message : String(err)}`, 'err');
  } finally {
    saveBtn.disabled = false;
  }
});

testBtn.addEventListener('click', async () => {
  testBtn.disabled = true;
  setStatus(t('testing'));
  try {
    const next = readForm();
    const res = await browser.runtime.sendMessage({ type: 'remotrix/ping', settings: next });
    if (res?.ok && res.data) {
      setStatus(`${t('connectedVersion')}${(res.data as { version: string }).version}`, 'ok');
    } else {
      setStatus(`${t('connFailed')}${res?.error ?? t('unknownError')}`, 'err');
    }
  } catch (err) {
    setStatus(`${t('connFailed')}${err instanceof Error ? err.message : String(err)}`, 'err');
  } finally {
    testBtn.disabled = false;
  }
});

minSizeEnabledEl.addEventListener('change', syncMinSizeDisabled);

void loadSettings().then(paintForm);
