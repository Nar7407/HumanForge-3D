import type { AppSettings, HistoryCharacter } from '../types/studio';
import { DEFAULT_APP_SETTINGS, normalizeBackendUrl } from './studioLogic';

const SETTINGS_KEY = 'humanforge3d.settings.v1';
const HISTORY_KEY = 'humanforge3d.history.v1';
const MAX_HISTORY_ITEMS = 12;

export function loadSettings(): AppSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_APP_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const cleanUrl =
      typeof parsed.backendUrl === 'string' ? normalizeBackendUrl(parsed.backendUrl) : '';
    return {
      mode: parsed.mode === 'backend' && cleanUrl ? 'backend' : 'standalone',
      backendUrl: cleanUrl,
    };
  } catch {
    return { ...DEFAULT_APP_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    const cleanUrl = normalizeBackendUrl(settings.backendUrl);
    const normalized: AppSettings = {
      mode: settings.mode === 'backend' && cleanUrl ? 'backend' : 'standalone',
      backendUrl: cleanUrl,
    };
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(normalized));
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
