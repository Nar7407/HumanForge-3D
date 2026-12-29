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
} from 'lucide-react';
import type {
  ExecutionMode,
  GenerationSettings,
  LoadedGlbInfo,
  PhotoSlots,
  PipelineStageState,
  ViewMode,
} from '../types/studio';
import { formatBytes, generateGlrLandmarkMesh } from '../utils/studioLogic';
import type { FaceAnalysisResult } from '../utils/faceFitMath';

interface PhotoUploadPanelProps {
  photos: PhotoSlots;
  onPhotoChange: (slot: keyof PhotoSlots, dataUrl: string | null) => void;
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

const SLOTS: Array<{ key: keyof PhotoSlots; label: string; required?: boolean }> = [
  { key: 'front', label: 'Front Photo', required: true },
  { key: 'left', label: 'Left Profile' },
  { key: 'right', label: 'Right Profile' },
];

export function PhotoUploadPanel({
  photos,
  onPhotoChange,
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
  const [dragOverSlot, setDragOverSlot] = useState<keyof PhotoSlots | null>(null);
  const glbInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputsRef = useRef<Record<string, HTMLInputElement | null>>({});

  const fallbackMesh = useMemo(() => generateGlrLandmarkMesh(0.5, 0.495, 1.05), []);
  const glrMesh =
    faceAnalysis && faceAnalysis.overlayPoints.length > 0
      ? { points: faceAnalysis.overlayPoints, edges: faceAnalysis.overlayEdges }
      : fallbackMesh;

  const readFileAsDataUrl = (file: File, slot: keyof PhotoSlots) => {
    if (!file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onPhotoChange(slot, reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleDrop = (e: React.DragEvent, slot: keyof PhotoSlots) => {
    e.preventDefault();
    setDragOverSlot(null);
    const file = e.dataTransfer.files?.[0];
    if (file) readFileAsDataUrl(file, slot);
  };

  return (
    <aside className="flex flex-col h-full bg-[#0E1117] border-r border-[#1F2430] overflow-y-auto studio-scroll">
      <div className="p-4 space-y-5">
        {/* Input header */}
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-semibold tracking-wide text-slate-200">
              Multi-Angle Capture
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

        {/* Front Photo Primary Slot */}
        <div className="space-y-2.5">
          {SLOTS.slice(0, 1).map(({ key, label, required }) => {
            const src = photos[key];
            return (
              <div key={key}>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-medium text-slate-300">
                    {label} {required && <span className="text-cyan-400">*</span>}
                  </span>
                  <div className="flex items-center gap-2">
                    {src && (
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
                    setDragOverSlot(key);
                  }}
                  onDragLeave={() => setDragOverSlot(null)}
                  onDrop={(e) => handleDrop(e, key)}
                  className={`relative aspect-[3/3.4] w-full rounded-lg border overflow-hidden transition-colors ${
                    dragOverSlot === key
                      ? 'border-cyan-400 bg-cyan-500/10'
                      : 'border-[#1F2430] bg-[#0B0D12]'
                  }`}
                >
                  {src ? (
                    <>
                      <img
                        src={src}
                        alt="Front portrait input"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover object-center"
                      />

                      {/* Automatic face-centering guide overlay */}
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

                      {/* Stage 1 GLR v4 2D Facial Landmark Mesh Overlay */}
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
                          onClick={() => fileInputsRef.current[key]?.click()}
                          className="px-2 py-1 rounded-md bg-[#0B0D12]/90 border border-[#2a3140] text-[10px] font-medium text-slate-200 hover:border-cyan-500/50 cursor-pointer"
                        >
                          Replace
                        </button>
                        <button
                          type="button"
                          onClick={() => onPhotoChange(key, null)}
                          aria-label="Remove front photo"
                          className="p-1 rounded-md bg-[#0B0D12]/90 border border-[#2a3140] text-slate-400 hover:text-rose-300 cursor-pointer"
                        >
                          <X className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => fileInputsRef.current[key]?.click()}
                      className="w-full h-full flex flex-col items-center justify-center gap-2 p-4 text-center hover:bg-[#131720] transition-colors cursor-pointer"
                    >
                      <ScanFace className="w-7 h-7 text-slate-500" aria-hidden="true" />
                      <span className="text-xs font-medium text-slate-300">
                        Drop front portrait
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Even lighting · neutral pose · JPG or PNG
                      </span>
                    </button>
                  )}
                  <input
                    ref={(el) => {
                      fileInputsRef.current[key] = el;
                    }}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) readFileAsDataUrl(f, key);
                      e.target.value = '';
                    }}
                  />
                </div>
              </div>
            );
          })}

          {/* Optional Left & Right Profile Slots */}
          <div className="grid grid-cols-2 gap-2.5">
            {SLOTS.slice(1).map(({ key, label }) => {
              const src = photos[key];
              return (
                <div key={key}>
                  <span className="block text-[11px] text-slate-400 mb-1">{label}</span>
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverSlot(key);
                    }}
                    onDragLeave={() => setDragOverSlot(null)}
                    onDrop={(e) => handleDrop(e, key)}
                    className={`relative aspect-[3/3.2] rounded-lg border overflow-hidden transition-colors ${
                      dragOverSlot === key
                        ? 'border-cyan-400 bg-cyan-500/10'
                        : 'border-[#1F2430] bg-[#0B0D12]'
                    }`}
                  >
                    {src ? (
                      <>
                        <img
                          src={src}
                          alt={`${label} portrait input`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => onPhotoChange(key, null)}
                          aria-label={`Remove ${label}`}
                          className="absolute top-1.5 right-1.5 p-1 rounded bg-[#0B0D12]/90 border border-[#2a3140] text-slate-400 hover:text-rose-300 cursor-pointer"
                        >
                          <X className="w-2.5 h-2.5" aria-hidden="true" />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => fileInputsRef.current[key]?.click()}
                        className="w-full h-full flex flex-col items-center justify-center gap-1 p-2 text-slate-500 hover:text-slate-300 hover:bg-[#131720] transition-colors cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                        <span className="text-[10px]">Optional</span>
                      </button>
                    )}
                    <input
                      ref={(el) => {
                        fileInputsRef.current[key] = el;
                      }}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) readFileAsDataUrl(f, key);
                        e.target.value = '';
                      }}
                    />
                  </div>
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
            disabled={isGenerating || !photos.front}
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

        {/* 4-Stage Pipeline Stepper */}
        <div className="pt-3 border-t border-[#1F2430]">
          <h3 className="text-xs font-semibold tracking-wide text-slate-200 mb-3">
            Pipeline Stages
          </h3>
          <ol className="space-y-3" aria-label="Reconstruction pipeline stages">
            {stages.map((stage, idx) => {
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
                        idx + 1
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-xs font-medium ${
                            isDone || isRun ? 'text-slate-200' : 'text-slate-400'
                          }`}
                        >
                          {stage.label}
                        </span>
                        <span className="font-mono text-[10px] tabular-nums text-slate-500">
                          {stage.progress}%
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 leading-snug">{stage.detail}</p>
                      {(isRun || (isDone && stage.progress > 0)) && (
                        <div className="mt-1.5 h-[2px] w-full rounded-full bg-[#1b202c] overflow-hidden">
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
