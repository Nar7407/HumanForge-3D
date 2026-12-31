import React, { useMemo, useRef, useState } from 'react';
import {
  Upload,
  Check,
  X,
  ScanFace,
  Box,
  Play,
  Loader2,
  Eye,
  AlertCircle,
  Sparkles,
  RefreshCw,
} from 'lucide-react';
import type {
  ExecutionMode,
  GenerationSettings,
  LoadedGlbInfo,
  PipelineStageState,
  StudioTurnaroundViews,
  StudioViewId,
  ViewMode,
} from '../types/studio';
import {
  STUDIO_VIEW_META,
  countCapturedViews,
  formatBytes,
  generateGlrLandmarkMesh,
} from '../utils/studioLogic';
import type { FaceAnalysisResult } from '../utils/faceFitMath';

interface PhotoUploadPanelProps {
  sourcePhoto: string | null;
  onSourcePhotoChange: (dataUrl: string | null) => void;
  turnaroundViews: StudioTurnaroundViews;
  onTurnaroundViewChange: (viewId: StudioViewId, dataUrl: string | null) => void;
  onGenerateTurnaround: () => void;
  onRegenerateView: (viewId: StudioViewId) => void;
  onLoadSample: () => void;
  customGlb: LoadedGlbInfo | null;
  onUploadGlb: (file: File) => void;
  onClearGlb: () => void;
  showLandmarks: boolean;
  onToggleLandmarks: (next: boolean) => void;
  showFaceGuide: boolean;
  onToggleFaceGuide: (next: boolean) => void;
  generationSettings: GenerationSettings;
  onGenerationSettingsChange: (next: GenerationSettings) => void;
  stages: PipelineStageState[];
  isGenerating: boolean;
  onGenerate: () => void;
  viewMode: ViewMode;
  onToggleChromaPreview: () => void;
  executionMode: ExecutionMode;
  liveProgressText?: string | null;
  faceAnalysis?: FaceAnalysisResult | null;
}

