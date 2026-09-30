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
}

export class DownloadOrchestrator {
  constructor(
    private readonly context: DownloadContext,
    private readonly hooks: OrchestratorHooks,
  ) {}

  async handleCreated(item: DownloadItem): Promise<boolean> {
    if (item.state && item.state !== 'in_progress') return false;
    if (!item.url || !isSupportedScheme(item.url)) return false;

    const submitted = await this.submit(item);
    if (!submitted) return false;

    await this.discard(item.id);
    await this.hooks.notify('Remotrix', '已接管浏览器下载');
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
    const submitted = await this.submit(item);
    if (!submitted) return undefined;

    await this.hooks.notify('Remotrix', '已接管附件下载');
    return { cancel: true };
  }

  private async submit(item: DownloadItem): Promise<AddPayload | null> {
    const payload = this.context.buildAddPayload(item);
    const result = await addDownload(payload);
    if (!result.ok) {
      await this.hooks.notify('Remotrix', `下载转交失败（已交给浏览器接管）: ${result.error ?? '未知错误'}`);
      return null;
    }
    if (result.data?.action !== 'added') {
      await this.hooks.notify('Remotrix', `下载转交未完成（已交给浏览器接管）: ${result.data?.message ?? '未知返回'}`);
      return null;
    }
    return payload;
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
}