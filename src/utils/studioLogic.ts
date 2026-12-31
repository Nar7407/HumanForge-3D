import type {
  AppSettings,
  BrushMode,
  ExpressionState,
  GenerationSettings,
  GroomingConfig,
  HairZoneId,
  LandmarkEdge,
  LandmarkPoint,
  PipelineStageState,
} from '../types/studio';

export const SAMPLE_PORTRAITS = {
  front: '/src/assets/images/sample_portrait_front_1798435579076.jpg',
  left: '/src/assets/images/sample_portrait_left_1798435580522.jpg',
  right: '/src/assets/images/sample_portrait_right_1798435578989.jpg',
} as const;

export const DEFAULT_GROOMING: GroomingConfig = {
  zones: {
    headHair: true,
    eyebrows: true,
    beard: false,
    mustache: true,
    stubble: true,
  },
  style: 'ribbons',
  density: 0.72,
  length: 0.78,
  volume: 0.65,
  curl: 0.32,
  color: '#2d231c',
};

export const DEFAULT_EXPRESSIONS: ExpressionState = {
  smile: 0,
  blink: 0,
  jawOpen: 0,
  browRaise: 0,
};

export const DEFAULT_GENERATION_SETTINGS: GenerationSettings = {
  projectionStrength: 0.9,
  meshQuality: 'high',
  autoMatchHairColor: true,
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  mode: 'standalone',
  backendUrl: '',
  workerUrl: '',
};

export const HAIR_ZONE_META: Array<{ id: HairZoneId; label: string; description: string }> = [
  { id: 'headHair', label: 'Head Hair', description: 'Crown, temples, and nape' },
  { id: 'eyebrows', label: 'Eyebrows', description: 'Supraorbital brow arches' },
  { id: 'beard', label: 'Beard', description: 'Full mandibular & chin growth' },
  { id: 'mustache', label: 'Mustache', description: 'Upper lip philtrum band' },
  { id: 'stubble', label: 'Stubble', description: 'Short cheek & jawline trim' },
];

export const HAIR_COLOR_SWATCHES: Array<{ label: string; hex: string }> = [
  { label: 'Espresso', hex: '#1e1916' },
  { label: 'Dark Brown', hex: '#2d231c' },
  { label: 'Chestnut', hex: '#5a3825' },
  { label: 'Auburn', hex: '#7a3420' },
  { label: 'Dark Blonde', hex: '#8e734c' },
  { label: 'Platinum', hex: '#cfc5b4' },
  { label: 'Silver Gray', hex: '#8b8f96' },
];

export const STUDIO_VIEW_META: Array<{
  id: 'front' | 'left45' | 'right45' | 'left90' | 'right90' | 'back180';
  badge: string;
  label: string;
  formField:
    | 'views_front'
    | 'views_left45'
    | 'views_right45'
    | 'views_left90'
    | 'views_right90'
    | 'views_back180';
  promptAngle: string;
}> = [
  {
    id: 'front',
    badge: 'FRONT 0°',
    label: 'Front',
    formField: 'views_front',
    promptAngle: 'straight-on front portrait (0 degrees)',
  },
  {
    id: 'left45',
    badge: '3/4 LEFT -45°',
    label: '3/4 Left',
    formField: 'views_left45',
    promptAngle: 'three-quarter left profile (-45 degrees)',
  },
  {
    id: 'right45',
    badge: '3/4 RIGHT +45°',
    label: '3/4 Right',
    formField: 'views_right45',
    promptAngle: 'three-quarter right profile (+45 degrees)',
  },
  {
    id: 'left90',
    badge: 'SIDE LEFT -90°',
    label: 'Side Left',
    formField: 'views_left90',
    promptAngle: 'pure left side profile (-90 degrees)',
  },
  {
    id: 'right90',
    badge: 'SIDE RIGHT +90°',
    label: 'Side Right',
    formField: 'views_right90',
    promptAngle: 'pure right side profile (+90 degrees)',
  },
  {
    id: 'back180',
    badge: 'BACK 180°',
    label: 'Back',
    formField: 'views_back180',
    promptAngle: 'rear view of the head and back hair (180 degrees)',
  },
];

export function createEmptyTurnaroundViews() {
  return {
    front: null as string | null,
    left45: null as string | null,
    right45: null as string | null,
    left90: null as string | null,
    right90: null as string | null,
    back180: null as string | null,
  };
}

export function countCapturedViews(views: Record<string, string | null>): number {
  return STUDIO_VIEW_META.reduce((acc, meta) => (views[meta.id] ? acc + 1 : acc), 0);
}

