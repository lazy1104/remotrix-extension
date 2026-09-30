import { addDownload, type AddPayload } from './remotrix-api';
import { isSupportedScheme } from './settings';
import { DownloadContext, parseContentDisposition } from './download-context';

interface DownloadItem {
  id: number;
  url: string;
  finalUrl?: string;
  filename?: string;
  referrer?: string;
  state?: string;
}

interface FirefoxResponseDetails {
  url: string;
  responseHeaders?: Array<{ name?: string; value?: string }>;
}

interface OrchestratorHooks {
  cancel: (id: number) => Promise<void>;
  erase: (query: { id: number }) => Promise<void>;
  notify: (title: string, message: string) => Promise<void>;
  readHandledIds: () => Promise<Array<{ id: number; at: number }>>;
  writeHandledIds: (entries: Array<{ id: number; at: number }>) => Promise<void>;
  t: (key: string, ...subs: string[]) => string;
}

type SubmitResult = { action: 'ok'; message: string } | { action: 'skip' };

const REPLAY_TTL_MS = 60 * 60 * 1000;
const MAX_HANDLED = 2000;
const RECENT_URL_TTL_MS = 30 * 1000;

export class DownloadOrchestrator {
  private handled = new Map<number, number>();
  private loaded = false;
  private recentUrls = new Map<string, number>();

  constructor(
    private readonly context: DownloadContext,
    private readonly hooks: OrchestratorHooks,
  ) {}

  async handleCreated(item: DownloadItem): Promise<boolean> {
    if (!item.url || !isSupportedScheme(item.url)) {
      this.log('skip-scheme', { url: item.url, state: item.state });
      return false;
    }
    if (item.id >= 0 && (await this.isHandled(item.id))) {
      this.log('skip-replay', { id: item.id, url: item.url });
      return false;
    }
    if (this.isRecentUrl(item.url)) {
      this.log('skip-recent', { url: item.url });
      return false;
    }

    const result = await this.submit(item);
    if (result.action === 'skip') return false;

    await this.discard(item.id);
    if (item.id >= 0) await this.markHandled(item.id);
    this.markRecentUrl(item.url);
    await this.hooks.notify('Remotrix', result.message);
    return true;
  }

  async handleFirefoxResponse(details: FirefoxResponseDetails): Promise<{ cancel: boolean } | undefined> {
    const disposition = details.responseHeaders?.find(
      (h) => (h.name ?? '').toLowerCase() === 'content-disposition',
    )?.value;
    if (!disposition || !/attachment/i.test(disposition)) return undefined;
    if (!details.url || !isSupportedScheme(details.url)) return undefined;

    const filename = parseContentDisposition(disposition) ?? undefined;
    const item: DownloadItem = {
      id: -1,
      url: details.url,
      finalUrl: details.url,
      filename,
      state: 'in_progress',
    };
    const result = await this.submit(item);
    if (result.action === 'skip') return undefined;

    this.markRecentUrl(item.url);
    await this.hooks.notify('Remotrix', result.message);
    return { cancel: true };
  }

  private async submit(item: DownloadItem): Promise<SubmitResult> {
    const payload = this.context.buildAddPayload(item);
    const result = await addDownload(payload);
    if (!result.ok) {
      const message = this.hooks.t('relayFailed', result.error ?? 'unknown');
      this.log('submit-failed', { url: item.url, error: result.error });
      await this.hooks.notify('Remotrix', message);
      return { action: 'skip' };
    }
    if (result.data?.action === 'added') {
      this.log('submit-added', { url: item.url });
      return { action: 'ok', message: this.hooks.t('relayHandled') };
    }
    if (result.data?.action === 'prompt') {
      this.log('submit-prompt', { url: item.url });
      return { action: 'ok', message: this.hooks.t('relaySent') };
    }
    const message = this.hooks.t('relayIncomplete', result.data?.message ?? 'unknown');
    this.log('submit-other', { url: item.url, msg: result.data?.message });
    await this.hooks.notify('Remotrix', message);
    return { action: 'skip' };
  }

  private async discard(id: number): Promise<void> {
    try {
      await this.hooks.cancel(id);
    } catch {
      /* download already completed — fall through to erase */
    }
    try {
      await this.hooks.erase({ id });
    } catch {
      /* already removed from history */
    }
  }

  private async isHandled(id: number): Promise<boolean> {
    await this.loadHandled();
    return this.handled.has(id);
  }

  private async markHandled(id: number): Promise<void> {
    this.loaded = true;
    this.handled.set(id, Date.now());
    const now = Date.now();
    let entries = [...this.handled.entries()]
      .map(([i, at]) => ({ id: i, at }))
      .filter((e) => now - e.at < REPLAY_TTL_MS);
    if (entries.length > MAX_HANDLED) entries = entries.slice(-MAX_HANDLED);
    this.handled = new Map(entries.map((e) => [e.id, e.at]));
    await this.hooks.writeHandledIds(entries).catch(() => undefined);
  }

  private async loadHandled(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const now = Date.now();
      for (const e of await this.hooks.readHandledIds()) {
        if (now - e.at < REPLAY_TTL_MS) this.handled.set(e.id, e.at);
      }
    } catch {
      /* tolerant: fall back to empty */
    }
  }

  private isRecentUrl(url: string): boolean {
    const at = this.recentUrls.get(url);
    if (at == null) return false;
    if (Date.now() - at >= RECENT_URL_TTL_MS) {
      this.recentUrls.delete(url);
      return false;
    }
    return true;
  }

  private markRecentUrl(url: string): void {
    this.recentUrls.set(url, Date.now());
  }

  private log(decision: string, ctx: Record<string, unknown>): void {
    console.log('[remotrix][download]', decision, ctx);
  }
}