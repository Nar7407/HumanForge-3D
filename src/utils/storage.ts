import type { AppSettings, HistoryCharacter, KaggleAccount, KaggleAccountStatus } from '../types/studio';
import { DEFAULT_APP_SETTINGS, normalizeBackendUrl } from './studioLogic';

const SETTINGS_KEY = 'humanforge3d.settings.v1';
const KAGGLE_ACCOUNTS_KEY = 'humanforge3d.kaggleAccounts.v1';
const HISTORY_KEY = 'humanforge3d.history.v1';
const MAX_HISTORY_ITEMS = 12;

export function loadSettings(): AppSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_APP_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const cleanUrl =
      typeof parsed.backendUrl === 'string' ? normalizeBackendUrl(parsed.backendUrl) : '';
    const cleanWorkerUrl =
      typeof parsed.workerUrl === 'string' ? normalizeBackendUrl(parsed.workerUrl) : '';
    return {
      mode: parsed.mode === 'backend' && cleanUrl ? 'backend' : 'standalone',
      backendUrl: cleanUrl,
      workerUrl: cleanWorkerUrl,
    };
  } catch {
    return { ...DEFAULT_APP_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    const cleanUrl = normalizeBackendUrl(settings.backendUrl);
    const cleanWorkerUrl = normalizeBackendUrl(settings.workerUrl ?? '');
    const normalized: AppSettings = {
      mode: settings.mode === 'backend' && cleanUrl ? 'backend' : 'standalone',
      backendUrl: cleanUrl,
      workerUrl: cleanWorkerUrl,
    };
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(normalized));
  } catch {
    // ignore storage quota errors
  }
}

const VALID_KAGGLE_STATUSES = new Set<KaggleAccountStatus>([
  'ready',
  'booting',
  'active',
  'quota_hit',
]);

export function loadKaggleAccounts(): KaggleAccount[] {
  try {
    const raw = window.localStorage.getItem(KAGGLE_ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is Partial<KaggleAccount> =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as KaggleAccount).id === 'string' &&
          typeof (item as KaggleAccount).username === 'string' &&
          typeof (item as KaggleAccount).apiKey === 'string',
      )
      .map((item) => {
        const status =
          item.status && VALID_KAGGLE_STATUSES.has(item.status) ? item.status : 'ready';
        // Never restore stale 'booting' across page reloads
        const hydratedStatus: KaggleAccountStatus = status === 'booting' ? 'ready' : status;
        return {
          id: item.id!,
          username: item.username!.trim(),
          apiKey: item.apiKey!,
          status: hydratedStatus,
          addedAt: typeof item.addedAt === 'string' ? item.addedAt : new Date().toISOString(),
        };
      });
  } catch {
    return [];
  }
}

export function saveKaggleAccounts(accounts: KaggleAccount[]): void {
  try {
    window.localStorage.setItem(KAGGLE_ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch {
    // ignore storage quota errors
  }
}

export function loadHistory(): HistoryCharacter[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed as HistoryCharacter[];
  } catch {
    return [];
  }
}

export function saveHistory(items: HistoryCharacter[]): { ok: boolean; error?: string } {
  const trimmed = items.slice(0, MAX_HISTORY_ITEMS);
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed));
    return { ok: true };
  } catch {
    // Retry keeping fewer items without inline huge data-URLs if needed
    try {
      const compact = trimmed.slice(0, 4).map((item) => ({
        ...item,
        photos: {
          front: item.photos.front && item.photos.front.length > 180_000 ? null : item.photos.front,
          left: item.photos.left && item.photos.left.length > 120_000 ? null : item.photos.left,
          right: item.photos.right && item.photos.right.length > 120_000 ? null : item.photos.right,
        },
      }));
      window.localStorage.setItem(HISTORY_KEY, JSON.stringify(compact));
      return { ok: true };
    } catch {
      return { ok: false, error: 'Local storage is full. Delete older history items and retry.' };
    }
  }
}
