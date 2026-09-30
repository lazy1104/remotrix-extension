import type { StatResponse } from '@/lib/remotrix-api';
import { formatCount, formatSpeed } from '@/lib/stat-format';
import type { ExtensionSettings } from '@/lib/settings';

const dot = document.getElementById('status-dot') as HTMLElement;
const dlSpeed = document.getElementById('download-speed') as HTMLElement;
const ulSpeed = document.getElementById('upload-speed') as HTMLElement;
const numActive = document.getElementById('num-active') as HTMLElement;
const numWaiting = document.getElementById('num-waiting') as HTMLElement;
const numStopped = document.getElementById('num-stopped') as HTMLElement;
const numStoppedTotal = document.getElementById('num-stopped-total') as HTMLElement;
const message = document.getElementById('message') as HTMLElement;
const pauseBtn = document.getElementById('pause-all') as HTMLButtonElement;
const resumeBtn = document.getElementById('resume-all') as HTMLButtonElement;
const openOptions = document.getElementById('open-options') as HTMLAnchorElement;
const interceptEl = document.getElementById('intercept-downloads') as HTMLInputElement;

let currentSettings: ExtensionSettings | null = null;

function setState(state: 'ok' | 'warn' | 'err' | 'unknown', text?: string): void {
  dot.dataset.state = state;
  if (text) {
    message.textContent = text;
    message.hidden = false;
    message.className = `message ${state === 'ok' ? 'info' : ''}`;
  } else {
    message.hidden = true;
  }
}

function paintStat(stat: StatResponse): void {
  dlSpeed.textContent = formatSpeed(Number(stat.downloadSpeed));
  ulSpeed.textContent = formatSpeed(Number(stat.uploadSpeed));
  numActive.textContent = formatCount(Number(stat.numActive));
  numWaiting.textContent = formatCount(Number(stat.numWaiting));
  numStopped.textContent = formatCount(Number(stat.numStopped));
  numStoppedTotal.textContent = formatCount(Number(stat.numStoppedTotal));
}

async function refreshStat(): Promise<void> {
  const res = await browser.runtime.sendMessage({ type: 'remotrix/stat' });
  if (res?.ok && res.data) {
    paintStat(res.data as StatResponse);
    setState('ok');
  } else {
    setState('err', res?.error ?? '无法读取统计');
    pauseBtn.disabled = true;
    resumeBtn.disabled = true;
  }
}

async function callAction(type: 'remotrix/pause-all' | 'remotrix/resume-all'): Promise<void> {
  pauseBtn.disabled = true;
  resumeBtn.disabled = true;
  const res = await browser.runtime.sendMessage({ type });
  if (res?.ok) {
    setState('ok', type === 'remotrix/pause-all' ? '已暂停全部任务' : '已恢复全部任务');
    await refreshStat();
  } else {
    setState('err', res?.error ?? '操作失败');
  }
  pauseBtn.disabled = false;
  resumeBtn.disabled = false;
}

async function loadSettings(): Promise<ExtensionSettings | null> {
  const res = await browser.runtime.sendMessage({ type: 'remotrix/settings/get' });
  if (res?.ok && res.data) {
    return res.data as ExtensionSettings;
  }
  return null;
}

interceptEl.addEventListener('change', async () => {
  if (!currentSettings) return;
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
      setState('ok', next.interceptDownloads ? '已开启接管浏览器下载' : '已关闭接管浏览器下载');
    } else {
      interceptEl.checked = previous;
      setState('err', res?.error ?? '保存失败');
    }
  } catch (err) {
    interceptEl.checked = previous;
    setState('err', err instanceof Error ? err.message : String(err));
  } finally {
    interceptEl.disabled = false;
  }
});

openOptions.addEventListener('click', (e) => {
  e.preventDefault();
  void browser.runtime.openOptionsPage();
});

pauseBtn.addEventListener('click', () => void callAction('remotrix/pause-all'));
resumeBtn.addEventListener('click', () => void callAction('remotrix/resume-all'));

void (async () => {
  const settings = await loadSettings();
  if (settings) {
    currentSettings = settings;
    interceptEl.checked = settings.interceptDownloads;
  }
  await refreshStat();
})();