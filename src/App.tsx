import { useCallback, useEffect, useRef, useState } from 'react';
import { History, Settings, Download, X, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { PhotoUploadPanel } from './components/PhotoUploadPanel';
import { Viewport3D, type Viewport3DHandle } from './components/Viewport3D';
import { GroomingPanel } from './components/GroomingPanel';
import { SettingsModal } from './components/SettingsModal';
import { HistoryDrawer } from './components/HistoryDrawer';
import type {
  AppSettings,
  BrushMode,
  ExpressionState,
  GenerationSettings,
  GroomingConfig,
  HistoryCharacter,
  LightingPreset,
  LoadedGlbInfo,
  PhotoSlots,
  PipelineStageState,
  ViewMode,
  ViewportStats,
} from './types/studio';
import {
  DEFAULT_EXPRESSIONS,
  DEFAULT_GENERATION_SETTINGS,
  DEFAULT_GROOMING,
  SAMPLE_PORTRAITS,
  createIdlePipelineStages,
  createInitialPipelineStages,
  formatBytes,
  isValidGlbBuffer,
  parseErrorDetail,
  validateBackendUrl,
} from './utils/studioLogic';
import { loadHistory, loadSettings, saveHistory, saveSettings } from './utils/storage';
import { sampleHairColorFromPhoto } from './utils/sampleColor';
import type { FaceAnalysisResult } from './utils/faceFitMath';

export default function App() {
  const viewportRef = useRef<Viewport3DHandle | null>(null);
  const runIdRef = useRef(0);

  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [history, setHistory] = useState<HistoryCharacter[]>(() => loadHistory());

  const [photos, setPhotos] = useState<PhotoSlots>({
    front: SAMPLE_PORTRAITS.front,
    left: SAMPLE_PORTRAITS.left,
    right: SAMPLE_PORTRAITS.right,
  });
  const [customGlb, setCustomGlb] = useState<LoadedGlbInfo | null>(null);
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
  const [banner, setBanner] = useState<{ type: 'error' | 'info'; message: string } | null>(null);

  // Clean up object URLs on unmount or replace
  useEffect(() => {
    return () => {
      if (customGlb?.url) URL.revokeObjectURL(customGlb.url);
    };
  }, [customGlb]);

  const showError = useCallback((message: string) => {
    setBanner({ type: 'error', message });
  }, []);

  const showInfo = useCallback((message: string) => {
    setBanner({ type: 'info', message });
  }, []);

  const handlePhotoChange = (slot: keyof PhotoSlots, dataUrl: string | null) => {
    setPhotos((prev) => ({ ...prev, [slot]: dataUrl }));
    if (slot === 'front' && dataUrl) {
      setStages(createIdlePipelineStages());
    }
  };

  const handleLoadSample = () => {
    if (customGlb?.url) URL.revokeObjectURL(customGlb.url);
    setCustomGlb(null);
    setPhotos({
      front: SAMPLE_PORTRAITS.front,
      left: SAMPLE_PORTRAITS.left,
      right: SAMPLE_PORTRAITS.right,
    });
    setGrooming(DEFAULT_GROOMING);
    setShowLandmarks(true);
    setStages(createInitialPipelineStages());
    setGenerationVersion((v) => v + 1);
    showInfo('Loaded 3-angle sample photogrammetry portrait.');
  };

  const handleUploadGlb = (file: File) => {
    if (customGlb?.url) URL.revokeObjectURL(customGlb.url);
    const url = URL.createObjectURL(file);
    setCustomGlb({ name: file.name, sizeBytes: file.size, url });
    setBanner(null);
    showInfo(`Loaded ${file.name} (${formatBytes(file.size)}) for Mesh2Hair grooming.`);
  };

  const handleClearGlb = () => {
    if (customGlb?.url) URL.revokeObjectURL(customGlb.url);
    setCustomGlb(null);
  };

  const handleSaveSettings = (next: AppSettings) => {
    setSettings(next);
    saveSettings(next);
    showInfo(
      next.mode === 'backend'
        ? `Switched to Live Backend Mode (${next.backendUrl}).`
        : 'Switched to Standalone Preview Mode.',
    );
  };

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
    if (!photos.front || isGenerating) return;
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
          'Uploading photo → Running GLR v4 landmarks → Fitting GNM v4 3D mesh...';
        setLiveProgressText(progressMsg);
        setStages((prev) =>
          prev.map((s) =>
            s.id === 'glr' ? { ...s, status: 'running', progress: 35 } : s,
          ),
        );

        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 90_000);
        const stageTimer = window.setTimeout(() => {
          if (runIdRef.current !== token) return;
          setStages((prev) =>
            prev.map((s) => {
              if (s.id === 'glr') return { ...s, status: 'done', progress: 100 };
              if (s.id === 'gnm') return { ...s, status: 'running', progress: 65 };
              return s;
            }),
          );
        }, 1800);

        try {
          const form = new FormData();
          const frontBlob = await (await fetch(photos.front)).blob();
          const ext = frontBlob.type.includes('png') ? 'png' : 'jpg';
          form.append('file', frontBlob, `front.${ext}`);

          const res = await fetch(`${checked.normalized}/api/reconstruct`, {
            method: 'POST',
            body: form,
            signal: controller.signal,
          });

          if (!res.ok) {
            const errorText = await res.text();
            throw new Error(parseErrorDetail(res.status, errorText));
          }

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
          });
          setStages(createInitialPipelineStages());
          setShowLandmarks(true);
          showInfo(
            `Live GNM v4 reconstruction completed (${formatBytes(arrayBuffer.byteLength)}).`,
          );
          return;
        } catch (backendErr) {
          if (backendErr instanceof DOMException && backendErr.name === 'AbortError') {
            throw new Error(
              'Reconstruction timed out after 90 seconds. Check GPU worker status and retry.',
            );
          }
          if (backendErr instanceof TypeError) {
            throw new Error(
              'Could not reach backend API (CORS blocked or Cloudflare Tunnel offline). Check Settings and try again.',
            );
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

      // Standalone 4-stage pipeline simulation
      setShowLandmarks(true);
      if (!(await animateStage('glr', 420, token))) return;

      if (!(await animateStage('gnm', 480, token))) return;
      setGenerationVersion((v) => v + 1);

      if (!(await animateStage('chroma', 380, token))) return;

      if (!(await animateStage('mesh2hair', 460, token))) return;
      viewportRef.current?.rebuildHair();
      showInfo('Standalone 4-stage reconstruction complete.');
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Reconstruction request failed. Check Settings or use Standalone Preview Mode.';
      setStages((prev) =>
        prev.map((s) => (s.status === 'running' ? { ...s, status: 'error' } : s)),
      );
      showError(message);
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

  const handleSaveHistory = () => {
    const thumb = viewportRef.current?.captureThumbnail() ?? '';
    const entry: HistoryCharacter = {
      id: `hf-${Date.now()}`,
      name: customGlb ? customGlb.name.replace(/\.glb$/i, '') : `Character #${history.length + 1}`,
      createdAt: new Date().toISOString(),
      thumbnail: thumb,
      mode: settings.mode,
      photos,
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
      <header className="h-12 shrink-0 flex items-center justify-between gap-2 sm:gap-6 px-3 sm:px-4 bg-[#0D1016] border-b border-[#1F2430]">
        <div className="flex items-center gap-2 min-w-0 shrink-0">
          <span className="text-sm font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
            HumanForge 3D
          </span>
        </div>

        <nav className="flex items-center gap-2 sm:gap-4 text-xs font-medium text-slate-400">
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            aria-label={history.length > 0 ? `History (${history.length})` : 'History'}
            className="flex items-center gap-1.5 px-2 py-1.5 rounded-md hover:bg-[#171c26] hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <History className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">History</span>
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
            <span className="hidden sm:inline">Settings</span>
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

      {/* Non-blocking status / error banner */}
      {banner && (
        <div
          role={banner.type === 'error' ? 'alert' : 'status'}
          className={`shrink-0 flex items-center justify-between gap-3 px-4 py-2 text-xs border-b ${
            banner.type === 'error'
              ? 'bg-rose-950/75 border-rose-500/35 text-rose-200'
              : 'bg-cyan-950/55 border-cyan-500/30 text-cyan-100'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {banner.type === 'error' ? (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-400" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-cyan-400" aria-hidden="true" />
            )}
            <span className="truncate">{banner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            aria-label="Dismiss message"
            className="text-slate-300 hover:text-white shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Three-Panel Desktop Studio / Responsive Stacked Mobile Layout */}
      <main className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-[296px_1fr_296px]">
        {/* Left Panel: Input & Pipeline */}
        <div className="order-2 lg:order-1 lg:min-h-0 lg:overflow-hidden">
          <PhotoUploadPanel
            photos={photos}
            onPhotoChange={handlePhotoChange}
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

        {/* Center Viewport: Interactive Three.js Canvas */}
        <section
          aria-label="3D Human Viewport"
          className="order-1 lg:order-2 h-[460px] lg:h-auto lg:min-h-0 border-b lg:border-b-0 border-[#1F2430]"
        >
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
            onExpressionsChange={setExpressions}
            onStatsChange={setViewportStats}
            onSampledHairColor={handleSampledHairColor}
            onFaceAnalysis={setFaceAnalysis}
            onError={showError}
          />
        </section>

        {/* Right Panel: Mesh2Hair Grooming & Export */}
        <div className="order-3 lg:min-h-0 lg:overflow-hidden">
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
            onSaveHistory={handleSaveHistory}
          />
        </div>
      </main>

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSave={handleSaveSettings}
      />

      <HistoryDrawer
        open={historyOpen}
        items={history}
        onClose={() => setHistoryOpen(false)}
        onLoad={handleLoadHistoryItem}
        onDelete={handleDeleteHistoryItem}
      />
    </div>
  );
}