export function createInitialPipelineStages(): PipelineStageState[] {
  return [
    {
      id: 'views',
      stepNumber: 1,
      label: '6-View Studio Refs',
      shortLabel: '6-View Refs',
      detail: 'Capture or replace 360° turnaround portraits',
      status: 'done',
      progress: 100,
    },
    {
      id: 'glr',
      stepNumber: 2,
      label: 'GLR v4 Landmarks',
      shortLabel: 'GLR v4 Landmarks',
      detail: 'Regress dense 2D/3D facial topology & pose',
      status: 'done',
      progress: 100,
    },
    {
      id: 'gnm',
      stepNumber: 3,
      label: 'GNM v4 Parametric Fit',
      shortLabel: 'GNM v4 Fit',
      detail: 'Fit anatomical head & neck base mesh',
      status: 'done',
      progress: 100,
    },
    {
      id: 'texture',
      stepNumber: 4,
      label: '360° Texture Bake',
      shortLabel: '360° Texture',
      detail: 'Project multi-angle UV albedo & micro-detail',
      status: 'done',
      progress: 100,
    },
    {
      id: 'chroma',
      stepNumber: 5,
      label: 'Chroma-Key Mask',
      shortLabel: 'Chroma Mask',
      detail: 'Isolate skin/neck mask & scalp anchors',
      status: 'done',
      progress: 100,
    },
    {
      id: 'mesh2hair',
      stepNumber: 6,
      label: 'Mesh2Hair Grooming',
      shortLabel: 'Mesh2Hair',
      detail: 'Anchor strands or round-trip WebGPU groom',
      status: 'done',
      progress: 100,
    },
    {
      id: 'assembly',
      stepNumber: 7,
      label: 'Final Assembly',
      shortLabel: 'Final Assembly',
      detail: 'Combine head, hair & export binary .glb',
      status: 'done',
      progress: 100,
    },
  ];
}

export function createIdlePipelineStages(): PipelineStageState[] {
  return createInitialPipelineStages().map((s) => ({
    ...s,
    status: 'idle',
    progress: 0,
  }));
}

/**
 * Generates a deterministic, anatomically structured 2D facial landmark mesh
 * in normalized [0..1] portrait space for the GLR v4 preview overlay.
 */
