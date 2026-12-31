import { useState, useEffect, useRef } from 'react';
import {
  X,
  Server,
  Cpu,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Eye,
  EyeOff,
  Plus,
  Trash2,
  RotateCcw,
  ArrowUpToLine,
  Cloud,
} from 'lucide-react';
import type { AppSettings, ExecutionMode, KaggleAccount } from '../types/studio';
import {
  buildBackendFetchInit,
  normalizeBackendUrl,
  parseHealthResponse,
  validateBackendUrl,
} from '../utils/studioLogic';
import {
  createKaggleAccount,
  getAccountStatusLabel,
  resetAccountStatus,
  sanitizeKaggleUsername,
  setPrimaryAccount,
  validateWorkerUrl,
} from '../utils/kagglePool';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  kaggleAccounts: KaggleAccount[];
  onKaggleAccountsChange: (next: KaggleAccount[]) => void;
  onClose: () => void;
  onSave: (next: AppSettings) => void;
  onHealthCheckSuccess?: (normalizedUrl: string) => void;
}

const STATUS_BADGE_STYLES: Record<KaggleAccount['status'], string> = {
  ready: 'bg-slate-500/15 border-slate-500/35 text-slate-300',
  booting: 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300',
  active: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300',
  quota_hit: 'bg-rose-500/15 border-rose-500/40 text-rose-300',
};

