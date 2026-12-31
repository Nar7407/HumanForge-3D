import { useCallback, useEffect, useRef, useState } from 'react';
import {
  History,
  Settings,
  Download,
  X,
  AlertTriangle,
  CheckCircle2,
  Zap,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { PhotoUploadPanel } from './components/PhotoUploadPanel';
import { Viewport3D, type Viewport3DHandle } from './components/Viewport3D';
import { GroomingPanel } from './components/GroomingPanel';
import { SettingsModal } from './components/SettingsModal';
import { HistoryDrawer } from './components/HistoryDrawer';
import { PipelineBar } from './components/PipelineBar';
import type {
  AppSettings,
  BrushMode,
  ExpressionState,
  GenerationSettings,
  GpuConnectionState,
  GroomingConfig,
  HistoryCharacter,
  KaggleAccount,
  LightingPreset,
  LoadedGlbInfo,
  LoadedHairGlbInfo,
  PhotoSlots,
  PipelineStageState,
  StudioTurnaroundViews,
  StudioViewId,
  ToastMessage,
  ViewMode,
  ViewportStats,
} from './types/studio';
import {
  DEFAULT_EXPRESSIONS,
  DEFAULT_GENERATION_SETTINGS,
  DEFAULT_GROOMING,
  SAMPLE_PORTRAITS,
  STUDIO_VIEW_META,
  buildBackendFetchInit,
  createEmptyTurnaroundViews,
  createIdlePipelineStages,
  createInitialPipelineStages,
  formatBytes,
  isValidGlbBuffer,
  normalizeBackendUrl,
  parseErrorDetail,
  parseHealthResponse,
  validateBackendUrl,
} from './utils/studioLogic';
import {
  createSessionId,
  formatElapsedTime,
  isTunnelFailureStatus,
  parseWorkerStartResponse,
  parseWorkerStatusResponse,
  pickNextAvailableAccount,
  updateAccountStatus,
  validateWorkerUrl,
} from './utils/kagglePool';
import { parseGnmAnchorsHeader } from './utils/gnmAnchors';
import {
  loadHistory,
  loadKaggleAccounts,
  loadSettings,
  saveHistory,
  saveKaggleAccounts,
  saveSettings,
} from './utils/storage';
import { sampleHairColorFromPhoto } from './utils/sampleColor';
import type { FaceAnalysisResult } from './utils/faceFitMath';

const POLL_INTERVAL_MS = 4_000;
const MAX_BOOT_DURATION_MS = 4 * 60 * 1_000; // 4 minutes

export default function App() {
  const viewportRef = useRef<Viewport3DHandle | null>(null);
  const runIdRef = useRef(0);
  const gpuRunIdRef = useRef(0);
  const gpuAbortRef = useRef<AbortController | null>(null);

  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const settingsRef = useRef<AppSettings>(settings);
  settingsRef.current = settings;

  const [kaggleAccounts, setKaggleAccounts] = useState<KaggleAccount[]>(() => loadKaggleAccounts());
  const accountsRef = useRef<KaggleAccount[]>(kaggleAccounts);
  accountsRef.current = kaggleAccounts;

  const [gpuState, setGpuState] = useState<GpuConnectionState>(() => {
    const initialAccounts = loadKaggleAccounts();
    const initialSettings = loadSettings();
    const active = initialAccounts.find((a) => a.status === 'active');
    if (initialSettings.mode === 'backend' && initialSettings.backendUrl && active) {
      return {
        phase: 'live',
        accountId: active.id,
        username: active.username,
        elapsedSec: 0,
      };
    }
    return {
      phase: 'offline',
      accountId: null,
      username: null,
      elapsedSec: 0,
    };
  });

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [history, setHistory] = useState<HistoryCharacter[]>(() => loadHistory());

  const [photos, setPhotos] = useState<PhotoSlots>({
    front: SAMPLE_PORTRAITS.front,
    left: SAMPLE_PORTRAITS.left,
    right: SAMPLE_PORTRAITS.right,
  });
  const [turnaroundViews, setTurnaroundViews] = useState<StudioTurnaroundViews>(() => ({
    ...createEmptyTurnaroundViews(),
    front: SAMPLE_PORTRAITS.front,
    left90: SAMPLE_PORTRAITS.left,
    right90: SAMPLE_PORTRAITS.right,
  }));
  const [customGlb, setCustomGlb] = useState<LoadedGlbInfo | null>(null);
  const [customHairGlb, setCustomHairGlb] = useState<LoadedHairGlbInfo | null>(null);
  const [generationSettings, setGenerationSettings] = useState<GenerationSettings>(
    DEFAULT_GENERATION_SETTINGS,
  );
  const [generationVersion, setGenerationVersion] = useState(1);
  const [stages, setStages] = useState<PipelineStageState[]>(() => createInitialPipelineStages());
  const [isGenerating, setIsGenerating] = useState(false);
  const [liveProgressText, setLiveProgressText] = useState<string | null>(null);
  const [showLandmarks, setShowLandmarks] = useState(true);
  const [showFaceGuide, setShowFaceGuide] = useState(true);
  const [faceAnalysis, setFaceAnalysis] = useState<FaceAnalysisResult | null>(null);

  const [grooming, setGrooming] = useState<GroomingConfig>(DEFAULT_GROOMING);
  const [expressions, setExpressions] = useState<ExpressionState>(DEFAULT_EXPRESSIONS);
  const [viewMode, setViewMode] = useState<ViewMode>('textured');
  const [lightingPreset, setLightingPreset] = useState<LightingPreset>('studio');
  const [autoRotate, setAutoRotate] = useState(false);
  const [showGrid, setShowGrid] = useState(true);
  const [brushMode, setBrushMode] = useState<BrushMode>('none');
  const [brushRadius, setBrushRadius] = useState(0.28);

  const [viewportStats, setViewportStats] = useState<ViewportStats>({
    fps: 0,
    triangles: 0,
    vertices: 0,
    drawCalls: 0,
  });

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [isExporting, setIsExporting] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    type: 'error' | 'info';
    message: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);

  // Clean up object URLs on unmount or replace
  useEffect(() => {
    return () => {
      if (customGlb?.url) URL.revokeObjectURL(customGlb.url);
    };
  }, [customGlb]);

  useEffect(() => {
    return () => {
      if (customHairGlb?.url) URL.revokeObjectURL(customHairGlb.url);
    };
  }, [customHairGlb]);

  // Abort any background GPU polling on unmount
  useEffect(() => {
    return () => {
      gpuRunIdRef.current += 1;
      gpuAbortRef.current?.abort();
    };
  }, []);

  // Live elapsed timer while booting a Kaggle GPU backend
  useEffect(() => {
    if (gpuState.phase !== 'booting') return;
    const interval = window.setInterval(() => {
      setGpuState((prev) =>
        prev.phase === 'booting' ? { ...prev, elapsedSec: prev.elapsedSec + 1 } : prev,
      );
    }, 1000);
    return () => window.clearInterval(interval);
  }, [gpuState.phase]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (type: ToastMessage['type'], message: string, durationMs = 5000) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, durationMs);
    },
    [],
  );

  const showError = useCallback(
    (message: string, action?: { label: string; onClick: () => void }) => {
      setBanner({
        type: 'error',
        message,
        actionLabel: action?.label,
        onAction: action?.onClick,
      });
    },
    [],
  );

  const showInfo = useCallback((message: string) => {
    setBanner({ type: 'info', message });
  }, []);

  const commitKaggleAccounts = useCallback((next: KaggleAccount[]) => {
    accountsRef.current = next;
    setKaggleAccounts(next);
    saveKaggleAccounts(next);
  }, []);

  const handleSourcePhotoChange = (dataUrl: string | null) => {
    setPhotos((prev) => ({ ...prev, front: dataUrl }));
    setTurnaroundViews((prev) => ({ ...prev, front: dataUrl }));
    if (dataUrl) {
      setStages(
        createIdlePipelineStages().map((s) =>
          s.id === 'views' ? { ...s, status: 'done', progress: 100 } : s,
        ),
      );
    }
  };

  const handleTurnaroundViewChange = (viewId: StudioViewId, dataUrl: string | null) => {
    setTurnaroundViews((prev) => ({ ...prev, [viewId]: dataUrl }));
    if (viewId === 'front') {
      setPhotos((prev) => ({ ...prev, front: dataUrl }));
    } else if (viewId === 'left90') {
      setPhotos((prev) => ({ ...prev, left: dataUrl }));
    } else if (viewId === 'right90') {
      setPhotos((prev) => ({ ...prev, right: dataUrl }));
    }
  };

  const handleGenerateTurnaround = () => {
    pushToast(
      'info',
      'AI 6-view turnaround generation requires a paid Gemini API key (gemini-3.1-flash-lite-image). Upload or replace views manually in the 6 cards.',
      6500,
    );
  };

  const handleRegenerateView = (viewId: StudioViewId) => {
    const meta = STUDIO_VIEW_META.find((m) => m.id === viewId);
    pushToast(
      'info',
      `AI regeneration for ${meta?.badge ?? viewId} requires a paid Gemini API key. Click Replace to upload your own reference photo.`,
      5500,
    );
  };

  const handleLoadSample = () => {
    if (customGlb?.url) URL.revokeObjectURL(customGlb.url);
    if (customHairGlb?.url) URL.revokeObjectURL(customHairGlb.url);
    setCustomGlb(null);
    setCustomHairGlb(null);
    setPhotos({
      front: SAMPLE_PORTRAITS.front,
      left: SAMPLE_PORTRAITS.left,
      right: SAMPLE_PORTRAITS.right,
    });
    setTurnaroundViews({
      ...createEmptyTurnaroundViews(),
      front: SAMPLE_PORTRAITS.front,
      left90: SAMPLE_PORTRAITS.left,
      right90: SAMPLE_PORTRAITS.right,
    });
    setGrooming(DEFAULT_GROOMING);
    setShowLandmarks(true);
    setStages(createInitialPipelineStages());
    setGenerationVersion((v) => v + 1);
    showInfo('Loaded sample studio portrait references.');
  };

  const handleUploadGlb = (file: File) => {
    if (customGlb?.url) URL.revokeObjectURL(customGlb.url);
    const url = URL.createObjectURL(file);
    setCustomGlb({ name: file.name, sizeBytes: file.size, url, source: 'upload' });
    setBanner(null);
    showInfo(`Loaded ${file.name} (${formatBytes(file.size)}) for Mesh2Hair grooming.`);
  };

  const handleClearGlb = () => {
    if (customGlb?.url) URL.revokeObjectURL(customGlb.url);
    setCustomGlb(null);
  };

  const handleImportHairGlb = (file: File) => {
    if (customHairGlb?.url) URL.revokeObjectURL(customHairGlb.url);
    const url = URL.createObjectURL(file);
    setCustomHairGlb({ name: file.name, sizeBytes: file.size, url });
    setBanner(null);
    showInfo(
      `Imported hair groom ${file.name} (${formatBytes(file.size)}) aligned to head root.`,
    );
  };

  const handleClearHairGlb = () => {
    if (customHairGlb?.url) URL.revokeObjectURL(customHairGlb.url);
    setCustomHairGlb(null);
    showInfo('Restored procedural Mesh2Hair preview.');
  };

  const handleHealthCheckSuccess = useCallback((normalizedUrl: string) => {
    setGpuState((prev) => ({
      phase: 'live',
      accountId: prev.accountId,
      username: prev.username,
      elapsedSec: 0,
    }));
    const nextSettings: AppSettings = {
      ...settingsRef.current,
      backendUrl: normalizedUrl,
    };
    setSettings(nextSettings);
    settingsRef.current = nextSettings;
    saveSettings(nextSettings);
  }, []);

  const handleSaveSettings = (next: AppSettings) => {
    setSettings(next);
    settingsRef.current = next;
    saveSettings(next);
    if (next.mode === 'standalone') {
      setGpuState((prev) =>
        prev.phase === 'live' ? { phase: 'offline', accountId: null, username: null, elapsedSec: 0 } : prev,
      );
    }
    showInfo(
      next.mode === 'backend'
        ? `Switched to Live Backend Mode (${next.backendUrl}).`
        : 'Switched to Standalone Preview Mode.',
    );
  };

  const sleepWithAbort = (ms: number, signal: AbortSignal): Promise<boolean> =>
    new Promise((resolve) => {
      if (signal.aborted) {
        resolve(false);
        return;
      }
      const onAbort = () => {
        window.clearTimeout(timer);
        resolve(false);
      };
      const timer = window.setTimeout(() => {
        signal.removeEventListener('abort', onAbort);
        resolve(true);
      }, ms);
      signal.addEventListener('abort', onAbort, { once: true });
    });

  const checkHealthEndpoint = async (
    baseUrl: string,
    parentSignal: AbortSignal,
  ): Promise<boolean> => {
    const controller = new AbortController();
    const onParentAbort = () => controller.abort();
    parentSignal.addEventListener('abort', onParentAbort, { once: true });
    const timer = window.setTimeout(() => controller.abort(), 10_000);
    try {
      const cleanBase = normalizeBackendUrl(baseUrl);
      const healthUrl = `${cleanBase}/health`;
      const res = await fetch(
        healthUrl,
        buildBackendFetchInit(healthUrl, {
          method: 'GET',
          signal: controller.signal,
        }),
      );
      const text = await res.text();
      let body: unknown = null;
      if (text.trim()) {
        try {
          body = JSON.parse(text);
        } catch {
          body = null;
        }
      }
      return parseHealthResponse(res.status, body).ok;
    } catch {
      return false;
    } finally {
      window.clearTimeout(timer);
      parentSignal.removeEventListener('abort', onParentAbort);
    }
  };

  const handleRunGpuBackend = useCallback(
    async (options?: { excludeIds?: string[]; markCurrentQuota?: boolean }) => {
      const currentWorker = settingsRef.current.workerUrl;
      const workerCheck = validateWorkerUrl(currentWorker);
      if (!workerCheck.valid) {
        setSettingsOpen(true);
        showError(
          workerCheck.error ??
            'Configure your Cloudflare Bridge Worker URL in Settings before launching a GPU backend.',
        );
        return;
      }

      if (accountsRef.current.length === 0) {
        setSettingsOpen(true);
        showError('Add at least one Kaggle account in Settings to launch the GPU backend.');
        return;
      }

      if (options?.markCurrentQuota && gpuState.accountId) {
        commitKaggleAccounts(
          updateAccountStatus(accountsRef.current, gpuState.accountId, 'quota_hit'),
        );
      }

      const excludeSet = new Set<string>(options?.excludeIds ?? []);
      const firstCandidate = pickNextAvailableAccount(accountsRef.current, excludeSet);
      if (!firstCandidate) {
        const hasAnyOther = accountsRef.current.some((a) => !excludeSet.has(a.id));
        if (!hasAnyOther && options?.excludeIds?.length) {
          pushToast('warning', 'Add another Kaggle account in Settings to switch.');
          return;
        }
        showError(
          'All Kaggle accounts are marked Quota Hit. Reset status or add another account in Settings.',
        );
        return;
      }

      // Cancel any previous boot attempt cleanly
      gpuAbortRef.current?.abort();
      const abortController = new AbortController();
      gpuAbortRef.current = abortController;
      const runToken = ++gpuRunIdRef.current;

      setBanner(null);
      const attempted = new Set<string>(excludeSet);

      try {
        while (gpuRunIdRef.current === runToken && !abortController.signal.aborted) {
          const account = pickNextAvailableAccount(accountsRef.current, attempted);
          if (!account) {
            setGpuState({
              phase: 'offline',
              accountId: null,
              username: null,
              elapsedSec: 0,
            });
            showError(
              'All available Kaggle accounts hit quota or failed to start. Add another account or reset status in Settings.',
            );
            return;
          }

          attempted.add(account.id);
          const sessionId = createSessionId();

          // Mark account booting immediately and start ticking timer
          commitKaggleAccounts(updateAccountStatus(accountsRef.current, account.id, 'booting'));
          setGpuState({
            phase: 'booting',
            accountId: account.id,
            username: account.username,
            elapsedSec: 0,
          });

          const startController = new AbortController();
          const onParentAbortStart = () => startController.abort();
          abortController.signal.addEventListener('abort', onParentAbortStart, { once: true });
          const startTimer = window.setTimeout(() => startController.abort(), 20_000);

          let startOk = false;
          let startReason = '';
          try {
            const startRes = await fetch(`${workerCheck.normalized}/start`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                username: account.username,
                key: account.apiKey,
                sessionId,
              }),
              signal: startController.signal,
            });
            let body: unknown = null;
            const text = await startRes.text();
            if (text.trim()) {
              try {
                body = JSON.parse(text);
              } catch {
                body = null;
              }
            }
            const parsedStart = parseWorkerStartResponse(startRes.status, body);
            startOk = parsedStart.ok;
            startReason = parsedStart.error ?? 'Failed to start notebook.';
          } catch (startErr) {
            if (abortController.signal.aborted || gpuRunIdRef.current !== runToken) return;
            startOk = false;
            startReason =
              startErr instanceof DOMException && startErr.name === 'AbortError'
                ? 'Bridge worker /start timed out.'
                : 'Could not reach Bridge Worker /start endpoint.';
          } finally {
            window.clearTimeout(startTimer);
            abortController.signal.removeEventListener('abort', onParentAbortStart);
          }

          if (gpuRunIdRef.current !== runToken || abortController.signal.aborted) return;

          if (!startOk) {
            commitKaggleAccounts(updateAccountStatus(accountsRef.current, account.id, 'quota_hit'));
            const fallback = pickNextAvailableAccount(accountsRef.current, attempted);
            if (fallback) {
              pushToast(
                'warning',
                `Account @${account.username} hit limit — failing over to @${fallback.username}...`,
              );
              continue;
            }
            setGpuState({ phase: 'offline', accountId: null, username: null, elapsedSec: 0 });
            showError(`Account @${account.username} failed: ${startReason}`);
            return;
          }

          // Poll GET {workerUrl}/status?sessionId={sessionId} every 4 seconds up to 4 minutes
          const deadline = Date.now() + MAX_BOOT_DURATION_MS;
          let connected = false;
          let failedAccountReason = '';

          while (
            Date.now() < deadline &&
            gpuRunIdRef.current === runToken &&
            !abortController.signal.aborted
          ) {
            const pollWaitOk = await sleepWithAbort(POLL_INTERVAL_MS, abortController.signal);
            if (!pollWaitOk || gpuRunIdRef.current !== runToken) return;

            try {
              const statusRes = await fetch(
                `${workerCheck.normalized}/status?sessionId=${encodeURIComponent(sessionId)}`,
                { method: 'GET', signal: abortController.signal },
              );
              let statusBody: unknown = null;
              const statusText = await statusRes.text();
              if (statusText.trim()) {
                try {
                  statusBody = JSON.parse(statusText);
                } catch {
                  statusBody = null;
                }
              }
              const parsedStatus = parseWorkerStatusResponse(statusRes.status, statusBody);
              if (parsedStatus.quotaHit) {
                failedAccountReason = parsedStatus.error ?? 'Account hit quota during boot.';
                break;
              }
              if (parsedStatus.ready && parsedStatus.tunnelUrl) {
                const healthy = await checkHealthEndpoint(
                  parsedStatus.tunnelUrl,
                  abortController.signal,
                );
                if (gpuRunIdRef.current !== runToken || abortController.signal.aborted) return;
                if (healthy) {
                  const nextSettings: AppSettings = {
                    ...settingsRef.current,
                    mode: 'backend',
                    backendUrl: parsedStatus.tunnelUrl,
                  };
                  setSettings(nextSettings);
                  settingsRef.current = nextSettings;
                  saveSettings(nextSettings);
                  commitKaggleAccounts(
                    updateAccountStatus(accountsRef.current, account.id, 'active'),
                  );
                  setGpuState({
                    phase: 'live',
                    accountId: account.id,
                    username: account.username,
                    elapsedSec: 0,
                  });
                  pushToast('success', 'GNM + GLR GPU Backend Connected!');
                  setBanner(null);
                  connected = true;
                  return;
                }
              }
            } catch {
              if (abortController.signal.aborted || gpuRunIdRef.current !== runToken) return;
              // Transient network glitch during boot — keep polling until deadline
            }
          }

          if (connected || gpuRunIdRef.current !== runToken || abortController.signal.aborted) return;

          // Timed out or quota hit during polling — mark account Quota Hit and fail over
          commitKaggleAccounts(updateAccountStatus(accountsRef.current, account.id, 'quota_hit'));
          const nextFallback = pickNextAvailableAccount(accountsRef.current, attempted);
          if (nextFallback) {
            pushToast(
              'warning',
              `Account @${account.username} ${
                failedAccountReason ? 'hit limit' : 'timed out'
              } — failing over to @${nextFallback.username}...`,
            );
            continue;
          }
          setGpuState({ phase: 'offline', accountId: null, username: null, elapsedSec: 0 });
          showError(
            failedAccountReason
              ? `Account @${account.username} failed: ${failedAccountReason}`
              : `Account @${account.username} timed out waiting for the tunnel after 4 minutes.`,
          );
          return;
        }
      } catch {
        if (gpuRunIdRef.current === runToken && !abortController.signal.aborted) {
          setGpuState({ phase: 'offline', accountId: null, username: null, elapsedSec: 0 });
          showError('Could not launch Kaggle GPU backend. Check Bridge Worker URL and retry.');
        }
      }
    },
    [commitKaggleAccounts, gpuState.accountId, pushToast, showError],
  );

  const handleSwitchAccount = useCallback(() => {
    const excludeIds = gpuState.accountId ? [gpuState.accountId] : undefined;
    const other = pickNextAvailableAccount(
      accountsRef.current,
      excludeIds ? new Set(excludeIds) : undefined,
    );
    if (!other) {
      pushToast('warning', 'No other Ready Kaggle account available. Add one in Settings.');
      return;
    }
    void handleRunGpuBackend({ excludeIds, markCurrentQuota: false });
  }, [gpuState.accountId, handleRunGpuBackend, pushToast]);

  const animateStage = async (
    id: PipelineStageState['id'],
    durationMs: number,
    runToken: number,
  ): Promise<boolean> => {
    const steps = 6;
    for (let i = 1; i <= steps; i++) {
      if (runIdRef.current !== runToken) return false;
      const pct = Math.round((i / steps) * 100);
      setStages((prev) =>
        prev.map((s) =>
          s.id === id
            ? { ...s, status: i === steps ? 'done' : 'running', progress: pct }
            : s,
        ),
      );
      await new Promise((r) => window.setTimeout(r, durationMs / steps));
    }
    return true;
  };

  const handleGenerate = async () => {
    const activeFront = turnaroundViews.front ?? photos.front;
    if (!activeFront || isGenerating) return;
    setBanner(null);
    setIsGenerating(true);
    const token = ++runIdRef.current;
    setStages(createIdlePipelineStages());

    try {
      if (settings.mode === 'backend') {
        const checked = validateBackendUrl(settings.backendUrl);
        if (!checked.valid) {
          throw new Error(checked.error ?? 'Backend API URL is invalid.');
        }

        const progressMsg =
          'Uploading views → GLR v4 landmarks → GNM v4 fit → 360° texture bake...';
        setLiveProgressText(progressMsg);
        setStages((prev) =>
          prev.map((s) => {
            if (s.id === 'views') return { ...s, status: 'done', progress: 100 };
            if (s.id === 'glr') return { ...s, status: 'running', progress: 40 };
            return s;
          }),
        );

        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 90_000);
        const stageTimer = window.setTimeout(() => {
          if (runIdRef.current !== token) return;
          setStages((prev) =>
            prev.map((s) => {
              if (s.id === 'views' || s.id === 'glr') return { ...s, status: 'done', progress: 100 };
              if (s.id === 'gnm') return { ...s, status: 'running', progress: 65 };
              return s;
            }),
          );
        }, 1800);

        const targetBase = normalizeBackendUrl(checked.normalized);
        const reconstructUrl = `${targetBase}/api/reconstruct`;

        try {
          const form = new FormData();
          const frontBlob = await (await fetch(activeFront)).blob();
          const frontExt = frontBlob.type.includes('png') ? 'png' : 'jpg';
          form.append('file', frontBlob, `front.${frontExt}`);

          // Append all available 6-view turnaround images alongside backward-compatible `file`
          for (const meta of STUDIO_VIEW_META) {
            const viewSrc = turnaroundViews[meta.id];
            if (!viewSrc) continue;
            const blob =
              meta.id === 'front' ? frontBlob : await (await fetch(viewSrc)).blob();
            const ext = blob.type.includes('png') ? 'png' : 'jpg';
            form.append(meta.formField, blob, `${meta.id}.${ext}`);
          }

          const res = await fetch(
            reconstructUrl,
            buildBackendFetchInit(reconstructUrl, {
              method: 'POST',
              body: form,
              signal: controller.signal,
            }),
          );

          if (!res.ok) {
            const errorText = await res.text();
            const parsedDetail = parseErrorDetail(res.status, errorText);
            const message = parsedDetail.includes(`${res.status}`)
              ? parsedDetail
              : `HTTP ${res.status}: ${parsedDetail}`;
            const tunnelErr = new Error(message) as Error & { isTunnelError?: boolean };
            tunnelErr.isTunnelError = isTunnelFailureStatus(res.status);
            throw tunnelErr;
          }

          const gnmAnchors = parseGnmAnchorsHeader(res.headers.get('X-GNM-Anchors'));
          const arrayBuffer = await res.arrayBuffer();
          if (!isValidGlbBuffer(arrayBuffer)) {
            throw new Error(
              'Backend returned an invalid .glb payload. Ensure POST /api/reconstruct returns binary model/gltf-binary.',
            );
          }

          if (customGlb?.url) URL.revokeObjectURL(customGlb.url);
          setCustomGlb({
            name: 'gnm_reconstructed.glb',
            sizeBytes: arrayBuffer.byteLength,
            buffer: arrayBuffer,
            source: 'backend',
            anchors: gnmAnchors,
          });
          // Default facial hair overlays OFF initially on live GNM meshes so photo-projected
          // brows/mustache/stubble render cleanly without double-layering
          setGrooming((prev) => ({
            ...prev,
            zones: {
              ...prev.zones,
              eyebrows: false,
              mustache: false,
              stubble: false,
            },
          }));
          setGpuState((prev) => ({
            phase: 'live',
            accountId: prev.accountId,
            username: prev.username,
            elapsedSec: 0,
          }));
          setStages(createInitialPipelineStages());
          setShowLandmarks(true);
          showInfo(
            `Live GNM v4 reconstruction completed (${formatBytes(arrayBuffer.byteLength)}).`,
          );
          return;
        } catch (backendErr) {
          const isTimeout =
            backendErr instanceof DOMException && backendErr.name === 'AbortError';
          const isNetErr = backendErr instanceof TypeError;
          const isTunnelStatusErr = Boolean(
            backendErr instanceof Error &&
              (backendErr as Error & { isTunnelError?: boolean }).isTunnelError,
          );
          const rawErrMsg =
            backendErr instanceof Error && backendErr.message
              ? backendErr.message
              : String(backendErr);
          if (isTimeout) {
            const err = new Error(
              `Reconstruction timed out after 90 seconds (${rawErrMsg}). Check GPU worker status and retry.`,
            ) as Error & { isTunnelError?: boolean };
            err.isTunnelError = true;
            throw err;
          }
          if (isNetErr) {
            const err = new Error(
              `Could not reach ${reconstructUrl} (${rawErrMsg}). Check CORS headers, tunnel status, or reconnect.`,
            ) as Error & { isTunnelError?: boolean };
            err.isTunnelError = true;
            throw err;
          }
          if (isTunnelStatusErr) {
            throw backendErr;
          }
          throw backendErr;
        } finally {
          window.clearTimeout(timeoutId);
          window.clearTimeout(stageTimer);
          if (runIdRef.current === token) {
            setLiveProgressText(null);
          }
        }
      }

      // Standalone 7-step pipeline simulation
      setShowLandmarks(true);
      if (!(await animateStage('views', 240, token))) return;
      if (!(await animateStage('glr', 360, token))) return;
      if (!(await animateStage('gnm', 420, token))) return;
      if (!(await animateStage('texture', 380, token))) return;
      setGenerationVersion((v) => v + 1);
      if (!(await animateStage('chroma', 300, token))) return;
      if (!(await animateStage('mesh2hair', 380, token))) return;
      viewportRef.current?.rebuildHair();
      if (!(await animateStage('assembly', 240, token))) return;
      showInfo('Standalone 7-step reconstruction complete.');
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Reconstruction request failed. Check Settings or use Standalone Preview Mode.';
      const shouldOfferReconnect =
        settings.mode === 'backend' &&
        Boolean(err instanceof Error && (err as Error & { isTunnelError?: boolean }).isTunnelError);
      setStages((prev) =>
        prev.map((s) => (s.status === 'running' ? { ...s, status: 'error' } : s)),
      );
      if (shouldOfferReconnect) {
        setToasts((prev) => prev.filter((t) => t.type !== 'success'));
        setGpuState((prev) =>
          prev.phase === 'live' ? { phase: 'offline', accountId: prev.accountId, username: prev.username, elapsedSec: 0 } : prev,
        );
        showError(message, {
          label: 'Reconnect / Switch Account',
          onClick: () => {
            const activeId = gpuState.accountId;
            const hasAnother = pickNextAvailableAccount(
              accountsRef.current,
              activeId ? new Set([activeId]) : undefined,
            );
            void handleRunGpuBackend(
              hasAnother && activeId
                ? { excludeIds: [activeId], markCurrentQuota: true }
                : undefined,
            );
          },
        });
      } else {
        showError(message);
      }
    } finally {
      if (runIdRef.current === token) {
        setLiveProgressText(null);
        setIsGenerating(false);
      }
    }
  };

  const handleAutoSampleColor = async () => {
    if (!photos.front) return;
    try {
      const hex = await sampleHairColorFromPhoto(photos.front);
      setGrooming((prev) => ({ ...prev, color: hex }));
      showInfo(`Sampled dominant hair tone ${hex.toUpperCase()} from front portrait.`);
    } catch {
      showError('Could not sample color from the uploaded photo.');
    }
  };

  const handleExport = async (scope: 'head' | 'hair' | 'combined') => {
    if (!viewportRef.current || isExporting) return;
    setIsExporting(scope);
    try {
      const filename =
        scope === 'head'
          ? 'humanforge-head-only.glb'
          : scope === 'hair'
            ? 'humanforge-hair-only.glb'
            : 'humanforge-character.glb';
      const bytes = await viewportRef.current.exportGlb(scope, filename);
      showInfo(`Exported ${filename} (${formatBytes(bytes)}).`);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'GLB export failed.');
    } finally {
      setIsExporting(null);
    }
  };

  const handleExportChromaBust = async () => {
    if (!viewportRef.current || isExporting) return;
    setIsExporting('chroma');
    try {
      const filename = 'humanforge-chroma-key-bust.glb';
      const bytes = await viewportRef.current.exportChromaBustGlb(filename);
      showInfo(`Exported chroma-key bust ${filename} (${formatBytes(bytes)}).`);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Chroma-key bust export failed.');
    } finally {
      setIsExporting(null);
    }
  };

  const handleSaveHistory = () => {
    const thumb = viewportRef.current?.captureThumbnail() ?? '';
    const entry: HistoryCharacter = {
      id: `hf-${Date.now()}`,
      name: customGlb ? customGlb.name.replace(/\.glb$/i, '') : `Character #${history.length + 1}`,
      createdAt: new Date().toISOString(),
      thumbnail: thumb,
      mode: settings.mode,
      photos,
      turnaroundViews,
      grooming,
      expressions,
      viewMode,
      triangles: viewportStats.triangles,
    };
    const next = [entry, ...history].slice(0, 12);
    const saved = saveHistory(next);
    if (!saved.ok) {
      showError(saved.error ?? 'Could not save to local history.');
      return;
    }
    setHistory(next);
    showInfo(`Saved "${entry.name}" to local history.`);
  };

  const handleLoadHistoryItem = (item: HistoryCharacter) => {
    setPhotos(item.photos);
    setTurnaroundViews(
      item.turnaroundViews ?? {
        ...createEmptyTurnaroundViews(),
        front: item.photos.front,
        left90: item.photos.left,
        right90: item.photos.right,
      },
    );
    setGrooming(item.grooming);
    setExpressions(item.expressions);
    setViewMode(item.viewMode);
    setGenerationVersion((v) => v + 1);
    showInfo(`Loaded "${item.name}" from history.`);
  };

  const handleDeleteHistoryItem = (id: string) => {
    const next = history.filter((item) => item.id !== id);
    setHistory(next);
    saveHistory(next);
  };

  const handleSampledHairColor = useCallback((hex: string) => {
    setGrooming((prev) => ({ ...prev, color: hex }));
  }, []);

  return (
    <div className="min-h-screen lg:h-screen flex flex-col bg-[#0B0D12] text-[#E6E9EF] lg:overflow-hidden">
      {/* Studio Top Bar — clean single row, responsive at 390px */}
      <header className="h-12 shrink-0 flex items-center justify-between gap-2 sm:gap-4 px-3 sm:px-4 bg-[#0D1016] border-b border-[#1F2430]">
        <div className="flex items-center gap-2 min-w-0 shrink-0">
          <span className="text-sm font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
            HumanForge 3D
          </span>
        </div>

        <nav className="flex items-center gap-1.5 sm:gap-2.5 text-xs font-medium text-slate-400 min-w-0">
          <button
            type="button"
            disabled={gpuState.phase === 'booting'}
            onClick={() => void handleRunGpuBackend()}
            data-testid="run-gpu-backend-btn"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-65 disabled:cursor-not-allowed"
          >
            {gpuState.phase === 'booting' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">Run GPU Backend</span>
            <span className="sm:hidden">Run GPU</span>
          </button>

          {/* Compact Desktop GPU Status Pill */}
          <div
            data-testid="gpu-status-pill"
            className={`hidden md:flex items-center gap-2 px-2.5 py-1 rounded-md border text-[11px] whitespace-nowrap shrink-0 ${
              gpuState.phase === 'live'
                ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                : gpuState.phase === 'booting'
                  ? 'bg-cyan-500/10 border-cyan-500/35 text-cyan-200'
                  : 'bg-[#12161f] border-[#1F2430] text-slate-400'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                gpuState.phase === 'live'
                  ? 'bg-emerald-400'
                  : gpuState.phase === 'booting'
                    ? 'bg-cyan-400 animate-pulse'
                    : 'bg-slate-500'
              }`}
              aria-hidden="true"
            />
            {gpuState.phase === 'live' ? (
              <>
                <span className="font-medium">
                  {gpuState.username ? `Live GPU (@${gpuState.username})` : 'Live GPU Connected'}
                </span>
                {gpuState.username && (
                  <button
                    type="button"
                    onClick={handleSwitchAccount}
                    className="ml-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-[10px] font-semibold text-emerald-200 cursor-pointer"
                  >
                    <RefreshCw className="w-2.5 h-2.5" aria-hidden="true" />
                    <span>Switch Account</span>
                  </button>
                )}
              </>
            ) : gpuState.phase === 'booting' ? (
              <span className="font-mono tabular-nums">
                Booting on @{gpuState.username}... ({formatElapsedTime(gpuState.elapsedSec)})
              </span>
            ) : (
              <span>Offline (Preview Mode)</span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            aria-label={history.length > 0 ? `History (${history.length})` : 'History'}
            className="flex items-center gap-1.5 px-2 py-1.5 rounded-md hover:bg-[#171c26] hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <History className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden lg:inline">History</span>
            {history.length > 0 && (
              <span className="font-mono text-[10px] text-cyan-400 tabular-nums">
                ({history.length})
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Settings"
            className="flex items-center gap-1.5 px-2 py-1.5 rounded-md hover:bg-[#171c26] hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden lg:inline">Settings</span>
          </button>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            disabled={isExporting !== null}
            onClick={() => void handleExport('combined')}
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md bg-cyan-500 hover:bg-cyan-400 text-[#071015] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export<span className="hidden sm:inline"> GLB</span></span>
          </button>
        </div>
      </header>

      {/* Mobile compact GPU status strip */}
      <div className="md:hidden shrink-0 flex items-center justify-between gap-2 px-3 py-1.5 bg-[#0B0E14] border-b border-[#1F2430] text-[11px]">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              gpuState.phase === 'live'
                ? 'bg-emerald-400'
                : gpuState.phase === 'booting'
                  ? 'bg-cyan-400 animate-pulse'
                  : 'bg-slate-500'
            }`}
            aria-hidden="true"
          />
          <span
            className={`truncate ${
              gpuState.phase === 'live'
                ? 'text-emerald-300 font-medium'
                : gpuState.phase === 'booting'
                  ? 'text-cyan-200 font-mono tabular-nums'
                  : 'text-slate-400'
            }`}
          >
            {gpuState.phase === 'live'
              ? gpuState.username
                ? `Live GPU (@${gpuState.username})`
                : 'Live GPU Connected'
              : gpuState.phase === 'booting'
                ? `Booting on @${gpuState.username}... (${formatElapsedTime(gpuState.elapsedSec)})`
                : 'Offline (Preview Mode)'}
          </span>
        </div>
        {gpuState.phase === 'live' && gpuState.username && (
          <button
            type="button"
            onClick={handleSwitchAccount}
            className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-semibold text-emerald-200 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Switch Account
          </button>
        )}
      </div>

      {/* Non-blocking status / error banner */}
      {banner && (
        <div
          role={banner.type === 'error' ? 'alert' : 'status'}
          className={`shrink-0 flex flex-wrap items-center justify-between gap-3 px-4 py-2 text-xs border-b ${
            banner.type === 'error'
              ? 'bg-rose-950/75 border-rose-500/35 text-rose-200'
              : 'bg-cyan-950/55 border-cyan-500/30 text-cyan-100'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {banner.type === 'error' ? (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-400" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-cyan-400" aria-hidden="true" />
            )}
            <span className="sm:truncate leading-snug">{banner.message}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {banner.actionLabel && banner.onAction && (
              <button
                type="button"
                onClick={banner.onAction}
                className="px-2.5 py-1 rounded-md bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/50 text-[11px] font-semibold text-rose-100 whitespace-nowrap cursor-pointer"
              >
                {banner.actionLabel}
              </button>
            )}
            <button
              type="button"
              onClick={() => setBanner(null)}
              aria-label="Dismiss message"
              className="text-slate-300 hover:text-white shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Three-Panel Desktop Studio / Responsive Stacked Mobile Layout */}
      <main className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-[300px_minmax(0,1fr)_288px]">
        {/* Left Panel: 6-View Studio Reference & Pipeline */}
        <div className="order-2 lg:order-1 min-w-0 lg:min-h-0 lg:overflow-hidden">
          <PhotoUploadPanel
            sourcePhoto={photos.front}
            onSourcePhotoChange={handleSourcePhotoChange}
            turnaroundViews={turnaroundViews}
            onTurnaroundViewChange={handleTurnaroundViewChange}
            onGenerateTurnaround={handleGenerateTurnaround}
            onRegenerateView={handleRegenerateView}
            onLoadSample={handleLoadSample}
            customGlb={customGlb}
            onUploadGlb={handleUploadGlb}
            onClearGlb={handleClearGlb}
            showLandmarks={showLandmarks}
            onToggleLandmarks={setShowLandmarks}
            showFaceGuide={showFaceGuide}
            onToggleFaceGuide={setShowFaceGuide}
            generationSettings={generationSettings}
            onGenerationSettingsChange={setGenerationSettings}
            stages={stages}
            isGenerating={isGenerating}
            onGenerate={() => void handleGenerate()}
            viewMode={viewMode}
            onToggleChromaPreview={() =>
              setViewMode((m) => (m === 'chroma' ? 'textured' : 'chroma'))
            }
            executionMode={settings.mode}
            liveProgressText={liveProgressText}
            faceAnalysis={faceAnalysis}
          />
        </div>

        {/* Center Viewport: 7-Step Pipeline Bar + Interactive Three.js Canvas */}
        <section
          aria-label="3D Human Viewport"
          className="order-1 lg:order-2 min-w-0 flex flex-col h-[500px] lg:h-auto lg:min-h-0 overflow-hidden border-b lg:border-b-0 border-[#1F2430]"
        >
          <PipelineBar stages={stages} />
          <div className="flex-1 min-h-0 relative">
            <Viewport3D
              ref={viewportRef}
              photos={photos}
              generationVersion={generationVersion}
              generationSettings={generationSettings}
              grooming={grooming}
              expressions={expressions}
              viewMode={viewMode}
              onViewModeChange={setViewMode}
              lightingPreset={lightingPreset}
              onLightingPresetChange={setLightingPreset}
              autoRotate={autoRotate}
              onAutoRotateChange={setAutoRotate}
              showGrid={showGrid}
              onShowGridChange={setShowGrid}
              brushMode={brushMode}
              brushRadius={brushRadius}
              customGlb={customGlb}
              customHairGlb={customHairGlb}
              onExpressionsChange={setExpressions}
              onStatsChange={setViewportStats}
              onSampledHairColor={handleSampledHairColor}
              onFaceAnalysis={setFaceAnalysis}
              onError={showError}
            />
          </div>
        </section>

        {/* Right Panel: Mesh2Hair Grooming & Bridge */}
        <div className="order-3 min-w-0 lg:min-h-0 lg:overflow-hidden">
          <GroomingPanel
            grooming={grooming}
            onGroomingChange={setGrooming}
            brushMode={brushMode}
            onBrushModeChange={setBrushMode}
            brushRadius={brushRadius}
            onBrushRadiusChange={setBrushRadius}
            onResetHairDeform={() => {
              viewportRef.current?.rebuildHair();
              showInfo('Reset Mesh2Hair grooming deformations.');
            }}
            onAutoSampleColor={() => void handleAutoSampleColor()}
            hasFrontPhoto={Boolean(photos.front)}
            isExporting={isExporting}
            onExport={(scope) => void handleExport(scope)}
            onExportChromaBust={() => void handleExportChromaBust()}
            customHairGlb={customHairGlb}
            onImportHairGlb={handleImportHairGlb}
            onClearHairGlb={handleClearHairGlb}
            onSaveHistory={handleSaveHistory}
          />
        </div>
      </main>

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        kaggleAccounts={kaggleAccounts}
        onKaggleAccountsChange={commitKaggleAccounts}
        onClose={() => setSettingsOpen(false)}
        onSave={handleSaveSettings}
        onHealthCheckSuccess={handleHealthCheckSuccess}
      />

      <HistoryDrawer
        open={historyOpen}
        items={history}
        onClose={() => setHistoryOpen(false)}
        onLoad={handleLoadHistoryItem}
        onDelete={handleDeleteHistoryItem}
      />

      {/* Non-blocking floating toast notifications */}
      {toasts.length > 0 && (
        <div
          className="fixed top-14 right-4 z-[60] flex flex-col gap-2 w-[calc(100vw-2rem)] max-w-[300px] pointer-events-none"
          aria-live="polite"
          data-testid="toast-stack"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              role="status"
              className={`pointer-events-auto flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg border shadow-xl text-xs ${
                toast.type === 'success'
                  ? 'bg-emerald-950/95 border-emerald-500/45 text-emerald-200'
                  : toast.type === 'warning'
                    ? 'bg-amber-950/95 border-amber-500/45 text-amber-200'
                    : toast.type === 'error'
                      ? 'bg-rose-950/95 border-rose-500/45 text-rose-200'
                      : 'bg-[#111722]/95 border-cyan-500/40 text-cyan-100'
              }`}
            >
              {toast.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" aria-hidden="true" />
              ) : (
                <AlertTriangle
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    toast.type === 'warning'
                      ? 'text-amber-400'
                      : toast.type === 'error'
                        ? 'text-rose-400'
                        : 'text-cyan-400'
                  }`}
                  aria-hidden="true"
                />
              )}
              <span className="leading-snug flex-1">{toast.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="text-slate-400 hover:text-white shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
