export type MinimumSizeAction = 'intercept' | 'skip';

export interface MinimumFileSizeSettings {
  enabled: boolean;
  sizeMb: number;
  unknownSizeAction: MinimumSizeAction;
}

export interface ExtensionSettings {
  host: string;
  port: number;
  secret: string;
  interceptDownloads: boolean;
  useAppDownloadPath: boolean;
  minimumFileSize: MinimumFileSizeSettings;
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  host: '127.0.0.1',
  port: 29110,
  secret: '',
  interceptDownloads: false,
  useAppDownloadPath: true,
  minimumFileSize: { enabled: true, sizeMb: 5, unknownSizeAction: 'intercept' },
};

const STORAGE_KEY = 'remotrix.settings';

export async function loadSettings(): Promise<ExtensionSettings> {
  const stored = await browser.storage.local.get(STORAGE_KEY);
  const raw = stored[STORAGE_KEY] as Partial<ExtensionSettings> | undefined;
  if (!raw) {
    return { ...DEFAULT_SETTINGS, minimumFileSize: { ...DEFAULT_SETTINGS.minimumFileSize } };
  }
  return {
    host: typeof raw.host === 'string' && raw.host ? raw.host : DEFAULT_SETTINGS.host,
    port: typeof raw.port === 'number' && raw.port >= 1024 && raw.port <= 65535 ? raw.port : DEFAULT_SETTINGS.port,
    secret: typeof raw.secret === 'string' ? raw.secret : DEFAULT_SETTINGS.secret,
    interceptDownloads:
      typeof raw.interceptDownloads === 'boolean' ? raw.interceptDownloads : DEFAULT_SETTINGS.interceptDownloads,
    useAppDownloadPath:
      typeof raw.useAppDownloadPath === 'boolean' ? raw.useAppDownloadPath : DEFAULT_SETTINGS.useAppDownloadPath,
    minimumFileSize: parseMinimumFileSize(raw.minimumFileSize),
  };
}

function parseMinimumFileSize(raw: unknown): MinimumFileSizeSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS.minimumFileSize };
  const o = raw as { enabled?: unknown; sizeMb?: unknown; unknownSizeAction?: unknown };
  const sizeMb =
    typeof o.sizeMb === 'number' && Number.isFinite(o.sizeMb) && o.sizeMb >= 0
      ? o.sizeMb
      : DEFAULT_SETTINGS.minimumFileSize.sizeMb;
  const unknownSizeAction: MinimumSizeAction =
    o.unknownSizeAction === 'skip' || o.unknownSizeAction === 'intercept'
      ? o.unknownSizeAction
      : DEFAULT_SETTINGS.minimumFileSize.unknownSizeAction;
  return {
    enabled: typeof o.enabled === 'boolean' ? o.enabled : DEFAULT_SETTINGS.minimumFileSize.enabled,
    sizeMb,
    unknownSizeAction,
  };
}

export async function saveSettings(settings: ExtensionSettings): Promise<void> {
  await browser.storage.local.set({ [STORAGE_KEY]: settings });
}

export function getBaseUrl(settings: Pick<ExtensionSettings, 'host' | 'port'>): string {
  const host = sanitizeHost(settings.host);
  const port =
    Number.isFinite(settings.port) && settings.port >= 1024 && settings.port <= 65535
      ? settings.port
      : DEFAULT_SETTINGS.port;
  return `http://${host}:${port}`;
}

function sanitizeHost(raw: string | undefined): string {
  const host = raw?.trim() ?? '';
  if (!host || /[\s/\\]/.test(host)) return DEFAULT_SETTINGS.host;
  return host;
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
