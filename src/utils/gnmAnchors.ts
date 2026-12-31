import type { GnmAnchors, Vec3Point } from '../types/studio';

export interface Box3Transform {
  center: Vec3Point;
  scale: number;
  yOffset: number;
}

function toVec3Point(raw: unknown): Vec3Point | null {
  if (Array.isArray(raw) && raw.length >= 3) {
    const x = Number(raw[0]);
    const y = Number(raw[1]);
    const z = Number(raw[2]);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      return { x, y, z };
    }
    return null;
  }
  if (raw && typeof raw === 'object') {
    const rec = raw as { x?: unknown; y?: unknown; z?: unknown };
    const x = Number(rec.x);
    const y = Number(rec.y);
    const z = Number(rec.z);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      return { x, y, z };
    }
  }
  return null;
}

function toVec3Array(raw: unknown): Vec3Point[] {
  if (!Array.isArray(raw)) return [];
  const out: Vec3Point[] = [];
  for (const item of raw) {
    const p = toVec3Point(item);
    if (p) out.push(p);
  }
  return out;
}

/**
 * Safely parses the optional X-GNM-Anchors HTTP response header JSON.
 * Accepts either [x, y, z] tuples or { x, y, z } objects, and tolerates
 * URL-encoded JSON header strings.
 */
export function parseGnmAnchorsHeader(rawHeader: string | null | undefined): GnmAnchors | null {
  if (!rawHeader || !rawHeader.trim()) return null;
  const trimmed = rawHeader.trim();

  let parsed: unknown = null;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    try {
      parsed = JSON.parse(decodeURIComponent(trimmed));
    } catch {
      return null;
    }
  }

  if (!parsed || typeof parsed !== 'object') return null;
  const rec = parsed as Record<string, unknown>;

  const anchors: GnmAnchors = {
    rightBrow: toVec3Array(rec.rightBrow),
    leftBrow: toVec3Array(rec.leftBrow),
    mustacheCenter: toVec3Point(rec.mustacheCenter),
    mouthLeft: toVec3Point(rec.mouthLeft),
    mouthRight: toVec3Point(rec.mouthRight),
    chin: toVec3Point(rec.chin),
    jawContour: toVec3Array(rec.jawContour),
    scalpTop: toVec3Point(rec.scalpTop),
    bboxMin: toVec3Point(rec.bboxMin),
    bboxMax: toVec3Point(rec.bboxMax),
  };

  const hasUsefulData =
    anchors.rightBrow.length > 0 ||
    anchors.leftBrow.length > 0 ||
    anchors.mustacheCenter !== null ||
    anchors.mouthLeft !== null ||
    anchors.mouthRight !== null ||
    anchors.chin !== null ||
    anchors.jawContour.length > 0 ||
    anchors.scalpTop !== null;

  return hasUsefulData ? anchors : null;
}

/**
 * Applies the exact same Box3 centering + uniform scaling transform used on the
 * loaded GNM .glb mesh to a raw anchor point so hair anchors live cleanly in
 * hairGroup local space.
 */
export function transformAnchorPoint(point: Vec3Point, tx: Box3Transform): Vec3Point {
  return {
    x: (point.x - tx.center.x) * tx.scale,
    y: (point.y - tx.center.y) * tx.scale + tx.yOffset,
    z: (point.z - tx.center.z) * tx.scale,
  };
}

export function transformGnmAnchors(anchors: GnmAnchors, tx: Box3Transform): GnmAnchors {
  const mapPoint = (p: Vec3Point | null): Vec3Point | null =>
    p ? transformAnchorPoint(p, tx) : null;
  const mapArr = (arr: Vec3Point[]): Vec3Point[] =>
    arr.map((p) => transformAnchorPoint(p, tx));

  return {
    rightBrow: mapArr(anchors.rightBrow),
    leftBrow: mapArr(anchors.leftBrow),
    mustacheCenter: mapPoint(anchors.mustacheCenter),
    mouthLeft: mapPoint(anchors.mouthLeft),
    mouthRight: mapPoint(anchors.mouthRight),
    chin: mapPoint(anchors.chin),
    jawContour: mapArr(anchors.jawContour),
    scalpTop: mapPoint(anchors.scalpTop),
    bboxMin: mapPoint(anchors.bboxMin),
    bboxMax: mapPoint(anchors.bboxMax),
  };
}

/**
 * Linearly interpolates along a 3D polyline at normalized parameter t in [0..1].
 */
