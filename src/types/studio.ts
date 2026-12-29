export type ViewMode = 'textured' | 'clay' | 'wireframe' | 'chroma' | 'hairOnly';

export type LightingPreset = 'studio' | 'rim' | 'daylight' | 'turntable';

export type HairStyleType = 'ribbons' | 'strands' | 'tubes';

export type HairZoneId = 'headHair' | 'eyebrows' | 'beard' | 'mustache' | 'stubble';

export type BrushMode = 'none' | 'grow' | 'shrink' | 'pinch' | 'puff';

export type ExecutionMode = 'standalone' | 'backend';

export type PipelineStageStatus = 'idle' | 'running' | 'done' | 'error';

export interface PipelineStageState {
  id: 'glr' | 'gnm' | 'chroma' | 'mesh2hair';
  label: string;
  detail: string;
  status: PipelineStageStatus;
  progress: number;
}

export interface HairZonesEnabled {
  headHair: boolean;
  eyebrows: boolean;
  beard: boolean;
  mustache: boolean;
  stubble: boolean;
}

export interface GroomingConfig {
  zones: HairZonesEnabled;
  style: HairStyleType;
  density: number; // 0.1 - 1.0
  length: number; // 0.2 - 1.5
  volume: number; // 0.0 - 1.5
  curl: number; // 0.0 - 1.0
  color: string; // hex
}

export interface ExpressionState {
  smile: number; // 0 - 1
  blink: number; // 0 - 1
  jawOpen: number; // 0 - 1
  browRaise: number; // 0 - 1
}

export interface GenerationSettings {
  projectionStrength: number; // 0.2 - 1.0
  meshQuality: 'balanced' | 'high';
  autoMatchHairColor: boolean;
}

export interface PhotoSlots {
  front: string | null;
  left: string | null;
  right: string | null;
}

export interface AppSettings {
  mode: ExecutionMode;
  backendUrl: string;
  workerUrl: string;
}

export type KaggleAccountStatus = 'ready' | 'booting' | 'active' | 'quota_hit';

export interface KaggleAccount {
  id: string;
  username: string;
  apiKey: string;
  status: KaggleAccountStatus;
  addedAt: string;
}

export interface GpuConnectionState {
  phase: 'offline' | 'booting' | 'live';
  accountId: string | null;
  username: string | null;
  elapsedSec: number;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'warning' | 'error' | 'info';
  message: string;
}

export interface LandmarkPoint {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  group: 'contour' | 'brow' | 'eye' | 'nose' | 'mouth' | 'mesh';
}

export interface LandmarkEdge {
  a: number;
  b: number;
  group: 'contour' | 'brow' | 'eye' | 'nose' | 'mouth' | 'mesh';
}

export interface HistoryCharacter {
  id: string;
  name: string;
  createdAt: string;
  thumbnail: string;
  mode: ExecutionMode;
  photos: PhotoSlots;
  grooming: GroomingConfig;
  expressions: ExpressionState;
  viewMode: ViewMode;
  triangles: number;
}

export interface ViewportStats {
  fps: number;
  triangles: number;
  vertices: number;
  drawCalls: number;
}

export interface LoadedGlbInfo {
  name: string;
  sizeBytes: number;
  url?: string;
  buffer?: ArrayBuffer;
  source?: 'upload' | 'backend';
}
