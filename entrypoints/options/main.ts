import { DEFAULT_SETTINGS, loadSettings, saveSettings, type ExtensionSettings } from '@/lib/settings';

const t = (key: Parameters<typeof browser.i18n.getMessage>[0]): string =>
  browser.i18n.getMessage(key);

const form = document.getElementById('settings-form') as HTMLFormElement;
const hostEl = document.getElementById('host') as HTMLInputElement;
const portEl = document.getElementById('port') as HTMLInputElement;
const secretEl = document.getElementById('secret') as HTMLInputElement;
const autoSubmitEl = document.getElementById('auto-submit') as HTMLInputElement;
const interceptEl = document.getElementById('intercept-downloads') as HTMLInputElement;
const saveBtn = document.getElementById('save') as HTMLButtonElement;
const testBtn = document.getElementById('test') as HTMLButtonElement;
const statusEl = document.getElementById('status') as HTMLElement;

function readForm(): ExtensionSettings {
  const port = Number.parseInt(portEl.value, 10);
  return {
    host: hostEl.value.trim() || DEFAULT_SETTINGS.host,
    port: Number.isFinite(port) && port > 0 ? port : DEFAULT_SETTINGS.port,
    secret: secretEl.value,
    autoSubmit: autoSubmitEl.checked,
    interceptDownloads: interceptEl.checked,
  };
}

function paintForm(s: ExtensionSettings): void {
  hostEl.value = s.host;
  portEl.value = String(s.port);
  secretEl.value = s.secret;
  autoSubmitEl.checked = s.autoSubmit;
  interceptEl.checked = s.interceptDownloads;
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

void loadSettings().then(paintForm);
