import type { KaggleAccount, KaggleAccountStatus } from '../types/studio';
import { normalizeBackendUrl } from './studioLogic';

export function sanitizeKaggleUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '');
}

export function validateWorkerUrl(rawUrl: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const clean = normalizeBackendUrl(rawUrl);
  if (!clean) {
    return {
      valid: false,
      normalized: '',
      error: 'Enter a Cloudflare Bridge Worker URL (e.g., https://humanforge-bridge.yourname.workers.dev).',
    };
  }
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, normalized: '', error: 'Worker URL must start with http:// or https://.' };
    }
    return { valid: true, normalized: clean };
  } catch {
    return {
      valid: false,
      normalized: '',
      error: 'Worker URL format is invalid. Include https:// and a valid host.',
    };
  }
}

export function createSessionId(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `hf-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createKaggleAccount(usernameRaw: string, apiKeyRaw: string): KaggleAccount {
  return {
    id: `kg-${createSessionId()}`,
    username: sanitizeKaggleUsername(usernameRaw),
    apiKey: apiKeyRaw.trim(),
    status: 'ready',
    addedAt: new Date().toISOString(),
  };
}

export function pickNextAvailableAccount(
  accounts: KaggleAccount[],
  excludeIds?: ReadonlySet<string>,
): KaggleAccount | null {
  for (const account of accounts) {
    if (account.status === 'quota_hit') continue;
    if (excludeIds && excludeIds.has(account.id)) continue;
    return account;
  }
  return null;
}

export function setPrimaryAccount(accounts: KaggleAccount[], id: string): KaggleAccount[] {
  const idx = accounts.findIndex((a) => a.id === id);
  if (idx <= 0) return accounts.slice();
  const next = accounts.slice();
  const [target] = next.splice(idx, 1);
  next.unshift(target);
  return next;
}

export function updateAccountStatus(
  accounts: KaggleAccount[],
  id: string,
  status: KaggleAccountStatus,
): KaggleAccount[] {
  return accounts.map((account) => {
    if (account.id === id) {
      return { ...account, status };
    }
    // Only one account can be actively serving or booting at a time
    if ((status === 'active' || status === 'booting') && account.status === status) {
      return { ...account, status: 'ready' };
    }
    return account;
  });
}

export function resetAccountStatus(accounts: KaggleAccount[], id: string): KaggleAccount[] {
  return accounts.map((account) =>
    account.id === id ? { ...account, status: 'ready' } : account,
  );
}

export function formatElapsedTime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function isQuotaOrRateLimitPayload(status: number, body: unknown): boolean {
  if (status === 429) return true;
  if (body && typeof body === 'object' && (body as { quotaHit?: unknown }).quotaHit === true) {
    return true;
  }
  return false;
}

export function parseWorkerStartResponse(
  status: number,
  body: unknown,
): { ok: boolean; quotaHit: boolean; error?: string } {
  const quotaFlag = isQuotaOrRateLimitPayload(status, body);
  const msgFromBody =
    body && typeof body === 'object'
      ? (() => {
          const rec = body as { error?: unknown; detail?: unknown; message?: unknown };
          if (typeof rec.error === 'string' && rec.error.trim()) return rec.error.trim();
          if (typeof rec.detail === 'string' && rec.detail.trim()) return rec.detail.trim();
          if (typeof rec.message === 'string' && rec.message.trim()) return rec.message.trim();
          return undefined;
        })()
      : undefined;

  if (quotaFlag) {
    return {
      ok: false,
      quotaHit: true,
      error: msgFromBody ?? (status === 429 ? 'Rate limit / quota reached (HTTP 429).' : 'Account quota hit.'),
    };
  }

  if (status < 200 || status >= 300) {
    return {
      ok: false,
      quotaHit: false,
      error: msgFromBody ?? `Worker /start failed with HTTP ${status}.`,
    };
  }

  return { ok: true, quotaHit: false };
}

export function parseWorkerStatusResponse(
  status: number,
  body: unknown,
): { ready: boolean; tunnelUrl?: string; quotaHit: boolean; error?: string } {
  if (isQuotaOrRateLimitPayload(status, body)) {
    return {
      ready: false,
      quotaHit: true,
      error: 'Kaggle session hit quota or rate limit.',
    };
  }

  if (status < 200 || status >= 300) {
    return {
      ready: false,
      quotaHit: false,
      error: `Worker /status returned HTTP ${status}.`,
    };
  }

  if (body && typeof body === 'object') {
    const rec = body as { ready?: unknown; tunnelUrl?: unknown; error?: unknown };
    if (rec.ready === true && typeof rec.tunnelUrl === 'string' && rec.tunnelUrl.trim()) {
      return {
        ready: true,
        tunnelUrl: normalizeBackendUrl(rec.tunnelUrl),
        quotaHit: false,
      };
    }
    if (typeof rec.error === 'string' && rec.error.trim()) {
      return {
        ready: false,
        quotaHit: false,
        error: rec.error.trim(),
      };
    }
  }

  return { ready: false, quotaHit: false };
}

export function isTunnelFailureStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504 || status === 530;
}

export function getAccountStatusLabel(status: KaggleAccountStatus): string {
  if (status === 'ready') return 'Ready';
  if (status === 'booting') return 'Booting';
  if (status === 'active') return 'Active';
  return 'Quota Hit';
}
