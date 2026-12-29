import { useState, useEffect } from 'react';
import { X, Server, Cpu, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import type { AppSettings, ExecutionMode } from '../types/studio';
import { normalizeBackendUrl, parseHealthResponse, validateBackendUrl } from '../utils/studioLogic';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  onClose: () => void;
  onSave: (next: AppSettings) => void;
}

export function SettingsModal({ open, settings, onClose, onSave }: SettingsModalProps) {
  const [mode, setMode] = useState<ExecutionMode>(settings.mode);
  const [backendUrl, setBackendUrl] = useState(settings.backendUrl);
  const [testState, setTestState] = useState<'idle' | 'testing' | 'ok' | 'error'>('idle');
  const [testMessage, setTestMessage] = useState('');

  useEffect(() => {
    if (open) {
      const normalized = normalizeBackendUrl(settings.backendUrl);
      const valid = validateBackendUrl(normalized).valid;
      setMode(settings.mode === 'backend' && valid ? 'backend' : 'standalone');
      setBackendUrl(normalized);
      setTestState('idle');
      setTestMessage('');
    }
  }, [open, settings.mode, settings.backendUrl]);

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

  const handleTestConnection = async () => {
    const checked = validateBackendUrl(backendUrl);
    if (!checked.valid) {
      setTestState('error');
      setTestMessage(checked.error ?? 'Invalid backend URL.');
      return;
    }

    setBackendUrl(checked.normalized);
    setTestState('testing');
    setTestMessage('');
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(`${checked.normalized}/health`, {
        method: 'GET',
        signal: controller.signal,
      });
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
      } else {
        setTestState('error');
        setTestMessage(parsed.error ?? `Health check failed (HTTP ${res.status}).`);
      }
    } catch (err) {
      setTestState('error');
      if (err instanceof DOMException && err.name === 'AbortError') {
        setTestMessage(
          'Connection timed out after 10 seconds. Check that the Cloudflare Tunnel and FastAPI backend are running.',
        );
      } else {
        setTestMessage(
          'Could not reach backend API (CORS blocked, tunnel offline, or DNS error). Verify CORS allows this origin and try again.',
        );
      }
    } finally {
      window.clearTimeout(timer);
    }
  };

  const handleSave = () => {
    const normalized = normalizeBackendUrl(backendUrl);
    if (mode === 'backend') {
      const checked = validateBackendUrl(normalized);
      if (!checked.valid) {
        setTestState('error');
        setTestMessage(checked.error ?? 'Enter a valid backend API URL.');
        return;
      }
      onSave({ mode: 'backend', backendUrl: checked.normalized });
    } else {
      onSave({ mode: 'standalone', backendUrl: normalized });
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
      <div className="w-full max-w-md rounded-xl bg-[#0F1219] border border-[#242a38] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#1F2430]">
          <h2 id="settings-modal-title" className="text-sm font-semibold text-slate-100">
            Execution Mode Settings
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

        <div className="p-5 space-y-4">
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
                    Enter a valid Backend API URL below to enable Live Backend Mode.
                  </p>
                )}
              </div>
            </button>
          </div>

          <div className="space-y-2 pt-2">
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
                className="flex-1 px-3 py-2 rounded-lg bg-[#0B0D12] border border-[#252b3b] text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-cyan-400"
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
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-[#1F2430] bg-[#0B0D12]">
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
