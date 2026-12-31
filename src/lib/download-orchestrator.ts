import { addDownload, type AddPayload } from './remotrix-api';
import { isSupportedScheme, type MinimumFileSizeSettings } from './settings';
import { DownloadContext, normalizeUrl, parseContentDisposition } from './download-context';

interface DownloadItem {
  id: number;
  url: string;
  finalUrl?: string;
  filename?: string;
  referrer?: string;
  state?: string;
  totalBytes?: number;
  contentLength?: number;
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

  async handleCreated(item: DownloadItem, cfg: MinimumFileSizeSettings, useAppDownloadPath: boolean): Promise<boolean> {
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
    if (!this.shouldInterceptBySize(item, cfg)) {
      this.log('skip-min-size', { url: item.url });
      return false;
    }

    const result = await this.submit(item, !useAppDownloadPath);
    if (result.action === 'skip') return false;

    await this.discard(item.id);
    if (item.id >= 0) await this.markHandled(item.id);
    this.markRecentUrl(item.url);
    await this.hooks.notify('Remotrix', result.message);
    return true;
  }

  async handleFirefoxResponse(
    details: FirefoxResponseDetails,
    cfg: MinimumFileSizeSettings,
    useAppDownloadPath: boolean,
  ): Promise<{ cancel: boolean } | undefined> {
    const responseHeaders = details.responseHeaders ?? [];
    const disposition = responseHeaders.find(
      (h) => (h.name ?? '').toLowerCase() === 'content-disposition',
    )?.value;
    if (!disposition || !/attachment/i.test(disposition)) return undefined;
    if (!details.url || !isSupportedScheme(details.url)) return undefined;
    if (this.isRecentUrl(details.url)) {
      this.log('skip-recent', { url: details.url });
      return undefined;
    }

    const length = responseHeaders.find((h) => (h.name ?? '').toLowerCase() === 'content-length')?.value;
    const contentLength = length ? Number.parseInt(length, 10) : undefined;
    const filename = parseContentDisposition(disposition) ?? undefined;
    const item: DownloadItem = {
      id: -1,
      url: details.url,
      finalUrl: details.url,
      filename,
      state: 'in_progress',
      contentLength: contentLength !== undefined && Number.isFinite(contentLength) && contentLength >= 0
        ? contentLength
        : undefined,
    };
    if (!this.shouldInterceptBySize(item, cfg)) {
      this.log('skip-min-size', { url: details.url });
      return undefined;
    }
    const result = await this.submit(item, !useAppDownloadPath);
    if (result.action === 'skip') return undefined;

    this.markRecentUrl(item.url);
    await this.hooks.notify('Remotrix', result.message);
    return { cancel: true };
  }

  private shouldInterceptBySize(item: DownloadItem, cfg: MinimumFileSizeSettings): boolean {
    if (!cfg.enabled || cfg.sizeMb <= 0) return true;
    const explicit = item.contentLength ?? -1;
    const captured = this.context.getContentLength(normalizeUrl(item.finalUrl ?? item.url));
    const capturedFromUrl = explicit >= 0 ? undefined : this.context.getContentLength(normalizeUrl(item.url));
    const knownSize: number | null =
      explicit >= 0
        ? explicit
        : captured !== undefined
          ? captured
          : capturedFromUrl !== undefined
            ? capturedFromUrl
            : (item.totalBytes ?? -1) > 0
              ? (item.totalBytes as number)
              : null;
    if (knownSize === null) return cfg.unknownSizeAction !== 'skip';
    return knownSize >= cfg.sizeMb * 1024 * 1024;
  }

  private async submit(item: DownloadItem, sendPath: boolean): Promise<SubmitResult> {
    const payload = this.context.buildAddPayload(item, { sendPath });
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
    const now = Date.now();
    for (const [key, at] of this.recentUrls) {
      if (now - at >= RECENT_URL_TTL_MS) this.recentUrls.delete(key);
    }
    this.recentUrls.set(url, now);
  }

  private log(decision: string, ctx: Record<string, unknown>): void {
    console.log('[remotrix][download]', decision, ctx);
  }
}