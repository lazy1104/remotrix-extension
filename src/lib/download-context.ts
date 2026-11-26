import type { AddPayload } from './remotrix-api';
import { isSupportedScheme } from './settings';

interface RequestHeaderCapture {
  cookie?: string;
  userAgent?: string;
  requestHeaders: Array<{ name: string; value: string }>;
  capturedAt: number;
}

interface FilenameCapture {
  filename: string;
  capturedAt: number;
}

interface ContentLengthCapture {
  size: number;
  capturedAt: number;
}

interface DownloadItemRef {
  url: string;
  finalUrl?: string;
  filename?: string;
  referrer?: string;
}

type WebRequestLike = {
  onBeforeSendHeaders?: {
    addListener: (
      cb: (details: { url: string; requestHeaders?: Array<{ name?: string; value?: string }> }) => void,
      filter: { urls: string[] },
      extraInfoSpec?: string[],
    ) => void;
  };
  onHeadersReceived?: {
    addListener: (
      cb: (details: {
        url: string;
        responseHeaders?: Array<{ name?: string; value?: string }>;
      }) => void | Promise<void>,
      filter: { urls: string[] },
      extraInfoSpec?: string[],
    ) => void;
  };
};

export type { WebRequestLike };

const CAPTURE_TTL_MS = 5 * 60 * 1000;
const MAX_CAPTURES = 512;
const ALL_HTTP_URLS = ['http://*/*', 'https://*/*'];

export function normalizeUrl(url: string): string {
  try {
    const u = new URL(url);
    u.hash = '';
    return u.href;
  } catch {
    return url;
  }
}

function isAbsoluteDiskPath(p: string): boolean {
  return p.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(p) || p.startsWith('\\\\');
}

function basename(p: string): string {
  const trimmed = p.replace(/[\\/]+$/, '');
  const idx = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return idx >= 0 ? trimmed.slice(idx + 1) : trimmed;
}

function dirname(p: string): string | undefined {
  const idx = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
  return idx >= 0 ? p.slice(0, idx) : undefined;
}

function safeFilename(name: string): string | undefined {
  const base = basename(name).trim();
  if (!base || base === '.' || base === '..') return undefined;
  return base;
}

function isUnreliableDiskPath(p: string): boolean {
  return (
    /^\/run\/user\/\d+\/doc\//.test(p) ||
    /^\/tmp\//.test(p) ||
    /^\/var\/tmp\//.test(p)
  );
}

function headerValue(headers: Array<{ name?: string; value?: string }>, name: string): string | undefined {
  return headers.find((h) => (h.name ?? '').toLowerCase() === name)?.value;
}

