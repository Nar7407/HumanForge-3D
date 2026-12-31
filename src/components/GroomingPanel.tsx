import { useRef } from 'react';
import {
  Pipette,
  Download,
  Upload,
  BookmarkPlus,
  RotateCcw,
  Loader2,
  MousePointer2,
  ArrowUpRight,
  Minimize2,
  Magnet,
  Maximize2,
  X,
  Scissors,
} from 'lucide-react';
import type {
  BrushMode,
  GroomingConfig,
  HairStyleType,
  LoadedHairGlbInfo,
} from '../types/studio';
import { HAIR_COLOR_SWATCHES, HAIR_ZONE_META, formatBytes } from '../utils/studioLogic';

interface GroomingPanelProps {
  grooming: GroomingConfig;
  onGroomingChange: (next: GroomingConfig) => void;
  brushMode: BrushMode;
  onBrushModeChange: (mode: BrushMode) => void;
  brushRadius: number;
  onBrushRadiusChange: (r: number) => void;
  onResetHairDeform: () => void;
  onAutoSampleColor: () => void;
  hasFrontPhoto: boolean;
  isExporting: string | null;
  onExport: (scope: 'head' | 'hair' | 'combined') => void;
  onExportChromaBust: () => void;
  customHairGlb: LoadedHairGlbInfo | null;
  onImportHairGlb: (file: File) => void;
  onClearHairGlb: () => void;
  onSaveHistory: () => void;
}

const STYLE_OPTIONS: Array<{ id: HairStyleType; label: string }> = [
  { id: 'ribbons', label: 'Ribbons' },
  { id: 'strands', label: 'Strands' },
  { id: 'tubes', label: '3D Tubes' },
];

const BRUSH_TOOLS: Array<{ id: BrushMode; label: string; icon: typeof MousePointer2 }> = [
  { id: 'none', label: 'Orbit', icon: MousePointer2 },
  { id: 'grow', label: 'Grow', icon: ArrowUpRight },
  { id: 'shrink', label: 'Shrink', icon: Minimize2 },
  { id: 'pinch', label: 'Pinch', icon: Magnet },
  { id: 'puff', label: 'Puff', icon: Maximize2 },
];

