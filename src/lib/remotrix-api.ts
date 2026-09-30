import {
  buildAuthHeaders,
  detectScheme,
  getBaseUrl,
  isSupportedScheme,
  loadSettings,
  type ExtensionSettings,
} from './settings';

const REQUEST_TIMEOUT_MS = 4000;

export interface ApiResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface PingResponse {
  status: 'ok';
  version: string;
}

export interface StatResponse {
  status: string;
  downloadSpeed: string;
  uploadSpeed: string;
  numActive: string;
  numWaiting: string;
  numStopped: string;
  numStoppedTotal: string;
}

export interface AddPayload {
  url: string;
  finalUrl?: string;
  referer?: string;
  cookie?: string;
  filename?: string;
  userAgent?: string;
  requestHeaders?: Array<{ name: string; value: string }>;
}

export type AddAction = 'added' | 'prompt' | 'error';

export interface AddResponse extends RawResponse {
  action: AddAction;
  message?: string;
}

interface RawResponse {
  status?: string;
  error?: string;
}

class ApiError extends Error {
  readonly kind: 'unsupported_scheme' | 'unauthorized' | 'network' | 'http' | 'invalid_json' | 'missing_action';
  readonly status?: number;

  constructor(
    kind: ApiError['kind'],
    message: string,
    status?: number,
  ) {
    super(message);
    this.kind = kind;
    this.status = status;
  }
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('network', `请求超时 (${REQUEST_TIMEOUT_MS}ms)`);
    }
    throw new ApiError('network', `无法连接到 Remotrix: ${reason}`);
  } finally {
    clearTimeout(timer);
  }
}

async function parseJson<T extends RawResponse>(res: Response): Promise<T> {
  const text = await res.text();
  if (!text) throw new ApiError('invalid_json', '响应为空', res.status);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError('invalid_json', '响应不是合法 JSON', res.status);
  }
}

function ensureBase(settings: ExtensionSettings): { base: string; headers: Record<string, string> } {
  return {
    base: getBaseUrl(settings),
    headers: { 'Content-Type': 'application/json', ...buildAuthHeaders(settings) },
  };
}

export async function ping(settings?: ExtensionSettings): Promise<ApiResult<PingResponse>> {
  const cfg = settings ?? (await loadSettings());
  const { base } = ensureBase(cfg);
  try {
    const res = await fetchWithTimeout(`${base}/ping`, { method: 'GET' });
    if (!res.ok) throw new ApiError('http', `HTTP ${res.status}`, res.status);
    const json = await parseJson<PingResponse>(res);
    if (json.status !== 'ok' || !json.version) {
      throw new ApiError('invalid_json', 'ping 响应字段缺失');
    }
    return { ok: true, data: json };
  } catch (err) {
    return { ok: false, error: err instanceof ApiError ? err.message : (err as Error).message };
  }
}

export async function getStat(settings?: ExtensionSettings): Promise<ApiResult<StatResponse>> {
  const cfg = settings ?? (await loadSettings());
  const { base, headers } = ensureBase(cfg);
  try {
    const res = await fetchWithTimeout(`${base}/stat`, { method: 'GET', headers });
    if (res.status === 401) {
      throw new ApiError('unauthorized', '密钥错误或未配置', 401);
    }
    if (!res.ok) throw new ApiError('http', `HTTP ${res.status}`, res.status);
    const json = await parseJson<StatResponse>(res);
    for (const key of [
      'downloadSpeed',
      'uploadSpeed',
      'numActive',
      'numWaiting',
      'numStopped',
      'numStoppedTotal',
    ] as const) {
      if (typeof (json as StatResponse)[key] !== 'string') {
        throw new ApiError('invalid_json', `stat 响应缺少字段 ${key}`);
      }
    }
    return { ok: true, data: json };
  } catch (err) {
    return { ok: false, error: err instanceof ApiError ? err.message : (err as Error).message };
  }
}

export interface AddResult {
  action: AddAction;
  message?: string;
}

export async function addDownload(
  payload: AddPayload,
  settings?: ExtensionSettings,
): Promise<ApiResult<AddResult>> {
  if (!payload.url) {
    return { ok: false, error: '缺少 url' };
  }
  if (!isSupportedScheme(payload.url)) {
    const scheme = detectScheme(payload.url);
    return { ok: false, error: `不支持的协议: ${scheme ?? '未知'}` };
  }
  const cfg = settings ?? (await loadSettings());
  const { base, headers } = ensureBase(cfg);
  try {
    const res = await fetchWithTimeout(`${base}/add`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    if (res.status === 401) {
      throw new ApiError('unauthorized', '密钥错误或未配置', 401);
    }
    const json = await parseJson<AddResponse>(res);
    if (!json.action) {
      throw new ApiError('missing_action', '响应缺少 action 字段');
    }
    return { ok: true, data: { action: json.action, message: json.message } };
  } catch (err) {
    return { ok: false, error: err instanceof ApiError ? err.message : (err as Error).message };
  }
}

export async function pauseAll(settings?: ExtensionSettings): Promise<ApiResult<{ status: string }>> {
  const cfg = settings ?? (await loadSettings());
  const { base, headers } = ensureBase(cfg);
  try {
    const res = await fetchWithTimeout(`${base}/pause-all`, { method: 'POST', headers });
    if (res.status === 401) {
      throw new ApiError('unauthorized', '密钥错误或未配置', 401);
    }
    if (!res.ok) throw new ApiError('http', `HTTP ${res.status}`, res.status);
    const json = await parseJson<{ status: string }>(res);
    return { ok: json.status === 'ok', data: json, error: json.status === 'ok' ? undefined : json.status };
  } catch (err) {
    return { ok: false, error: err instanceof ApiError ? err.message : (err as Error).message };
  }
}

export async function resumeAll(settings?: ExtensionSettings): Promise<ApiResult<{ status: string }>> {
  const cfg = settings ?? (await loadSettings());
  const { base, headers } = ensureBase(cfg);
  try {
    const res = await fetchWithTimeout(`${base}/resume-all`, { method: 'POST', headers });
    if (res.status === 401) {
      throw new ApiError('unauthorized', '密钥错误或未配置', 401);
    }
    if (!res.ok) throw new ApiError('http', `HTTP ${res.status}`, res.status);
    const json = await parseJson<{ status: string }>(res);
    return { ok: json.status === 'ok', data: json, error: json.status === 'ok' ? undefined : json.status };
  } catch (err) {
    return { ok: false, error: err instanceof ApiError ? err.message : (err as Error).message };
  }
}

export { ApiError };