export function PhotoUploadPanel({
  sourcePhoto,
  onSourcePhotoChange,
  turnaroundViews,
  onTurnaroundViewChange,
  onGenerateTurnaround,
  onRegenerateView,
  onLoadSample,
  customGlb,
  onUploadGlb,
  onClearGlb,
  showLandmarks,
  onToggleLandmarks,
  showFaceGuide,
  onToggleFaceGuide,
  generationSettings,
  onGenerationSettingsChange,
  stages,
  isGenerating,
  onGenerate,
  viewMode,
  onToggleChromaPreview,
  executionMode,
  liveProgressText,
  faceAnalysis,
}: PhotoUploadPanelProps) {
  const [dragOverSlot, setDragOverSlot] = useState<'source' | StudioViewId | null>(null);
  const glbInputRef = useRef<HTMLInputElement | null>(null);
  const sourceInputRef = useRef<HTMLInputElement | null>(null);
  const viewInputsRef = useRef<Record<string, HTMLInputElement | null>>({});

  const fallbackMesh = useMemo(() => generateGlrLandmarkMesh(0.5, 0.495, 1.05), []);
  const glrMesh =
    faceAnalysis && faceAnalysis.overlayPoints.length > 0
      ? { points: faceAnalysis.overlayPoints, edges: faceAnalysis.overlayEdges }
      : fallbackMesh;

  const capturedCount = countCapturedViews(turnaroundViews);
  const activeFront = turnaroundViews.front ?? sourcePhoto;

  const readFileAsDataUrl = (file: File, onReady: (dataUrl: string) => void) => {
    if (!file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onReady(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSourceDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOverSlot(null);
    const file = e.dataTransfer.files?.[0];
    if (file) readFileAsDataUrl(file, onSourcePhotoChange);
  };

  const handleViewDrop = (e: React.DragEvent, viewId: StudioViewId) => {
    e.preventDefault();
    setDragOverSlot(null);
    const file = e.dataTransfer.files?.[0];
    if (file) readFileAsDataUrl(file, (url) => onTurnaroundViewChange(viewId, url));
  };

  return (
    <aside className="flex flex-col h-full bg-[#0E1117] border-r border-[#1F2430] overflow-y-auto studio-scroll">
      <div className="p-4 space-y-4">
        {/* Panel Header */}
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-semibold tracking-wide text-slate-200">
              6-View Studio Reference
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {executionMode === 'backend' ? 'Live FastAPI backend' : 'Standalone preview pipeline'}
            </p>
          </div>
          <button
            type="button"
            onClick={onLoadSample}
            className="text-[11px] font-medium text-cyan-400 hover:text-cyan-300 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Load Sample
          </button>
        </div>

        {/* Step 1 Source Front Portrait */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-slate-300">
              Source Portrait <span className="text-cyan-400">*</span>
            </span>
            <div className="flex items-center gap-2">
              {activeFront && (
                <>
                  <button
                    type="button"
                    onClick={() => onToggleFaceGuide(!showFaceGuide)}
                    className={`text-[11px] cursor-pointer ${
                      showFaceGuide ? 'text-slate-200' : 'text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    Guide
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleLandmarks(!showLandmarks)}
                    className={`text-[11px] cursor-pointer ${
                      showLandmarks ? 'text-cyan-300' : 'text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    GLR Mesh
                  </button>
                </>
              )}
            </div>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOverSlot('source');
            }}
            onDragLeave={() => setDragOverSlot(null)}
            onDrop={handleSourceDrop}
            className={`relative aspect-[4/3] w-full rounded-lg border overflow-hidden transition-colors ${
              dragOverSlot === 'source'
                ? 'border-cyan-400 bg-cyan-500/10'
                : 'border-[#1F2430] bg-[#0B0D12]'
            }`}
          >
            {activeFront ? (
              <>
                <img
                  src={activeFront}
                  alt="Front source portrait"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover object-center"
                />

                {showFaceGuide && (
                  <svg
                    viewBox="0 0 100 100"
                    className="absolute inset-0 w-full h-full pointer-events-none"
                    aria-hidden="true"
                  >
                    <ellipse
                      cx="50"
                      cy="46"
                      rx="24"
                      ry="31"
                      fill="none"
                      stroke="rgba(226,232,240,0.42)"
                      strokeWidth="0.45"
                      strokeDasharray="2 1.6"
                    />
                    <line
                      x1="50"
                      y1="10"
                      x2="50"
                      y2="82"
                      stroke="rgba(226,232,240,0.2)"
                      strokeWidth="0.3"
                    />
                    <line
                      x1="22"
                      y1="40"
                      x2="78"
                      y2="40"
                      stroke="rgba(226,232,240,0.2)"
                      strokeWidth="0.3"
                    />
                  </svg>
                )}

                {showLandmarks && (
                  <svg
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    className="absolute inset-0 w-full h-full pointer-events-none"
                    data-testid="glr-landmark-overlay"
                    aria-label="GLR facial landmark mesh overlay"
                  >
                    {glrMesh.edges.map((edge, idx) => {
                      const p1 = glrMesh.points[edge.a];
                      const p2 = glrMesh.points[edge.b];
                      const color =
                        edge.group === 'mesh'
                          ? 'rgba(56,189,248,0.34)'
                          : edge.group === 'contour'
                            ? 'rgba(52,211,153,0.72)'
                            : 'rgba(34,211,238,0.82)';
                      return (
                        <line
                          key={idx}
                          x1={p1.x * 100}
                          y1={p1.y * 100}
                          x2={p2.x * 100}
                          y2={p2.y * 100}
                          stroke={color}
                          strokeWidth={edge.group === 'mesh' ? 0.25 : 0.42}
                        />
                      );
                    })}
                    {glrMesh.points.map((pt, idx) => (
                      <circle
                        key={idx}
                        cx={pt.x * 100}
                        cy={pt.y * 100}
                        r={pt.group === 'mesh' ? 0.48 : 0.65}
                        fill={pt.group === 'contour' ? '#34d399' : '#22d3ee'}
                      />
                    ))}
                  </svg>
                )}

                <div className="absolute bottom-2 right-2 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => sourceInputRef.current?.click()}
                    className="px-2 py-1 rounded-md bg-[#0B0D12]/90 border border-[#2a3140] text-[10px] font-medium text-slate-200 hover:border-cyan-500/50 cursor-pointer"
                  >
                    Replace
                  </button>
                  <button
                    type="button"
                    onClick={() => onSourcePhotoChange(null)}
                    aria-label="Remove source photo"
                    className="p-1 rounded-md bg-[#0B0D12]/90 border border-[#2a3140] text-slate-400 hover:text-rose-300 cursor-pointer"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                </div>
              </>
            ) : (
              <button
                type="button"
                onClick={() => sourceInputRef.current?.click()}
                className="w-full h-full flex flex-col items-center justify-center gap-2 p-4 text-center hover:bg-[#131720] transition-colors cursor-pointer"
              >
                <ScanFace className="w-7 h-7 text-slate-500" aria-hidden="true" />
                <span className="text-xs font-medium text-slate-300">
                  Drop casual front portrait
                </span>
                <span className="text-[11px] text-slate-500">
                  JPG or PNG · neutral pose works best
                </span>
              </button>
            )}
            <input
              ref={sourceInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) readFileAsDataUrl(f, onSourcePhotoChange);
                e.target.value = '';
              }}
            />
          </div>

          <button
            type="button"
            disabled={!sourcePhoto}
            onClick={onGenerateTurnaround}
            data-testid="generate-turnaround-btn"
            className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#161c28] hover:bg-[#1d2536] disabled:bg-[#11151d] disabled:text-slate-600 border border-cyan-500/35 disabled:border-[#1F2430] text-[11px] font-semibold text-cyan-200 transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            <Sparkles className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
            <span>Generate 6-View Studio Turnaround</span>
          </button>
        </div>

        {/* 3x2 Studio Reference Card Grid */}
        <div className="space-y-2 pt-2 border-t border-[#1F2430]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-300">
              Turnaround Views
            </span>
            <span className="font-mono text-[10px] tabular-nums text-emerald-300">
              {capturedCount}/6 CAPTURED
            </span>
          </div>

          <div
            className="grid grid-cols-2 gap-2"
            data-testid="turnaround-grid"
            aria-label="6-view studio turnaround reference cards"
          >
            {STUDIO_VIEW_META.map((meta) => {
              const src = turnaroundViews[meta.id];
              return (
                <div
                  key={meta.id}
                  data-testid={`turnaround-card-${meta.id}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverSlot(meta.id);
                  }}
                  onDragLeave={() => setDragOverSlot(null)}
                  onDrop={(e) => handleViewDrop(e, meta.id)}
                  className={`flex flex-col rounded-lg border overflow-hidden transition-colors ${
                    dragOverSlot === meta.id
                      ? 'border-cyan-400 bg-cyan-500/10'
                      : src
                        ? 'border-emerald-500/30 bg-[#0B0D12]'
                        : 'border-[#1F2430] bg-[#0B0D12]'
                  }`}
                >
                  {/* Angle Header */}
                  <div className="flex items-center justify-between gap-1 px-1.5 py-1 bg-[#121620] border-b border-[#1F2430]">
                    <span className="text-[9px] font-mono font-semibold text-slate-300 truncate">
                      {meta.badge}
                    </span>
                    {src && (
                      <span className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded bg-emerald-500/15 text-[8px] font-mono font-semibold text-emerald-300 shrink-0">
                        <Check className="w-2 h-2" aria-hidden="true" />
                        OK
                      </span>
                    )}
                  </div>

                  {/* Image Slot */}
                  <div className="relative aspect-square w-full bg-[#090b10]">
                    {src ? (
                      <>
                        <img
                          src={src}
                          alt={`${meta.label} studio reference`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => onTurnaroundViewChange(meta.id, null)}
                          aria-label={`Clear ${meta.label} view`}
                          className="absolute top-1 right-1 p-0.5 rounded bg-[#0B0D12]/90 border border-[#2a3140] text-slate-400 hover:text-rose-300 cursor-pointer"
                        >
                          <X className="w-2.5 h-2.5" aria-hidden="true" />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => viewInputsRef.current[meta.id]?.click()}
                        className="w-full h-full flex flex-col items-center justify-center gap-1 p-1.5 text-slate-500 hover:text-slate-300 hover:bg-[#131720] transition-colors cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                        <span className="text-[9px] font-medium">Upload</span>
                      </button>
                    )}
                  </div>

                  {/* Per-card Actions */}
                  <div className="flex items-center divide-x divide-[#1F2430] border-t border-[#1F2430] bg-[#0F131B]">
                    <button
                      type="button"
                      onClick={() => onRegenerateView(meta.id)}
                      title={`Regenerate ${meta.label}`}
                      aria-label={`Regenerate ${meta.label} view`}
                      className="flex-1 flex items-center justify-center gap-1 py-1 text-[9px] font-medium text-slate-400 hover:text-cyan-300 hover:bg-[#151b26] cursor-pointer"
                    >
                      <RefreshCw className="w-2.5 h-2.5" aria-hidden="true" />
                      <span>Regen</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => viewInputsRef.current[meta.id]?.click()}
                      title={`Manually replace ${meta.label}`}
                      aria-label={`Replace ${meta.label} view`}
                      className="flex-1 flex items-center justify-center gap-1 py-1 text-[9px] font-medium text-slate-400 hover:text-emerald-300 hover:bg-[#151b26] cursor-pointer"
                    >
                      <Upload className="w-2.5 h-2.5" aria-hidden="true" />
                      <span>Replace</span>
                    </button>
                  </div>

                  <input
                    ref={(el) => {
                      viewInputsRef.current[meta.id] = el;
                    }}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) readFileAsDataUrl(f, (url) => onTurnaroundViewChange(meta.id, url));
                      e.target.value = '';
                    }}
                  />
                </div>
              );
            })}
          </div>
        </div>

        {/* Direct Pre-Generated .GLB Head Import */}
        <div className="pt-3 border-t border-[#1F2430]">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => glbInputRef.current?.click()}
              className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#151923] hover:bg-[#1b202d] border border-[#252b3b] text-xs font-medium text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Box className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
              <span>Import .GLB Head Mesh</span>
            </button>
            <input
              ref={glbInputRef}
              type="file"
              accept=".glb,.gltf"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadGlb(file);
                e.target.value = '';
              }}
            />
          </div>
          {customGlb && (
            <div className="mt-2 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-cyan-500/10 border border-cyan-500/25 text-[11px]">
              <span className="truncate text-cyan-200">
                {customGlb.source === 'backend' ? 'GNM v4 Mesh' : customGlb.name} ·{' '}
                {formatBytes(customGlb.sizeBytes)}
              </span>
              <button
                type="button"
                onClick={onClearGlb}
                aria-label="Remove imported GLB mesh"
                className="text-slate-400 hover:text-slate-100 shrink-0 cursor-pointer"
              >
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        {/* Reconstruction Settings */}
        <div className="pt-3 border-t border-[#1F2430] space-y-3">
          <h3 className="text-xs font-semibold tracking-wide text-slate-200">
            Reconstruction Settings
          </h3>

          <label className="block">
            <div className="flex justify-between text-[11px] mb-1.5">
              <span className="text-slate-400">Photo Projection Strength</span>
              <span className="font-mono tabular-nums text-slate-300">
                {Math.round(generationSettings.projectionStrength * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.2}
              max={1}
              step={0.05}
              value={generationSettings.projectionStrength}
              onChange={(e) =>
                onGenerationSettingsChange({
                  ...generationSettings,
                  projectionStrength: Number(e.target.value),
                })
              }
              className="studio-slider"
              aria-label="Photo projection strength"
            />
          </label>

          <label className="flex items-center justify-between text-[11px] cursor-pointer">
            <span className="text-slate-400">Auto-match hair color from photo</span>
            <input
              type="checkbox"
              checked={generationSettings.autoMatchHairColor}
              onChange={(e) =>
                onGenerationSettingsChange({
                  ...generationSettings,
                  autoMatchHairColor: e.target.checked,
                })
              }
              className="accent-cyan-400 w-3.5 h-3.5 rounded cursor-pointer"
            />
          </label>
        </div>

        {/* Primary Generate CTA */}
        <div className="space-y-2">
          <button
            type="button"
            disabled={isGenerating || !activeFront}
            onClick={onGenerate}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:bg-[#1b2230] disabled:text-slate-500 text-[#071015] text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>Reconstructing...</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                <span>Generate 3D Human</span>
              </>
            )}
          </button>

          {isGenerating && liveProgressText && (
            <div
              role="status"
              data-testid="live-progress-indicator"
              className="flex items-start gap-2 px-2.5 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-200 leading-snug"
            >
              <Loader2 className="w-3.5 h-3.5 shrink-0 mt-0.5 animate-spin text-emerald-300" aria-hidden="true" />
              <span>{liveProgressText}</span>
            </div>
          )}

          <button
            type="button"
            onClick={onToggleChromaPreview}
            className={`w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
              viewMode === 'chroma'
                ? 'bg-emerald-500/18 border-emerald-500/45 text-emerald-300'
                : 'bg-[#12161f] border-[#1F2430] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{viewMode === 'chroma' ? 'Hide Chroma-Key Mask' : 'Preview Chroma-Key Mask'}</span>
          </button>
        </div>

        {/* 7-Stage Pipeline Stepper */}
        <div className="pt-3 border-t border-[#1F2430]">
          <h3 className="text-xs font-semibold tracking-wide text-slate-200 mb-3">
            Pipeline Stages
          </h3>
          <ol className="space-y-2.5" aria-label="Reconstruction pipeline stages">
            {stages.map((stage) => {
              const isDone = stage.status === 'done';
              const isRun = stage.status === 'running';
              const isErr = stage.status === 'error';
              return (
                <li key={stage.id} className="space-y-1">
                  <div className="flex items-start gap-2.5">
                    <span
                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[9px] font-mono ${
                        isDone
                          ? 'bg-emerald-500/18 border-emerald-500/50 text-emerald-300'
                          : isRun
                            ? 'bg-cyan-500/18 border-cyan-400 text-cyan-300'
                            : isErr
                              ? 'bg-rose-500/18 border-rose-500/50 text-rose-300'
                              : 'bg-[#131720] border-[#262d3d] text-slate-500'
                      }`}
                    >
                      {isDone ? (
                        <Check className="w-2.5 h-2.5" aria-hidden="true" />
                      ) : isRun ? (
                        <Loader2 className="w-2.5 h-2.5 animate-spin" aria-hidden="true" />
                      ) : isErr ? (
                        <AlertCircle className="w-2.5 h-2.5" aria-hidden="true" />
                      ) : (
                        stage.stepNumber
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-[11px] font-medium ${
                            isDone || isRun ? 'text-slate-200' : 'text-slate-400'
                          }`}
                        >
                          {stage.label}
                        </span>
                        <span className="font-mono text-[10px] tabular-nums text-slate-500">
                          {stage.progress}%
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-500 leading-snug">{stage.detail}</p>
                      {(isRun || (isDone && stage.progress > 0)) && (
                        <div className="mt-1 h-[2px] w-full rounded-full bg-[#1b202c] overflow-hidden">
                          <div
                            className={`h-full transition-all duration-200 ${
                              isDone ? 'bg-emerald-400/75' : 'bg-cyan-400'
                            }`}
                            style={{ width: `${stage.progress}%` }}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </aside>
  );
}