export function parseContentDisposition(raw: string): string | null {
  const star = /filename\*=([^;]+)/i.exec(raw);
  if (star) {
    const encoded = star[1]!.replace(/^UTF-8''/i, '').trim();
    try {
      const value = decodeURIComponent(encoded).replace(/^"+|"+$/g, '');
      if (value) return value;
    } catch {
      /* fall through to plain filename */
    }
  }
  const plain = /filename=(?:"([^"]*)"|([^;\s]+))/i.exec(raw);
  if (plain) {
    const value = (plain[1] ?? plain[2] ?? '').trim().replace(/^["']+|["']+$/g, '');
    if (value) return value;
  }
  return null;
}

function registerWithDegrade(
  register: (extraInfoSpec: string[]) => boolean,
  fullSpec: string[],
  degradedSpec: string[],
): boolean {
  for (const spec of [fullSpec, degradedSpec]) {
    try {
      if (register(spec)) return true;
    } catch {
      /* try next candidate */
    }
  }
  return false;
}

export class DownloadContext {
  enabled = false;

  private headers = new Map<string, RequestHeaderCapture>();
  private filenames = new Map<string, FilenameCapture>();
  private contentLengths = new Map<string, ContentLengthCapture>();

  registerListeners(webRequest: WebRequestLike | undefined): void {
    if (!webRequest) return;

    registerWithDegrade(
      (spec) => {
        if (!webRequest.onBeforeSendHeaders) return false;
        webRequest.onBeforeSendHeaders.addListener(
          (details) => this.captureRequestHeaders(details),
          { urls: ALL_HTTP_URLS },
          spec,
        );
        return true;
      },
      ['extraHeaders', 'requestHeaders'],
      ['requestHeaders'],
    );

    registerWithDegrade(
      (spec) => {
        if (!webRequest.onHeadersReceived) return false;
        webRequest.onHeadersReceived.addListener(
          (details) => this.captureResponseHeaders(details),
          { urls: ALL_HTTP_URLS },
          spec,
        );
        return true;
      },
      ['extraHeaders', 'responseHeaders'],
      ['responseHeaders'],
    );
  }

  buildAddPayload(item: DownloadItemRef, opts: { sendPath: boolean }): AddPayload {
    const url = item.url;
    const effective = item.finalUrl || url;
    const capture =
      this.headers.get(normalizeUrl(effective)) ?? this.headers.get(normalizeUrl(url));

    let referer = item.referrer?.trim();
    if (!referer) {
      try {
        referer = `${new URL(url).origin}/`;
      } catch {
        referer = undefined;
      }
    }

    const payload: AddPayload = { url };
    if (effective && effective !== url) payload.finalUrl = effective;
    if (referer) payload.referer = referer;
    if (capture?.cookie) payload.cookie = capture.cookie;
    if (capture?.userAgent) payload.userAgent = capture.userAgent;

    const raw = item.filename?.trim();
    let diskDir: string | undefined;
    let diskName: string | undefined;
    if (raw) {
      if (isAbsoluteDiskPath(raw)) {
        if (!isUnreliableDiskPath(raw)) {
          diskDir = dirname(raw);
          diskName = safeFilename(raw);
        }
      } else {
        diskName = safeFilename(raw);
      }
    }
    if (opts.sendPath && diskDir && diskName) {
      payload.dir = diskDir;
      payload.filename = diskName;
    } else {
      const captured = this.getFilename(normalizeUrl(effective));
      const filename = diskName ?? (captured ? safeFilename(captured) : undefined);
      if (filename) payload.filename = filename;
    }

    if (capture?.requestHeaders.length) {
      payload.requestHeaders = capture.requestHeaders.filter(
        (h) =>
          !/^cookie$/i.test(h.name) &&
          !/^referer$/i.test(h.name) &&
          !/^authorization$/i.test(h.name) &&
          !/^proxy-authorization$/i.test(h.name),
      );
    }
    return payload;
  }

  getFilename(normalizedUrl: string): string | undefined {
    const entry = this.filenames.get(normalizedUrl);
    if (!entry) return undefined;
    if (Date.now() - entry.capturedAt > CAPTURE_TTL_MS) {
      this.filenames.delete(normalizedUrl);
      return undefined;
    }
    return entry.filename;
  }

  getContentLength(normalizedUrl: string): number | undefined {
    const entry = this.contentLengths.get(normalizedUrl);
    if (!entry) return undefined;
    if (Date.now() - entry.capturedAt > CAPTURE_TTL_MS) {
      this.contentLengths.delete(normalizedUrl);
      return undefined;
    }
    return entry.size;
  }

  get isCaptureActive(): boolean {
    return this.enabled;
  }

  private captureRequestHeaders(details: {
    url: string;
    requestHeaders?: Array<{ name?: string; value?: string }>;
  }): void {
    if (!this.enabled || !isSupportedScheme(details.url)) return;
    const requestHeaders = details.requestHeaders ?? [];
    const cookie = headerValue(requestHeaders, 'cookie');
    const userAgent = headerValue(requestHeaders, 'user-agent');
    const normalized: Array<{ name: string; value: string }> = requestHeaders
      .filter((h) => h.name && h.value !== undefined)
      .map((h) => ({ name: h.name as string, value: h.value as string }));
    this.setCapture(normalizeUrl(details.url), {
      cookie: cookie || undefined,
      userAgent,
      requestHeaders: normalized,
      capturedAt: Date.now(),
    });
  }

  private captureResponseHeaders(details: {
    url: string;
    responseHeaders?: Array<{ name?: string; value?: string }>;
  }): void {
    if (!this.enabled || !isSupportedScheme(details.url)) return;
    const responseHeaders = details.responseHeaders ?? [];
    const normalizedUrl = normalizeUrl(details.url);

    const length = headerValue(responseHeaders, 'content-length');
    if (length) {
      const size = Number.parseInt(length, 10);
      if (Number.isFinite(size) && size >= 0) {
        this.contentLengths.set(normalizedUrl, { size, capturedAt: Date.now() });
      }
    }

    const disposition = headerValue(responseHeaders, 'content-disposition');
    if (!disposition) return;
    const filename = parseContentDisposition(disposition);
    if (!filename) return;
    this.filenames.set(normalizedUrl, { filename, capturedAt: Date.now() });
  }

  private setCapture(normalizedUrl: string, value: RequestHeaderCapture): void {
    this.purgeStale();
    if (this.headers.size >= MAX_CAPTURES) {
      let oldestKey: string | null = null;
      let oldestAt = Number.POSITIVE_INFINITY;
      for (const [key, entry] of this.headers) {
        if (entry.capturedAt < oldestAt) {
          oldestAt = entry.capturedAt;
          oldestKey = key;
        }
      }
      if (oldestKey) this.headers.delete(oldestKey);
    }
    this.headers.set(normalizedUrl, value);
  }

  private purgeStale(): void {
    const now = Date.now();
    for (const [key, entry] of this.headers) {
      if (now - entry.capturedAt > CAPTURE_TTL_MS) this.headers.delete(key);
    }
    for (const [key, entry] of this.contentLengths) {
      if (now - entry.capturedAt > CAPTURE_TTL_MS) this.contentLengths.delete(key);
    }
    for (const [key, entry] of this.filenames) {
      if (now - entry.capturedAt > CAPTURE_TTL_MS) this.filenames.delete(key);
    }
  }
}