export function generateGlrLandmarkMesh(centerX = 0.5, centerY = 0.46, scale = 1.0): {
  points: LandmarkPoint[];
  edges: LandmarkEdge[];
} {
  const points: LandmarkPoint[] = [];
  const edges: LandmarkEdge[] = [];

  const add = (dx: number, dy: number, group: LandmarkPoint['group']): number => {
    const idx = points.length;
    points.push({
      x: Math.max(0.02, Math.min(0.98, centerX + dx * scale)),
      y: Math.max(0.02, Math.min(0.98, centerY + dy * scale)),
      group,
    });
    return idx;
  };

  const connectLoop = (indices: number[], group: LandmarkEdge['group'], closed = false) => {
    for (let i = 0; i < indices.length - 1; i++) {
      edges.push({ a: indices[i], b: indices[i + 1], group });
    }
    if (closed && indices.length > 2) {
      edges.push({ a: indices[indices.length - 1], b: indices[0], group });
    }
  };

  // Jaw & face contour (17 points)
  const contourAngles = [
    -0.08, 0.08, 0.25, 0.42, 0.6, 0.78, 0.98, 1.24, Math.PI / 2,
    Math.PI - 1.24, Math.PI - 0.98, Math.PI - 0.78, Math.PI - 0.6,
    Math.PI - 0.42, Math.PI - 0.25, Math.PI - 0.08, Math.PI + 0.08,
  ];
  const contourIds: number[] = contourAngles.map((a, i) => {
    const rx = 0.235 - Math.pow(Math.abs(i - 8) / 8, 2) * 0.005;
    const ry = i === 8 ? 0.235 : 0.225;
    const dx = Math.cos(a) * rx;
    const dy = Math.sin(a) * ry - 0.02;
    return add(dx, dy, 'contour');
  });
  connectLoop(contourIds, 'contour', false);

  // Forehead dome points to close upper cranial mesh
  const foreheadIds: number[] = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    const angle = Math.PI + 0.25 + t * (Math.PI - 0.5);
    foreheadIds.push(add(Math.cos(angle) * 0.225, Math.sin(angle) * 0.215 - 0.04, 'mesh'));
  }
  connectLoop(foreheadIds, 'mesh', false);
  edges.push({ a: contourIds[contourIds.length - 1], b: foreheadIds[0], group: 'mesh' });
  edges.push({ a: foreheadIds[foreheadIds.length - 1], b: contourIds[0], group: 'mesh' });

  // Eyebrows
  const leftBrow = [
    add(-0.155, -0.095, 'brow'),
    add(-0.125, -0.118, 'brow'),
    add(-0.085, -0.123, 'brow'),
    add(-0.048, -0.114, 'brow'),
    add(-0.024, -0.104, 'brow'),
  ];
  const rightBrow = [
    add(0.024, -0.104, 'brow'),
    add(0.048, -0.114, 'brow'),
    add(0.085, -0.123, 'brow'),
    add(0.125, -0.118, 'brow'),
    add(0.155, -0.095, 'brow'),
  ];
  connectLoop(leftBrow, 'brow');
  connectLoop(rightBrow, 'brow');

  // Eyes (6 points each)
  const leftEye = [
    add(-0.132, -0.056, 'eye'),
    add(-0.108, -0.072, 'eye'),
    add(-0.078, -0.072, 'eye'),
    add(-0.052, -0.054, 'eye'),
    add(-0.08, -0.041, 'eye'),
    add(-0.109, -0.042, 'eye'),
  ];
  const rightEye = [
    add(0.052, -0.054, 'eye'),
    add(0.078, -0.072, 'eye'),
    add(0.108, -0.072, 'eye'),
    add(0.132, -0.056, 'eye'),
    add(0.109, -0.042, 'eye'),
    add(0.08, -0.041, 'eye'),
  ];
  connectLoop(leftEye, 'eye', true);
  connectLoop(rightEye, 'eye', true);

  // Pupils / iris centers
  const leftPupil = add(-0.093, -0.057, 'eye');
  const rightPupil = add(0.093, -0.057, 'eye');

  // Nose bridge & alar base
  const noseBridge = [
    add(0, -0.088, 'nose'),
    add(0, -0.045, 'nose'),
    add(0, -0.002, 'nose'),
    add(0, 0.036, 'nose'),
  ];
  connectLoop(noseBridge, 'nose');
  const noseBase = [
    add(-0.052, 0.045, 'nose'),
    add(-0.025, 0.054, 'nose'),
    add(0, 0.058, 'nose'),
    add(0.025, 0.054, 'nose'),
    add(0.052, 0.045, 'nose'),
  ];
  connectLoop(noseBase, 'nose');
  edges.push({ a: noseBridge[2], b: noseBase[0], group: 'mesh' });
  edges.push({ a: noseBridge[2], b: noseBase[4], group: 'mesh' });
  edges.push({ a: noseBridge[3], b: noseBase[0], group: 'mesh' });
  edges.push({ a: noseBridge[3], b: noseBase[4], group: 'mesh' });

  // Outer lips
  const outerLips = [
    add(-0.082, 0.114, 'mouth'),
    add(-0.052, 0.099, 'mouth'),
    add(-0.022, 0.093, 'mouth'),
    add(0, 0.098, 'mouth'),
    add(0.022, 0.093, 'mouth'),
    add(0.052, 0.099, 'mouth'),
    add(0.082, 0.114, 'mouth'),
    add(0.052, 0.136, 'mouth'),
    add(0.022, 0.145, 'mouth'),
    add(0, 0.147, 'mouth'),
    add(-0.022, 0.145, 'mouth'),
    add(-0.052, 0.136, 'mouth'),
  ];
  connectLoop(outerLips, 'mouth', true);
  // Inner lip parting line
  const innerLine = [
    outerLips[0],
    add(-0.032, 0.114, 'mouth'),
    add(0, 0.116, 'mouth'),
    add(0.032, 0.114, 'mouth'),
    outerLips[6],
  ];
  connectLoop(innerLine, 'mouth');

  // Cheek & structural triangulation edges (GNM mesh feel)
  const leftCheek = add(-0.148, 0.032, 'mesh');
  const rightCheek = add(0.148, 0.032, 'mesh');
  const chinCenter = add(0, 0.188, 'mesh');
  const glabella = noseBridge[0];

  const meshPairs: Array<[number, number]> = [
    [foreheadIds[1], leftBrow[0]],
    [foreheadIds[2], leftBrow[2]],
    [foreheadIds[3], glabella],
    [foreheadIds[4], rightBrow[2]],
    [foreheadIds[5], rightBrow[4]],
    [leftBrow[4], glabella],
    [rightBrow[0], glabella],
    [leftBrow[0], leftEye[0]],
    [leftBrow[2], leftEye[1]],
    [leftBrow[4], leftEye[3]],
    [rightBrow[4], rightEye[3]],
    [rightBrow[2], rightEye[2]],
    [rightBrow[0], rightEye[0]],
    [leftEye[0], leftCheek],
    [leftEye[5], leftCheek],
    [leftEye[4], noseBase[0]],
    [leftEye[3], noseBridge[1]],
    [rightEye[3], rightCheek],
    [rightEye[5], rightCheek],
    [rightEye[4], noseBase[4]],
    [rightEye[0], noseBridge[1]],
    [leftPupil, leftEye[1]],
    [rightPupil, rightEye[2]],
    [contourIds[14], leftCheek],
    [contourIds[12], leftCheek],
    [contourIds[2], rightCheek],
    [contourIds[4], rightCheek],
    [leftCheek, noseBase[0]],
    [leftCheek, outerLips[0]],
    [rightCheek, noseBase[4]],
    [rightCheek, outerLips[6]],
    [noseBase[0], outerLips[0]],
    [noseBase[1], outerLips[1]],
    [noseBase[2], outerLips[3]],
    [noseBase[3], outerLips[5]],
    [noseBase[4], outerLips[6]],
    [contourIds[11], outerLips[0]],
    [contourIds[10], outerLips[11]],
    [contourIds[9], chinCenter],
    [contourIds[8], chinCenter],
    [contourIds[7], chinCenter],
    [contourIds[6], outerLips[7]],
    [contourIds[5], outerLips[6]],
    [outerLips[10], chinCenter],
    [outerLips[9], chinCenter],
    [outerLips[8], chinCenter],
  ];

  for (const [a, b] of meshPairs) {
    edges.push({ a, b, group: 'mesh' });
  }

  return { points, edges };
}