export function GroomingPanel({
  grooming,
  onGroomingChange,
  brushMode,
  onBrushModeChange,
  brushRadius,
  onBrushRadiusChange,
  onResetHairDeform,
  onAutoSampleColor,
  hasFrontPhoto,
  isExporting,
  onExport,
  onExportChromaBust,
  customHairGlb,
  onImportHairGlb,
  onClearHairGlb,
  onSaveHistory,
}: GroomingPanelProps) {
  const hairInputRef = useRef<HTMLInputElement | null>(null);
  const toggleZone = (id: keyof GroomingConfig['zones']) => {
    onGroomingChange({
      ...grooming,
      zones: {
        ...grooming.zones,
        [id]: !grooming.zones[id],
      },
    });
  };

  return (
    <aside className="flex flex-col h-full bg-[#0E1117] border-l border-[#1F2430] overflow-y-auto studio-scroll">
      <div className="p-4 space-y-5">
        <div>
          <h2 className="text-xs font-semibold tracking-wide text-slate-200">
            Mesh2Hair Grooming
          </h2>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Procedural strands anchored to scalp &amp; jawline
          </p>
        </div>

        {/* 5 Toggleable Anatomical Zones */}
        <div className="space-y-1.5">
          <span className="block text-[11px] font-medium text-slate-400 mb-2">
            Anatomical Zones
          </span>
          {HAIR_ZONE_META.map((zone) => {
            const active = grooming.zones[zone.id];
            return (
              <button
                key={zone.id}
                type="button"
                aria-pressed={active}
                onClick={() => toggleZone(zone.id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-cyan-500/10 border-cyan-500/35 text-slate-100'
                    : 'bg-[#0B0D12] border-[#1F2430] text-slate-400 hover:border-[#2c3344]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium">{zone.label}</div>
                  <div className="text-[10px] text-slate-500 truncate">{zone.description}</div>
                </div>
                <span
                  className={`w-7 h-4 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                    active ? 'bg-cyan-500 justify-end' : 'bg-[#202634] justify-start'
                  }`}
                >
                  <span className="w-3 h-3 rounded-full bg-[#0B0D12]" />
                </span>
              </button>
            );
          })}
        </div>

        {/* Geometry Style Selector */}
        <div className="pt-3 border-t border-[#1F2430]">
          <span className="block text-[11px] font-medium text-slate-400 mb-2">
            Geometry Style
          </span>
          <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[#0B0D12] border border-[#1F2430]">
            {STYLE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={grooming.style === opt.id}
                onClick={() => onGroomingChange({ ...grooming, style: opt.id })}
                className={`py-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  grooming.style === opt.id
                    ? 'bg-[#1e2636] text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Real-Time Grooming Sliders */}
        <div className="pt-3 border-t border-[#1F2430] space-y-3">
          <span className="block text-[11px] font-medium text-slate-400">Parameters</span>

          {(
            [
              { key: 'density', label: 'Density', min: 0.1, max: 1.0, step: 0.02 },
              { key: 'length', label: 'Length', min: 0.25, max: 1.5, step: 0.02 },
              { key: 'volume', label: 'Volume / Puff', min: 0, max: 1.5, step: 0.02 },
              { key: 'curl', label: 'Curl / Noise', min: 0, max: 1.0, step: 0.02 },
            ] as const
          ).map(({ key, label, min, max, step }) => (
            <label key={key} className="block">
              <div className="flex justify-between text-[11px] mb-1">
                <span className="text-slate-400">{label}</span>
                <span className="font-mono tabular-nums text-slate-300">
                  {Math.round(grooming[key] * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={min}
                max={max}
                step={step}
                value={grooming[key]}
                onChange={(e) =>
                  onGroomingChange({ ...grooming, [key]: Number(e.target.value) })
                }
                className="studio-slider"
                aria-label={label}
              />
            </label>
          ))}
        </div>

        {/* Hair Color + Photo Eyedropper */}
        <div className="pt-3 border-t border-[#1F2430] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-400">Hair Color</span>
            <button
              type="button"
              disabled={!hasFrontPhoto}
              onClick={onAutoSampleColor}
              className="flex items-center gap-1 text-[11px] font-medium text-cyan-400 hover:text-cyan-300 disabled:text-slate-600 cursor-pointer disabled:cursor-not-allowed"
            >
              <Pipette className="w-3 h-3" aria-hidden="true" />
              <span>Auto-Sample</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="color"
              value={grooming.color}
              aria-label="Pick hair color"
              onChange={(e) => onGroomingChange({ ...grooming, color: e.target.value })}
              className="w-8 h-8 rounded-md bg-transparent border border-[#2a3140] cursor-pointer p-0"
            />
            <span className="font-mono text-xs text-slate-300 uppercase">{grooming.color}</span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {HAIR_COLOR_SWATCHES.map((swatch) => (
              <button
                key={swatch.hex}
                type="button"
                title={swatch.label}
                aria-label={`Set hair color to ${swatch.label}`}
                onClick={() => onGroomingChange({ ...grooming, color: swatch.hex })}
                className={`w-6 h-6 rounded-md border transition-transform cursor-pointer hover:scale-105 ${
                  grooming.color.toLowerCase() === swatch.hex.toLowerCase()
                    ? 'border-cyan-400 ring-1 ring-cyan-400/50'
                    : 'border-[#2c3445]'
                }`}
                style={{ backgroundColor: swatch.hex }}
              />
            ))}
          </div>
        </div>

        {/* Interactive Grooming Brush Modes */}
        <div className="pt-3 border-t border-[#1F2430] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-400">Sculpt Brush</span>
            <button
              type="button"
              onClick={onResetHairDeform}
              className="flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-200 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Reset Groom</span>
            </button>
          </div>

          <div className="grid grid-cols-5 gap-1">
            {BRUSH_TOOLS.map((tool) => {
              const Icon = tool.icon;
              const active = brushMode === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onBrushModeChange(tool.id)}
                  className={`flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-lg border text-[10px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-cyan-500/18 border-cyan-500/45 text-cyan-200'
                      : 'bg-[#0B0D12] border-[#1F2430] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{tool.label}</span>
                </button>
              );
            })}
          </div>

          {brushMode !== 'none' && (
            <label className="block pt-1">
              <div className="flex justify-between text-[11px] mb-1">
                <span className="text-slate-400">Brush Radius</span>
                <span className="font-mono tabular-nums text-slate-300">
                  {brushRadius.toFixed(2)} m
                </span>
              </div>
              <input
                type="range"
                min={0.12}
                max={0.55}
                step={0.01}
                value={brushRadius}
                onChange={(e) => onBrushRadiusChange(Number(e.target.value))}
                className="studio-slider"
                aria-label="Brush radius"
              />
            </label>
          )}
        </div>

        {/* Real Mesh2Hair WebGPU Round-Trip Bridge */}
        <div className="pt-3 border-t border-[#1F2430] space-y-2" data-testid="mesh2hair-bridge">
          <div className="flex items-center gap-1.5">
            <Scissors className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span className="text-[11px] font-semibold text-slate-200">
              Mesh2Hair Bridge
            </span>
          </div>
          <p className="text-[10px] text-slate-500 leading-snug">
            Round-trip chroma-key busts with <span className="font-mono text-slate-400">vibegameengine/mesh-2-hair</span> and re-import the final hair groom.
          </p>

          <button
            type="button"
            disabled={isExporting !== null}
            onClick={onExportChromaBust}
            data-testid="export-chroma-bust-btn"
            className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500/12 hover:bg-emerald-500/20 disabled:opacity-60 border border-emerald-500/35 text-[11px] font-medium text-emerald-200 transition-colors cursor-pointer"
          >
            {isExporting === 'chroma' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            )}
            <span>Export Chroma-Key Bust (.glb)</span>
          </button>

          <button
            type="button"
            onClick={() => hairInputRef.current?.click()}
            data-testid="import-hair-glb-btn"
            className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#151923] hover:bg-[#1b202d] border border-[#252b3b] text-[11px] font-medium text-slate-200 transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
            <span>Import Hair Groom (.glb)</span>
          </button>
          <input
            ref={hairInputRef}
            type="file"
            accept=".glb,.gltf"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onImportHairGlb(file);
              e.target.value = '';
            }}
          />

          {customHairGlb && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-[10px]">
              <span className="truncate text-emerald-200">
                {customHairGlb.name} · {formatBytes(customHairGlb.sizeBytes)}
              </span>
              <button
                type="button"
                onClick={onClearHairGlb}
                aria-label="Remove imported hair groom"
                className="text-slate-400 hover:text-slate-100 shrink-0 cursor-pointer"
              >
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        {/* Export & Asset History Actions */}
        <div className="pt-3 border-t border-[#1F2430] space-y-2">
          <span className="block text-[11px] font-medium text-slate-400 mb-2">
            Export GLB Assets
          </span>

          <button
            type="button"
            disabled={isExporting !== null}
            onClick={() => onExport('combined')}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:bg-[#1b2230] disabled:text-slate-500 text-[#06120c] text-xs font-semibold transition-colors cursor-pointer"
          >
            {isExporting === 'combined' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>Combined Character (.glb)</span>
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={isExporting !== null}
              onClick={() => onExport('head')}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#151923] hover:bg-[#1b202d] border border-[#252b3b] text-[11px] font-medium text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
            >
              {isExporting === 'head' ? (
                <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="w-3 h-3 text-cyan-400" aria-hidden="true" />
              )}
              <span>Head Only</span>
            </button>

            <button
              type="button"
              disabled={isExporting !== null}
              onClick={() => onExport('hair')}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#151923] hover:bg-[#1b202d] border border-[#252b3b] text-[11px] font-medium text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
            >
              {isExporting === 'hair' ? (
                <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="w-3 h-3 text-cyan-400" aria-hidden="true" />
              )}
              <span>Hair Only</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onSaveHistory}
            className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#0B0D12] hover:bg-[#141822] border border-[#1F2430] text-[11px] font-medium text-slate-300 transition-colors cursor-pointer"
          >
            <BookmarkPlus className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
            <span>Save to Local History</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