export function SettingsModal({
  open,
  settings,
  kaggleAccounts,
  onKaggleAccountsChange,
  onClose,
  onSave,
  onHealthCheckSuccess,
}: SettingsModalProps) {
  const [mode, setMode] = useState<ExecutionMode>(settings.mode);
  const [backendUrl, setBackendUrl] = useState(settings.backendUrl);
  const [workerUrl, setWorkerUrl] = useState(settings.workerUrl);
  const [workerError, setWorkerError] = useState('');
  const [testState, setTestState] = useState<'idle' | 'testing' | 'ok' | 'error'>('idle');
  const [testMessage, setTestMessage] = useState('');

  // Kaggle multi-account draft form
  const [newUsername, setNewUsername] = useState('');
  const [newApiKey, setNewApiKey] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [accountFormError, setAccountFormError] = useState('');

  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      const normalized = normalizeBackendUrl(settings.backendUrl);
      const valid = validateBackendUrl(normalized).valid;
      setMode(settings.mode === 'backend' && valid ? 'backend' : 'standalone');
      setBackendUrl(normalized);
      setWorkerUrl(normalizeBackendUrl(settings.workerUrl ?? ''));
      setWorkerError('');
      setTestState('idle');
      setTestMessage('');
      setNewUsername('');
      setNewApiKey('');
      setShowApiKey(false);
      setAccountFormError('');
    }
    wasOpenRef.current = open;
  }, [open, settings.mode, settings.backendUrl, settings.workerUrl]);

  if (!open) return null;

  const urlCheck = validateBackendUrl(backendUrl);
  const canEnableLiveMode = urlCheck.valid;

  const handleUrlChange = (raw: string) => {
    setBackendUrl(raw);
    setTestState('idle');
    setTestMessage('');
    if (mode === 'backend' && !validateBackendUrl(raw).valid) {
      setMode('standalone');
    }
  };

  const handleUrlBlur = () => {
    setBackendUrl((prev) => normalizeBackendUrl(prev));
  };

  const handleWorkerUrlBlur = () => {
    setWorkerUrl((prev) => normalizeBackendUrl(prev));
  };

  const handleAddAccount = () => {
    const cleanUser = sanitizeKaggleUsername(newUsername);
    const cleanKey = newApiKey.trim();
    if (!cleanUser) {
      setAccountFormError('Enter a Kaggle username.');
      return;
    }
    if (!cleanKey) {
      setAccountFormError('Enter the Kaggle API key for this account.');
      return;
    }
    if (kaggleAccounts.some((a) => a.username.toLowerCase() === cleanUser.toLowerCase())) {
      setAccountFormError(`Account @${cleanUser} is already in your pool.`);
      return;
    }
    const created = createKaggleAccount(cleanUser, cleanKey);
    onKaggleAccountsChange([...kaggleAccounts, created]);
    setNewUsername('');
    setNewApiKey('');
    setShowApiKey(false);
    setAccountFormError('');
  };

  const handleRemoveAccount = (id: string) => {
    onKaggleAccountsChange(kaggleAccounts.filter((a) => a.id !== id));
  };

  const handleResetAccount = (id: string) => {
    onKaggleAccountsChange(resetAccountStatus(kaggleAccounts, id));
  };

  const handleSetPrimary = (id: string) => {
    onKaggleAccountsChange(setPrimaryAccount(kaggleAccounts, id));
  };

  const handleTestConnection = async () => {
    const checked = validateBackendUrl(backendUrl);
    if (!checked.valid) {
      setTestState('error');
      setTestMessage(checked.error ?? 'Invalid backend URL.');
      return;
    }

    const targetBase = normalizeBackendUrl(checked.normalized);
    setBackendUrl(targetBase);
    setTestState('testing');
    setTestMessage('');
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 10_000);
    const healthUrl = `${targetBase}/health`;
    try {
      const res = await fetch(
        healthUrl,
        buildBackendFetchInit(healthUrl, {
          method: 'GET',
          signal: controller.signal,
        }),
      );
      let body: unknown = null;
      const text = await res.text();
      if (text.trim()) {
        try {
          body = JSON.parse(text);
        } catch {
          body = null;
        }
      }
      const parsed = parseHealthResponse(res.status, body);
      if (parsed.ok) {
        setTestState('ok');
        setTestMessage(parsed.label);
        onHealthCheckSuccess?.(targetBase);
      } else {
        setTestState('error');
        const detail = parsed.error ?? `Health check failed (HTTP ${res.status}).`;
        setTestMessage(detail.includes(`${res.status}`) ? detail : `HTTP ${res.status}: ${detail}`);
      }
    } catch (err) {
      setTestState('error');
      const errMsg = err instanceof Error && err.message ? err.message : String(err);
      if (err instanceof DOMException && err.name === 'AbortError') {
        setTestMessage(
          `Connection timed out after 10 seconds (${errMsg}). Check that the tunnel and FastAPI backend are running.`,
        );
      } else {
        setTestMessage(
          `Could not reach ${healthUrl} (${errMsg}). Check CORS headers, tunnel status, or URL.`,
        );
      }
    } finally {
      window.clearTimeout(timer);
    }
  };

  const handleSave = () => {
    const normalizedBackend = normalizeBackendUrl(backendUrl);
    const normalizedWorker = normalizeBackendUrl(workerUrl);

    if (normalizedWorker) {
      const workerCheck = validateWorkerUrl(normalizedWorker);
      if (!workerCheck.valid) {
        setWorkerError(workerCheck.error ?? 'Invalid Cloudflare Bridge Worker URL.');
        return;
      }
    }

    if (mode === 'backend') {
      const checked = validateBackendUrl(normalizedBackend);
      if (!checked.valid) {
        setTestState('error');
        setTestMessage(checked.error ?? 'Enter a valid backend API URL.');
        return;
      }
      onSave({
        mode: 'backend',
        backendUrl: checked.normalized,
        workerUrl: normalizedWorker,
      });
    } else {
      onSave({
        mode: 'standalone',
        backendUrl: normalizedBackend,
        workerUrl: normalizedWorker,
      });
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div className="w-full max-w-xl max-h-[90vh] flex flex-col rounded-xl bg-[#0F1219] border border-[#242a38] shadow-2xl overflow-hidden">
        <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-[#1F2430]">
          <h2 id="settings-modal-title" className="text-sm font-semibold text-slate-100">
            Execution Mode &amp; Kaggle GPU Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-[#1a1f2b] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto studio-scroll p-5 space-y-5">
          {/* Execution Mode Selector */}
          <div className="grid grid-cols-1 gap-2.5">
            <button
              type="button"
              onClick={() => setMode('standalone')}
              aria-pressed={mode === 'standalone'}
              className={`flex items-start gap-3 p-3.5 rounded-lg border text-left transition-colors cursor-pointer ${
                mode === 'standalone'
                  ? 'bg-cyan-500/10 border-cyan-500/45'
                  : 'bg-[#0B0D12] border-[#1F2430] hover:border-[#2d3548]'
              }`}
            >
              <Cpu
                className={`w-4 h-4 mt-0.5 shrink-0 ${
                  mode === 'standalone' ? 'text-cyan-300' : 'text-slate-500'
                }`}
                aria-hidden="true"
              />
              <div>
                <div className="text-xs font-semibold text-slate-100">
                  Standalone Preview Mode
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                  Runs all 4 pipeline stages locally in-browser with MediaPipe landmarks,
                  parametric GNM bust projection, chroma-key masking, and Mesh2Hair grooming.
                </p>
              </div>
            </button>

            <button
              type="button"
              disabled={!canEnableLiveMode}
              onClick={() => {
                if (canEnableLiveMode) setMode('backend');
              }}
              aria-pressed={mode === 'backend'}
              className={`flex items-start gap-3 p-3.5 rounded-lg border text-left transition-colors ${
                !canEnableLiveMode
                  ? 'bg-[#0B0D12]/60 border-[#1A1F2B] opacity-60 cursor-not-allowed'
                  : mode === 'backend'
                    ? 'bg-emerald-500/10 border-emerald-500/45 cursor-pointer'
                    : 'bg-[#0B0D12] border-[#1F2430] hover:border-[#2d3548] cursor-pointer'
              }`}
            >
              <Server
                className={`w-4 h-4 mt-0.5 shrink-0 ${
                  mode === 'backend' ? 'text-emerald-300' : 'text-slate-500'
                }`}
                aria-hidden="true"
              />
              <div>
                <div className="text-xs font-semibold text-slate-100">Live Backend Mode</div>
                <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                  Connect to your FastAPI GNM + GLR endpoint accepting{' '}
                  <code className="font-mono text-slate-300">POST /api/reconstruct</code> and
                  returning a binary <code className="font-mono text-slate-300">.glb</code> head
                  mesh.
                </p>
                {!canEnableLiveMode && (
                  <p className="text-[10px] text-amber-300/90 mt-1">
                    Enter a valid Backend API URL below or launch via 1-Click Kaggle GPU.
                  </p>
                )}
              </div>
            </button>
          </div>

          {/* Direct Backend API URL */}
          <div className="space-y-2">
            <label htmlFor="backend-api-url" className="block text-[11px] font-medium text-slate-300">
              Backend API URL
            </label>
            <div className="flex items-center gap-2">
              <input
                id="backend-api-url"
                type="url"
                placeholder="https://xxxx.trycloudflare.com"
                value={backendUrl}
                onChange={(e) => handleUrlChange(e.target.value)}
                onBlur={handleUrlBlur}
                className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-[#0B0D12] border border-[#252b3b] text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-cyan-400"
              />
              <button
                type="button"
                disabled={testState === 'testing'}
                onClick={() => void handleTestConnection()}
                className="px-3 py-2 rounded-lg bg-[#171c27] hover:bg-[#1f2635] border border-[#2a3142] text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {testState === 'testing' ? (
                  <span className="flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    Testing
                  </span>
                ) : (
                  'Test Connection'
                )}
              </button>
            </div>

            {testState !== 'idle' && testMessage && (
              <div
                role="status"
                data-testid="backend-health-status"
                className={`flex items-start gap-2 px-3 py-2 rounded-lg text-[11px] border ${
                  testState === 'ok'
                    ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                }`}
              >
                {testState === 'ok' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <span>{testMessage}</span>
              </div>
            )}
          </div>

          {/* 1-Click Kaggle GPU Bridge Worker & Multi-Account Pool */}
          <div className="pt-4 border-t border-[#1F2430] space-y-4">
            <div className="flex items-center gap-2">
              <Cloud className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
              <div>
                <h3 className="text-xs font-semibold text-slate-100">
                  Kaggle GPU Auto-Connect &amp; Multi-Account Pool
                </h3>
                <p className="text-[11px] text-slate-400">
                  Automatically boots your Kaggle notebook through a Cloudflare Bridge Worker and
                  fails over when an account hits its GPU quota.
                </p>
              </div>
            </div>

            {/* Cloudflare Bridge Worker URL */}
            <div className="space-y-1.5">
              <label htmlFor="bridge-worker-url" className="block text-[11px] font-medium text-slate-300">
                Cloudflare Bridge Worker URL
              </label>
              <input
                id="bridge-worker-url"
                type="url"
                placeholder="https://humanforge-bridge.yourname.workers.dev"
                value={workerUrl}
                onChange={(e) => {
                  setWorkerUrl(e.target.value);
                  setWorkerError('');
                }}
                onBlur={handleWorkerUrlBlur}
                className="w-full px-3 py-2 rounded-lg bg-[#0B0D12] border border-[#252b3b] text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-cyan-400"
              />
              {workerError && (
                <p className="text-[11px] text-rose-300" role="alert">
                  {workerError}
                </p>
              )}
            </div>

            {/* Kaggle Accounts Pool */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-300">
                  Kaggle Accounts ({kaggleAccounts.length})
                </span>
                <span className="text-[10px] text-slate-500">
                  Stored locally in your browser
                </span>
              </div>

              {/* Add Account Form */}
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2">
                <input
                  id="kaggle-username"
                  type="text"
                  aria-label="Kaggle Username"
                  placeholder="Kaggle Username"
                  value={newUsername}
                  onChange={(e) => {
                    setNewUsername(e.target.value);
                    setAccountFormError('');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddAccount();
                    }
                  }}
                  className="px-3 py-2 rounded-lg bg-[#0B0D12] border border-[#252b3b] text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-cyan-400"
                />
                <div className="relative flex items-center">
                  <input
                    id="kaggle-api-key"
                    type={showApiKey ? 'text' : 'password'}
                    aria-label="Kaggle API Key"
                    placeholder="Kaggle API Key"
                    autoComplete="off"
                    value={newApiKey}
                    onChange={(e) => {
                      setNewApiKey(e.target.value);
                      setAccountFormError('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddAccount();
                      }
                    }}
                    className="w-full pl-3 pr-9 py-2 rounded-lg bg-[#0B0D12] border border-[#252b3b] text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-cyan-400"
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKey((v) => !v)}
                    aria-label={showApiKey ? 'Hide Kaggle API key' : 'Show Kaggle API key'}
                    className="absolute right-2 p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    {showApiKey ? (
                      <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleAddAccount}
                  className="flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-[#171c27] hover:bg-[#1f2635] border border-[#2a3142] text-xs font-medium text-cyan-300 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add Account</span>
                </button>
              </div>

              {accountFormError && (
                <p className="text-[11px] text-rose-300" role="alert">
                  {accountFormError}
                </p>
              )}

              {/* Ordered Account List */}
              {kaggleAccounts.length === 0 ? (
                <div className="px-3 py-4 rounded-lg bg-[#0B0D12] border border-dashed border-[#252b3b] text-center text-[11px] text-slate-500">
                  No Kaggle accounts added yet. Add one or more accounts for automatic quota
                  failover.
                </div>
              ) : (
                <ul
                  className="space-y-2"
                  aria-label="Saved Kaggle accounts"
                  data-testid="kaggle-account-list"
                >
                  {kaggleAccounts.map((account, idx) => (
                    <li
                      key={account.id}
                      data-testid={`kaggle-account-${account.username}`}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-[#0B0D12] border border-[#1F2430]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-[10px] text-slate-500 tabular-nums shrink-0">
                          #{idx + 1}
                        </span>
                        <span className="text-xs font-medium text-slate-100 truncate">
                          @{account.username}
                        </span>
                        {idx === 0 && (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-cyan-500/12 border border-cyan-500/30 text-cyan-300 whitespace-nowrap shrink-0">
                            Primary
                          </span>
                        )}
                        <span
                          className={`text-[10px] font-medium px-1.5 py-0.5 rounded border whitespace-nowrap shrink-0 ${STATUS_BADGE_STYLES[account.status]}`}
                        >
                          {getAccountStatusLabel(account.status)}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {idx > 0 && (
                          <button
                            type="button"
                            onClick={() => handleSetPrimary(account.id)}
                            title="Set Primary"
                            aria-label={`Set @${account.username} as primary`}
                            className="flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium text-slate-300 hover:text-cyan-300 hover:bg-[#171c27] border border-transparent hover:border-[#2a3142] cursor-pointer"
                          >
                            <ArrowUpToLine className="w-3 h-3" aria-hidden="true" />
                            <span>Set Primary</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleResetAccount(account.id)}
                          title="Reset Status"
                          aria-label={`Reset status for @${account.username}`}
                          className="flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium text-slate-300 hover:text-emerald-300 hover:bg-[#171c27] border border-transparent hover:border-[#2a3142] cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" aria-hidden="true" />
                          <span>Reset Status</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveAccount(account.id)}
                          title="Remove"
                          aria-label={`Remove @${account.username}`}
                          className="flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium text-slate-400 hover:text-rose-300 hover:bg-[#171c27] border border-transparent hover:border-rose-500/30 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                          <span>Remove</span>
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>

        <div className="shrink-0 flex items-center justify-end gap-2 px-5 py-3.5 border-t border-[#1F2430] bg-[#0B0D12]">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-100 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-[#071015] text-xs font-semibold cursor-pointer"
          >
            Save Settings
          </button>
        </div>
      </div>
    </div>
  );
}