/**
 * Computes the smooth spherical falloff weight (0..1) for a vertex at distance `dist`
 * from a sculpting brush center of radius `radius`.
 */
export function computeBrushFalloff(dist: number, radius: number): number {
  if (radius <= 0 || dist >= radius) return 0;
  const t = 1 - dist / radius;
  return t * t * (3 - 2 * t); // smoothstep
}

/**
 * Computes a single vertex offset vector for the interactive hair brush modes.
 * Kept pure so it can be unit tested directly.
 */
export function computeBrushDisplacement(
  mode: BrushMode,
  vx: number,
  vy: number,
  vz: number,
  nx: number,
  ny: number,
  nz: number,
  hitX: number,
  hitY: number,
  hitZ: number,
  strength: number,
  weight: number,
): [number, number, number] {
  if (mode === 'none' || weight <= 0) return [0, 0, 0];
  const f = strength * weight;
  if (mode === 'grow') {
    return [nx * f, ny * f, nz * f];
  }
  if (mode === 'shrink') {
    return [-nx * f * 0.85, -ny * f * 0.85, -nz * f * 0.85];
  }
  if (mode === 'pinch') {
    return [(hitX - vx) * f * 2.2, (hitY - vy) * f * 2.2, (hitZ - vz) * f * 2.2];
  }
  // puff: push radially outward from brush center & slightly along normal
  const dx = vx - hitX;
  const dy = vy - hitY;
  const dz = vz - hitZ;
  const len = Math.hypot(dx, dy, dz) || 1;
  return [
    ((dx / len) * 0.55 + nx * 0.65) * f,
    ((dy / len) * 0.55 + ny * 0.65) * f,
    ((dz / len) * 0.55 + nz * 0.65) * f,
  ];
}

export function normalizeBackendUrl(rawUrl: string): string {
  let clean = rawUrl.trim();
  if (!clean) return '';
  // Force https:// to avoid Mixed Content errors on HTTPS studio origins
  clean = clean.replace(/^http:\/\//i, 'https://');
  // Strip trailing slashes and any trailing /health segment(s)
  clean = clean.replace(/\/+$/, '');
  while (/\/health$/i.test(clean)) {
    clean = clean.replace(/\/health$/i, '').replace(/\/+$/, '');
  }
  return clean;
}

export function buildBackendHeaders(
  url: string,
  extra?: Record<string, string>,
): Record<string, string> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  const lower = url.toLowerCase();
  if (lower.includes('pinggy')) {
    headers['X-Pinggy-No-Screen'] = '1';
  }
  if (lower.includes('ngrok')) {
    headers['ngrok-skip-browser-warning'] = 'true';
  }
  return headers;
}

