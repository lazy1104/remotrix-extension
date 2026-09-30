export interface ExtensionSettings {
  host: string;
  port: number;
  secret: string;
  autoSubmit: boolean;
  interceptDownloads: boolean;
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  host: '127.0.0.1',
  port: 29110,
  secret: '',
  autoSubmit: true,
  interceptDownloads: false,
};

const STORAGE_KEY = 'remotrix.settings';

export async function loadSettings(): Promise<ExtensionSettings> {
  const stored = await browser.storage.local.get(STORAGE_KEY);
  const raw = stored[STORAGE_KEY] as Partial<ExtensionSettings> | undefined;
  if (!raw) return { ...DEFAULT_SETTINGS };
  return {
    host: typeof raw.host === 'string' && raw.host ? raw.host : DEFAULT_SETTINGS.host,
    port: typeof raw.port === 'number' && raw.port > 0 && raw.port <= 65535 ? raw.port : DEFAULT_SETTINGS.port,
    secret: typeof raw.secret === 'string' ? raw.secret : DEFAULT_SETTINGS.secret,
    autoSubmit: typeof raw.autoSubmit === 'boolean' ? raw.autoSubmit : DEFAULT_SETTINGS.autoSubmit,
    interceptDownloads:
      typeof raw.interceptDownloads === 'boolean' ? raw.interceptDownloads : DEFAULT_SETTINGS.interceptDownloads,
  };
}

export async function saveSettings(settings: ExtensionSettings): Promise<void> {
  await browser.storage.local.set({ [STORAGE_KEY]: settings });
}

export function getBaseUrl(settings: Pick<ExtensionSettings, 'host' | 'port'>): string {
  const host = settings.host?.trim() || DEFAULT_SETTINGS.host;
  const port = settings.port > 0 ? settings.port : DEFAULT_SETTINGS.port;
  return `http://${host}:${port}`;
}

export function buildAuthHeaders(settings: Pick<ExtensionSettings, 'secret'>): Record<string, string> {
  return settings.secret ? { Authorization: `Bearer ${settings.secret}` } : {};
}

const SUPPORTED_SCHEMES = new Set(['http:', 'https:', 'ftp:', 'magnet:', 'ed2k:', 'thunder:']);

export function isSupportedScheme(url: string): boolean {
  try {
    const parsed = new URL(url);
    return SUPPORTED_SCHEMES.has(parsed.protocol);
  } catch {
    return false;
  }
}

export function detectScheme(url: string): string | null {
  try {
    return new URL(url).protocol.replace(/:$/, '');
  } catch {
    return null;
  }
}
