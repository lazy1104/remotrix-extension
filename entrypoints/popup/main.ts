import type { StatResponse } from '@/lib/remotrix-api';
import { applyI18n } from '@/lib/dom-i18n';
import { formatCount, formatSpeed } from '@/lib/stat-format';
import type { ExtensionSettings } from '@/lib/settings';

applyI18n();

const dot = document.getElementById('status-dot') as HTMLElement;
const dlSpeed = document.getElementById('download-speed') as HTMLElement;
const ulSpeed = document.getElementById('upload-speed') as HTMLElement;
const numActive = document.getElementById('num-active') as HTMLElement;
const numWaiting = document.getElementById('num-waiting') as HTMLElement;
const numStopped = document.getElementById('num-stopped') as HTMLElement;
const pauseBtn = document.getElementById('pause-all') as HTMLButtonElement;
const resumeBtn = document.getElementById('resume-all') as HTMLButtonElement;
const openOptions = document.getElementById('open-options') as HTMLButtonElement;
const interceptEl = document.getElementById('intercept-downloads') as HTMLInputElement;

let currentSettings: ExtensionSettings | null = null;
let settingsLoading = false;

const REFRESH_INTERVAL_MS = 1000;
let refreshing = false;
let actionBusy = false;

interceptEl.disabled = true;

function resetActionButtons(): void {
  pauseBtn.disabled = false;
  resumeBtn.disabled = false;
}

function setState(state: 'ok' | 'warn' | 'err' | 'unknown'): void {
  dot.dataset.state = state;
}

function paintStat(stat: StatResponse): void {
  dlSpeed.textContent = formatSpeed(Number(stat.downloadSpeed));
  ulSpeed.textContent = formatSpeed(Number(stat.uploadSpeed));
  numActive.textContent = formatCount(Number(stat.numActive));
  numWaiting.textContent = formatCount(Number(stat.numWaiting));
  numStopped.textContent = formatCount(Number(stat.numStopped));
}

async function refreshStat(): Promise<void> {
  if (refreshing) return;
  refreshing = true;
  try {
    const res = await browser.runtime.sendMessage({ type: 'remotrix/stat' });
    if (res?.ok && res.data) {
      paintStat(res.data as StatResponse);
      setState('ok');
      if (!actionBusy) resetActionButtons();
      if (!currentSettings) void ensureSettings();
    } else {
      setState('err');
      pauseBtn.disabled = true;
      resumeBtn.disabled = true;
    }
  } catch {
    setState('err');
    pauseBtn.disabled = true;
    resumeBtn.disabled = true;
  } finally {
    refreshing = false;
  }
}

async function callAction(type: 'remotrix/pause-all' | 'remotrix/resume-all'): Promise<void> {
  actionBusy = true;
  pauseBtn.disabled = true;
  resumeBtn.disabled = true;
  try {
    const res = await browser.runtime.sendMessage({ type });
    if (res?.ok) {
      await refreshStat();
    } else {
      setState('err');
    }
  } catch {
    setState('err');
  } finally {
    actionBusy = false;
    if (dot.dataset.state === 'ok') resetActionButtons();
  }
}

async function loadSettings(): Promise<ExtensionSettings | null> {
  try {
    const res = await browser.runtime.sendMessage({ type: 'remotrix/settings/get' });
    if (res?.ok && res.data) {
      return res.data as ExtensionSettings;
    }
  } catch {
    /* background unavailable */
  }
  return null;
}

async function ensureSettings(): Promise<void> {
  if (currentSettings || settingsLoading) return;
  settingsLoading = true;
  const settings = await loadSettings();
  settingsLoading = false;
  if (!settings) return;
  currentSettings = settings;
  interceptEl.checked = settings.interceptDownloads;
  interceptEl.disabled = false;
}

interceptEl.addEventListener('change', async () => {
  if (!currentSettings) {
    interceptEl.checked = !interceptEl.checked;
    return;
  }
  const next = { ...currentSettings, interceptDownloads: interceptEl.checked };
  const previous = currentSettings.interceptDownloads;
  interceptEl.disabled = true;
  try {
    const res = await browser.runtime.sendMessage({
      type: 'remotrix/settings/save',
      settings: next,
    });
    if (res?.ok) {
      currentSettings = next;
    } else {
      interceptEl.checked = previous;
    }
  } catch {
    interceptEl.checked = previous;
  } finally {
    interceptEl.disabled = false;
  }
});

openOptions.addEventListener('click', () => {
  void browser.runtime.openOptionsPage();
});

const openApp = document.getElementById('open-app') as HTMLButtonElement;
openApp.addEventListener('click', async () => {
  openApp.disabled = true;
  try {
    let pingOk = false;
    try {
      const pingRes = await browser.runtime.sendMessage({ type: 'remotrix/ping' });
      pingOk = Boolean(pingRes?.ok);
    } catch {
      pingOk = false;
    }
    if (!pingOk) {
      await browser.tabs.create({ url: 'remotrix://open' }).catch(() => undefined);
      return;
    }
    let wakeError: string | undefined;
    try {
      const wakeRes = await browser.runtime.sendMessage({ type: 'remotrix/wake' });
      if (!wakeRes?.ok) {
        wakeError = wakeRes?.error ?? browser.i18n.getMessage('unknownError');
      }
    } catch (err) {
      wakeError = err instanceof Error ? err.message : String(err);
    }
    if (wakeError) {
      await browser.runtime
        .sendMessage({
          type: 'remotrix/notify',
          title: 'Remotrix',
          message: browser.i18n.getMessage('openAppWakeFailed', wakeError),
        })
        .catch(() => undefined);
    }
  } finally {
    openApp.disabled = false;
    window.close();
  }
});

pauseBtn.addEventListener('click', () => void callAction('remotrix/pause-all'));
resumeBtn.addEventListener('click', () => void callAction('remotrix/resume-all'));

void (async () => {
  await ensureSettings();
  await refreshStat();
  setInterval(() => void refreshStat(), REFRESH_INTERVAL_MS);
})();