export function buildBackendFetchInit(url: string, init: RequestInit = {}): RequestInit {
  const extra: Record<string, string> = {};
  if (init.headers) {
    if (init.headers instanceof Headers) {
      init.headers.forEach((value, key) => {
        extra[key] = value;
      });
    } else if (Array.isArray(init.headers)) {
      for (const [key, value] of init.headers) {
        extra[key] = value;
      }
    } else {
      Object.assign(extra, init.headers);
    }
  }
  return {
    ...init,
    mode: 'cors',
    credentials: 'omit',
    headers: buildBackendHeaders(url, extra),
  };
}

export function validateBackendUrl(rawUrl: string): { valid: boolean; normalized: string; error?: string } {
  const clean = normalizeBackendUrl(rawUrl);
  if (!clean) {
    return {
      valid: false,
      normalized: '',
      error: 'Enter a backend API URL (e.g., https://xxxx.trycloudflare.com).',
    };
  }
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { valid: false, normalized: '', error: 'URL must start with https://.' };
    }
    return { valid: true, normalized: clean };
  } catch {
    return { valid: false, normalized: '', error: 'URL format is invalid. Include https:// and a valid host.' };
  }
}

export function parseHealthResponse(
  status: number,
  body: unknown,
): { ok: boolean; label: string; error?: string } {
  if (status < 200 || status >= 300) {
    if (status === 502 || status === 503 || status === 530) {
      return {
        ok: false,
        label: '',
        error: `Tunnel offline or backend unavailable (HTTP ${status}). Check Cloudflare Tunnel and FastAPI server.`,
      };
    }
    return {
      ok: false,
      label: '',
      error: `Health check failed with HTTP ${status}. Verify the /health endpoint.`,
    };
  }

  if (body && typeof body === 'object' && (body as { status?: unknown }).status === 'ok') {
    return { ok: true, label: 'Connected (GNM v4 + GLR v4)' };
  }

  return {
    ok: false,
    label: '',
    error: 'Backend responded, but /health did not return { "status": "ok" }.',
  };
}

export function parseErrorDetail(status: number, rawText: string): string {
  const trimmed = rawText.trim();
  if (trimmed) {
    try {
      const parsed = JSON.parse(trimmed) as { detail?: unknown; error?: unknown; message?: unknown };
      if (typeof parsed.detail === 'string' && parsed.detail.trim()) {
        return parsed.detail.trim();
      }
      if (Array.isArray(parsed.detail) && parsed.detail.length > 0) {
        const first = parsed.detail[0] as { msg?: unknown };
        if (typeof first?.msg === 'string' && first.msg.trim()) {
          return first.msg.trim();
        }
      }
      if (typeof parsed.error === 'string' && parsed.error.trim()) return parsed.error.trim();
      if (typeof parsed.message === 'string' && parsed.message.trim()) return parsed.message.trim();
    } catch {
      // Not JSON — fall through to concise HTTP message
    }
  }
  if (status === 502 || status === 503 || status === 530) {
    return `Tunnel offline or backend unreachable (HTTP ${status}).`;
  }
  return `Backend reconstruction failed with HTTP ${status}.`;
}

export function isValidGlbBuffer(buffer: ArrayBuffer): boolean {
  if (!buffer || buffer.byteLength < 12) return false;
  const view = new DataView(buffer);
  // Little-endian ASCII "glTF" magic header (0x46546C67)
  return view.getUint32(0, true) === 0x46546c67;
}

export function formatPolyCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '0';
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(2)}M`;
  if (count >= 10_000) return `${(count / 1_000).toFixed(1)}k`;
  return count.toLocaleString('en-US');
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Estimates average RGB color inside a normalized image region from RGBA pixel data.
 */
export function averageRegionColor(
  rgba: Uint8ClampedArray | number[],
  width: number,
  height: number,
  x0Norm: number,
  y0Norm: number,
  x1Norm: number,
  y1Norm: number,
): string {
  const x0 = Math.max(0, Math.floor(x0Norm * width));
  const y0 = Math.max(0, Math.floor(y0Norm * height));
  const x1 = Math.min(width, Math.ceil(x1Norm * width));
  const y1 = Math.min(height, Math.ceil(y1Norm * height));

  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const idx = (y * width + x) * 4;
      const a = rgba[idx + 3] ?? 255;
      if (a < 128) continue;
      rSum += rgba[idx];
      gSum += rgba[idx + 1];
      bSum += rgba[idx + 2];
      count++;
    }
  }

  if (count === 0) return '#2d231c';
  return rgbToHex(rSum / count, gSum / count, bSum / count);
}
