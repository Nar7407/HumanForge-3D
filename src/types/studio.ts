export type ViewMode = 'textured' | 'clay' | 'wireframe' | 'chroma' | 'hairOnly';

export type LightingPreset = 'studio' | 'rim' | 'daylight' | 'turntable';

export type HairStyleType = 'ribbons' | 'strands' | 'tubes';

export type HairZoneId = 'headHair' | 'eyebrows' | 'beard' | 'mustache' | 'stubble';

export type BrushMode = 'none' | 'grow' | 'shrink' | 'pinch' | 'puff';

export type ExecutionMode = 'standalone' | 'backend';

export type PipelineStageStatus = 'idle' | 'running' | 'done' | 'error';

export type PipelineStageId =
  | 'views'
  | 'glr'
  | 'gnm'
  | 'texture'
  | 'chroma'
  | 'mesh2hair'
  | 'assembly';

export interface PipelineStageState {
  id: PipelineStageId;
  stepNumber: number;
  label: string;
  shortLabel: string;
  detail: string;
  status: PipelineStageStatus;
  progress: number;
}

export type StudioViewId =
  | 'front'
  | 'left45'
  | 'right45'
  | 'left90'
  | 'right90'
  | 'back180';

export type StudioTurnaroundViews = Record<StudioViewId, string | null>;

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
  turnaroundViews?: StudioTurnaroundViews;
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

export interface Vec3Point {
  x: number;
  y: number;
  z: number;
}

export interface GnmAnchors {
  rightBrow: Vec3Point[];
  leftBrow: Vec3Point[];
  mustacheCenter: Vec3Point | null;
  mouthLeft: Vec3Point | null;
  mouthRight: Vec3Point | null;
  chin: Vec3Point | null;
  jawContour: Vec3Point[];
  scalpTop: Vec3Point | null;
  bboxMin: Vec3Point | null;
  bboxMax: Vec3Point | null;
}

export interface LoadedGlbInfo {
  name: string;
  sizeBytes: number;
  url?: string;
  buffer?: ArrayBuffer;
  source?: 'upload' | 'backend';
  anchors?: GnmAnchors | null;
}

export interface LoadedHairGlbInfo {
  name: string;
  sizeBytes: number;
  url?: string;
  buffer?: ArrayBuffer;
}