export function samplePolyline(points: Vec3Point[], t: number): {
  point: Vec3Point;
  tangent: Vec3Point;
} {
  if (points.length === 0) {
    return { point: { x: 0, y: 0, z: 0 }, tangent: { x: 1, y: 0, z: 0 } };
  }
  if (points.length === 1) {
    return { point: { ...points[0] }, tangent: { x: 1, y: 0, z: 0 } };
  }

  const clamped = Math.max(0, Math.min(1, t));
  const posF = clamped * (points.length - 1);
  const i0 = Math.min(points.length - 2, Math.floor(posF));
  const i1 = i0 + 1;
  const frac = posF - i0;

  const p0 = points[i0];
  const p1 = points[i1];
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;
  const len = Math.hypot(dx, dy, dz) || 1;

  return {
    point: {
      x: p0.x + dx * frac,
      y: p0.y + dy * frac,
      z: p0.z + dz * frac,
    },
    tangent: {
      x: dx / len,
      y: dy / len,
      z: dz / len,
    },
  };
}

/**
 * Estimates cranial dome bounds and hairline height from transformed GNM anchors
 * so head hair stays strictly above the brow curve and wraps over scalpTop.
 */
export function computeGnmHeadMetrics(anchors: GnmAnchors): {
  center: Vec3Point;
  radiusX: number;
  radiusY: number;
  radiusZ: number;
  headHeight: number;
  browTopY: number;
  hairlineY: number;
  chinY: number;
  scalpTopY: number;
} {
  const allBrows = [...anchors.leftBrow, ...anchors.rightBrow];
  const bboxHeight =
    anchors.bboxMin && anchors.bboxMax
      ? Math.max(0.2, anchors.bboxMax.y - anchors.bboxMin.y)
      : 0;
  const bboxWidth =
    anchors.bboxMin && anchors.bboxMax
      ? Math.max(0.2, anchors.bboxMax.x - anchors.bboxMin.x)
      : 0;
  const bboxDepth =
    anchors.bboxMin && anchors.bboxMax
      ? Math.max(0.2, anchors.bboxMax.z - anchors.bboxMin.z)
      : 0;

  const browTopY =
    allBrows.length > 0
      ? Math.max(...allBrows.map((p) => p.y))
      : anchors.bboxMax
        ? anchors.bboxMax.y - bboxHeight * 0.34
        : 0.12;

  const chinY =
    anchors.chin?.y ??
    (anchors.jawContour.length > 0
      ? Math.min(...anchors.jawContour.map((p) => p.y))
      : anchors.bboxMin
        ? anchors.bboxMin.y + bboxHeight * 0.12
        : -0.68);

  const scalpTopY =
    anchors.scalpTop?.y ??
    (anchors.bboxMax ? anchors.bboxMax.y : browTopY + Math.max(0.45, (browTopY - chinY) * 0.62));

  const headHeight = Math.max(0.5, bboxHeight || (scalpTopY - chinY) * 1.18);
  const hairlineY = browTopY + Math.max(0.1 * headHeight, (scalpTopY - browTopY) * 0.42);

  const jawXs = anchors.jawContour.map((p) => p.x);
  const jawSpan = jawXs.length >= 2 ? Math.max(...jawXs) - Math.min(...jawXs) : 0;
  const browXs = allBrows.map((p) => p.x);
  const browSpan = browXs.length >= 2 ? Math.max(...browXs) - Math.min(...browXs) : 0;

  const bboxCenterX =
    anchors.bboxMin && anchors.bboxMax ? (anchors.bboxMin.x + anchors.bboxMax.x) * 0.5 : null;
  const bboxCenterZ =
    anchors.bboxMin && anchors.bboxMax ? (anchors.bboxMin.z + anchors.bboxMax.z) * 0.5 : null;

  const centerX =
    bboxCenterX ??
    anchors.scalpTop?.x ??
    (allBrows.length > 0
      ? allBrows.reduce((acc, p) => acc + p.x, 0) / allBrows.length
      : 0);

  const browZ =
    allBrows.length > 0
      ? allBrows.reduce((acc, p) => acc + p.z, 0) / allBrows.length
      : 0.4;

  const radiusX = Math.max(
    0.34,
    Math.min(
      0.9,
      bboxWidth > 0
        ? Math.max(bboxWidth * 0.505, jawSpan * 0.55)
        : (jawSpan || browSpan * 1.35 || 0.78) * 0.56,
    ),
  );
  const radiusZ = Math.max(
    0.38,
    Math.min(
      0.96,
      bboxDepth > 0
        ? Math.max(bboxDepth * 0.495, radiusX * 1.04)
        : radiusX * 1.08,
    ),
  );
  const centerY = (chinY + scalpTopY) * 0.5;
  const radiusY = Math.max(0.42, (scalpTopY - centerY) * 1.03);
  const centerZ =
    bboxCenterZ !== null
      ? anchors.scalpTop
        ? bboxCenterZ * 0.7 + anchors.scalpTop.z * 0.3
        : bboxCenterZ
      : anchors.scalpTop
        ? anchors.scalpTop.z * 0.7 + (browZ - radiusZ * 0.52) * 0.3
        : browZ - radiusZ * 0.62;

  return {
    center: { x: centerX, y: centerY, z: centerZ },
    radiusX,
    radiusY,
    radiusZ,
    headHeight,
    browTopY,
    hairlineY,
    chinY,
    scalpTopY,
  };
}
