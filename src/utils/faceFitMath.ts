import type { LandmarkEdge, LandmarkPoint } from '../types/studio';

export interface NormalizedLandmark3D {
  x: number;
  y: number;
  z: number;
}

export interface FaceProportions {
  /** Relative bizygomatic cheek width (1.0 = canonical) */
  faceWidthScale: number;
  /** Relative lower jaw width (1.0 = canonical) */
  jawWidthScale: number;
  /** Relative inter-ocular distance (1.0 = canonical) */
  eyeSpacingScale: number;
  /** Relative vertical eye-to-mouth length (1.0 = canonical) */
  faceLengthScale: number;
  /** Relative nose length (1.0 = canonical) */
  noseLengthScale: number;
  /** Relative nose alar width (1.0 = canonical) */
  noseWidthScale: number;
  /** Relative mouth width (1.0 = canonical) */
  mouthWidthScale: number;
  /** Relative brow height above eyes (1.0 = canonical) */
  browHeightScale: number;
  /** Relative chin drop below lips (1.0 = canonical) */
  chinLengthScale: number;
}

export interface FaceFeatureAnchors {
  /** Midpoint between left & right eye centers (normalized 0..1 image space) */
  eyeMidX: number;
  eyeMidY: number;
  /** Left eye center (viewer's left side of image, smaller x) */
  leftEyeX: number;
  leftEyeY: number;
  /** Right eye center (viewer's right side of image, larger x) */
  rightEyeX: number;
  rightEyeY: number;
  /** Inter-ocular distance in normalized width units */
  eyeDistance: number;
  /** Head roll angle in radians (tilt of eye line) */
  rollRad: number;
  /** Forehead top landmark */
  foreheadY: number;
  /** Nose tip landmark */
  noseTipX: number;
  noseTipY: number;
  /** Mouth center landmark */
  mouthX: number;
  mouthY: number;
  /** Chin bottom landmark */
  chinX: number;
  chinY: number;
  /** Left & right outer cheek contour bounds */
  leftCheekX: number;
  rightCheekX: number;
  /** Left & right brow curves (normalized image coords) */
  leftBrow: NormalizedLandmark3D[];
  rightBrow: NormalizedLandmark3D[];
  /** Upper lip / mustache arc */
  upperLip: NormalizedLandmark3D[];
  /** Jawline contour from viewer-left ear to chin to viewer-right ear */
  jawline: NormalizedLandmark3D[];
  /** Eye contours for crisp aperture cutout alignment */
  leftEyeContour: NormalizedLandmark3D[];
  rightEyeContour: NormalizedLandmark3D[];
}

export interface FaceAnalysisResult {
  source: 'mediapipe' | 'fallback';
  landmarks: NormalizedLandmark3D[] | null;
  proportions: FaceProportions;
  anchors: FaceFeatureAnchors;
  overlayPoints: LandmarkPoint[];
  overlayEdges: LandmarkEdge[];
}

/** Shared canonical facial angles (radians) on the procedural head mesh */
export const HEAD_ANGLES = {
  eyePhi: 0.335,
  eyeTheta: 1.445,
  browTheta: 1.29,
  noseTipTheta: 1.72,
  mouthTheta: 2.025,
  chinTheta: 2.34,
  hairlineCenterTheta: 0.90,
  jawHalfPhi: 1.04,
  /** Canonical head base radii (must match headGeometry.ts) */
  rx: 0.69,
  ry: 0.89,
  rz: 0.81,
} as const;

export const MP_INDICES = {
  foreheadTop: 10,
  chin: 152,
  leftCheek: 234, // viewer left in non-mirrored portrait
  rightCheek: 454, // viewer right
  noseBridge: 6,
  noseTip: 1,
  subnasale: 2,
  leftNoseWing: 129,
  rightNoseWing: 358,
  leftEyeOuter: 33,
  leftEyeInner: 133,
  leftEyeTop: 159,
  leftEyeBottom: 145,
  leftIris: 468,
  rightEyeInner: 362,
  rightEyeOuter: 263,
  rightEyeTop: 386,
  rightEyeBottom: 374,
  rightIris: 473,
  mouthLeft: 61,
  mouthRight: 291,
  lipUpperInner: 13,
  lipLowerInner: 14,
  lipUpperOuter: 0,
  lipLowerOuter: 17,
  leftBrow: [70, 63, 105, 66, 107],
  rightBrow: [336, 296, 334, 293, 300],
  leftEyeLoop: [33, 160, 159, 158, 133, 153, 145, 144],
  rightEyeLoop: [362, 385, 386, 387, 263, 373, 374, 380],
  upperLipArc: [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291],
  jawline: [
    234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152,
    377, 400, 378, 379, 365, 397, 288, 361, 323, 454,
  ],
} as const;

export const DEFAULT_FACE_PROPORTIONS: FaceProportions = {
  faceWidthScale: 1,
  jawWidthScale: 1,
  eyeSpacingScale: 1,
  faceLengthScale: 1,
  noseLengthScale: 1,
  noseWidthScale: 1,
  mouthWidthScale: 1,
  browHeightScale: 1,
  chinLengthScale: 1,
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function gauss(x: number, mu: number, sigma: number): number {
  const d = (x - mu) / sigma;
  return Math.exp(-0.5 * d * d);
}

function gauss2(x: number, y: number, mx: number, my: number, sx: number, sy: number): number {
  return gauss(x, mx, sx) * gauss(y, my, sy);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function createDefaultAnchors(): FaceFeatureAnchors {
  const eyeMidX = 0.5;
  const eyeMidY = 0.43;
  const eyeDist = 0.195;
  const leftEyeX = eyeMidX - eyeDist * 0.5;
  const rightEyeX = eyeMidX + eyeDist * 0.5;
  return {
    eyeMidX,
    eyeMidY,
    leftEyeX,
    leftEyeY: eyeMidY,
    rightEyeX,
    rightEyeY: eyeMidY,
    eyeDistance: eyeDist,
    rollRad: 0,
    foreheadY: 0.23,
    noseTipX: eyeMidX,
    noseTipY: 0.545,
    mouthX: eyeMidX,
    mouthY: 0.635,
    chinX: eyeMidX,
    chinY: 0.745,
    leftCheekX: 0.30,
    rightCheekX: 0.70,
    leftBrow: [
      { x: 0.345, y: 0.382, z: 0 },
      { x: 0.375, y: 0.368, z: 0 },
      { x: 0.412, y: 0.364, z: 0 },
      { x: 0.448, y: 0.370, z: 0 },
      { x: 0.474, y: 0.378, z: 0 },
    ],
    rightBrow: [
      { x: 0.526, y: 0.378, z: 0 },
      { x: 0.552, y: 0.370, z: 0 },
      { x: 0.588, y: 0.364, z: 0 },
      { x: 0.625, y: 0.368, z: 0 },
      { x: 0.655, y: 0.382, z: 0 },
    ],
    upperLip: [
      { x: 0.422, y: 0.625, z: 0 },
      { x: 0.455, y: 0.605, z: 0 },
      { x: 0.482, y: 0.598, z: 0 },
      { x: 0.50, y: 0.602, z: 0 },
      { x: 0.518, y: 0.598, z: 0 },
      { x: 0.545, y: 0.605, z: 0 },
      { x: 0.578, y: 0.625, z: 0 },
    ],
    jawline: Array.from({ length: 17 }, (_, i) => {
      const t = i / 16;
      const a = Math.PI - t * Math.PI;
      return {
        x: 0.5 + Math.cos(a) * 0.195,
        y: 0.51 + Math.sin(a) * 0.235,
        z: 0,
      };
    }),
    leftEyeContour: [
      { x: leftEyeX - 0.036, y: eyeMidY, z: 0 },
      { x: leftEyeX, y: eyeMidY - 0.015, z: 0 },
      { x: leftEyeX + 0.036, y: eyeMidY, z: 0 },
      { x: leftEyeX, y: eyeMidY + 0.013, z: 0 },
    ],
    rightEyeContour: [
      { x: rightEyeX - 0.036, y: eyeMidY, z: 0 },
      { x: rightEyeX, y: eyeMidY - 0.015, z: 0 },
      { x: rightEyeX + 0.036, y: eyeMidY, z: 0 },
      { x: rightEyeX, y: eyeMidY + 0.013, z: 0 },
    ],
  };
}

/**
 * Extracts normalized facial anchors and deformation proportions from real MediaPipe
 * 468 or 478 3D landmarks (normalized 0..1 image coordinates).
 */
export function extractFaceAnalysisFromMediaPipe(
  landmarks: NormalizedLandmark3D[],
  imgWidth = 1,
  imgHeight = 1,
): { proportions: FaceProportions; anchors: FaceFeatureAnchors } {
  const aspect = imgWidth / Math.max(1, imgHeight);
  const pt = (idx: number): NormalizedLandmark3D =>
    landmarks[idx] ?? { x: 0.5, y: 0.5, z: 0 };

  const hasIris = landmarks.length >= 474;
  const lEyeCenter = hasIris
    ? pt(MP_INDICES.leftIris)
    : {
        x: (pt(MP_INDICES.leftEyeOuter).x + pt(MP_INDICES.leftEyeInner).x) * 0.5,
        y: (pt(MP_INDICES.leftEyeTop).y + pt(MP_INDICES.leftEyeBottom).y) * 0.5,
        z: (pt(MP_INDICES.leftEyeOuter).z + pt(MP_INDICES.leftEyeInner).z) * 0.5,
      };
  const rEyeCenter = hasIris
    ? pt(MP_INDICES.rightIris)
    : {
        x: (pt(MP_INDICES.rightEyeOuter).x + pt(MP_INDICES.rightEyeInner).x) * 0.5,
        y: (pt(MP_INDICES.rightEyeTop).y + pt(MP_INDICES.rightEyeBottom).y) * 0.5,
        z: (pt(MP_INDICES.rightEyeOuter).z + pt(MP_INDICES.rightEyeInner).z) * 0.5,
      };

  // Ensure viewer-left eye has smaller x
  const [leftEye, rightEye] =
    lEyeCenter.x <= rEyeCenter.x ? [lEyeCenter, rEyeCenter] : [rEyeCenter, lEyeCenter];

  const eyeMidX = (leftEye.x + rightEye.x) * 0.5;
  const eyeMidY = (leftEye.y + rightEye.y) * 0.5;

  const dxEye = (rightEye.x - leftEye.x) * aspect;
  const dyEye = rightEye.y - leftEye.y;
  const eyeDistPxNorm = Math.max(0.05, Math.hypot(dxEye, dyEye));
  const eyeDistance = Math.max(0.05, Math.hypot(rightEye.x - leftEye.x, rightEye.y - leftEye.y));
  const rollRad = clamp(Math.atan2(dyEye, dxEye), -0.35, 0.35);

  const lCheek = pt(MP_INDICES.leftCheek);
  const rCheek = pt(MP_INDICES.rightCheek);
  const lJaw = pt(172);
  const rJaw = pt(397);
  const noseTip = pt(MP_INDICES.noseTip);
  const lNose = pt(MP_INDICES.leftNoseWing);
  const rNose = pt(MP_INDICES.rightNoseWing);
  const mLeft = pt(MP_INDICES.mouthLeft);
  const mRight = pt(MP_INDICES.mouthRight);
  const lipUp = pt(MP_INDICES.lipUpperInner);
  const lipLow = pt(MP_INDICES.lipLowerInner);
  const chin = pt(MP_INDICES.chin);
  const forehead = pt(MP_INDICES.foreheadTop);
  const lBrowMid = pt(105);
  const rBrowMid = pt(334);

  const faceWidth = Math.hypot((rCheek.x - lCheek.x) * aspect, rCheek.y - lCheek.y);
  const jawWidth = Math.hypot((rJaw.x - lJaw.x) * aspect, rJaw.y - lJaw.y);
  const mouthX = (mLeft.x + mRight.x) * 0.5;
  const mouthY = (lipUp.y + lipLow.y) * 0.5;
  const eyeToMouth = Math.max(0.05, Math.hypot((mouthX - eyeMidX) * aspect, mouthY - eyeMidY));
  const noseLen = Math.max(0.02, Math.hypot((noseTip.x - eyeMidX) * aspect, noseTip.y - eyeMidY));
  const noseW = Math.hypot((rNose.x - lNose.x) * aspect, rNose.y - lNose.y);
  const mouthW = Math.hypot((mRight.x - mLeft.x) * aspect, mRight.y - mLeft.y);
  const browH = Math.max(0.01, eyeMidY - (lBrowMid.y + rBrowMid.y) * 0.5);
  const chinL = Math.max(0.02, chin.y - mouthY);

  // Compare aspect-invariant ratios against canonical human averages (clamped safely)
  const unit = eyeToMouth;
  const proportions: FaceProportions = {
    faceWidthScale: clamp((faceWidth / unit) / 2.08, 0.84, 1.18),
    jawWidthScale: clamp((jawWidth / unit) / 1.54, 0.82, 1.22),
    eyeSpacingScale: clamp((eyeDistPxNorm / unit) / 0.96, 0.84, 1.18),
    faceLengthScale: clamp((eyeToMouth / Math.max(0.08, faceWidth)) / 0.48, 0.88, 1.16),
    noseLengthScale: clamp((noseLen / unit) / 0.60, 0.82, 1.22),
    noseWidthScale: clamp((noseW / unit) / 0.52, 0.80, 1.25),
    mouthWidthScale: clamp((mouthW / unit) / 0.78, 0.82, 1.22),
    browHeightScale: clamp((browH / unit) / 0.25, 0.78, 1.26),
    chinLengthScale: clamp((chinL / unit) / 0.55, 0.82, 1.24),
  };

  const anchors: FaceFeatureAnchors = {
    eyeMidX,
    eyeMidY,
    leftEyeX: leftEye.x,
    leftEyeY: leftEye.y,
    rightEyeX: rightEye.x,
    rightEyeY: rightEye.y,
    eyeDistance,
    rollRad,
    foreheadY: forehead.y,
    noseTipX: noseTip.x,
    noseTipY: noseTip.y,
    mouthX,
    mouthY,
    chinX: chin.x,
    chinY: chin.y,
    leftCheekX: Math.min(lCheek.x, rCheek.x),
    rightCheekX: Math.max(lCheek.x, rCheek.x),
    leftBrow: MP_INDICES.leftBrow.map((i) => pt(i)),
    rightBrow: MP_INDICES.rightBrow.map((i) => pt(i)),
    upperLip: MP_INDICES.upperLipArc.map((i) => pt(i)),
    jawline: MP_INDICES.jawline.map((i) => pt(i)),
    leftEyeContour: MP_INDICES.leftEyeLoop.map((i) => pt(i)),
    rightEyeContour: MP_INDICES.rightEyeLoop.map((i) => pt(i)),
  };

  return { proportions, anchors };
}

/**
 * Computes smooth weighted anatomical vertex offsets (dx, dy, dz) so the procedural
 * high-res head mesh conforms to the detected MediaPipe face proportions without tearing.
 */
export function computeLandmarkWarpOffset(
  phi: number,
  theta: number,
  p: FaceProportions,
): [number, number, number] {
  const absP = Math.abs(phi);
  const frontMask = smoothstep(-0.35, 0.55, Math.cos(phi));
  const faceBand = smoothstep(0.65, 1.05, theta) * (1 - smoothstep(2.45, 2.88, theta));

  let dx = 0;
  let dy = 0;
  let dz = 0;

  // Cheek & bizygomatic width
  const widthDelta = (p.faceWidthScale - 1) * 0.16;
  const cheekZone = gauss2(absP, theta, 0.72, 1.62, 0.48, 0.42);
  dx += Math.sign(phi) * cheekZone * widthDelta;

  // Jawline & gonial width
  const jawDelta = (p.jawWidthScale - 1) * 0.14;
  const jawZone = gauss2(absP, theta, 0.68, 2.18, 0.44, 0.34);
  dx += Math.sign(phi) * jawZone * jawDelta;

  // Vertical face length stretch around mid/lower face
  const lenDelta = (p.faceLengthScale - 1) * 0.14;
  const lowerMask = smoothstep(1.35, 2.2, theta) * faceBand * frontMask;
  dy -= lowerMask * lenDelta;

  // Eye spacing lateral nudge (small, smooth so eyelids track cleanly)
  const eyeDelta = (p.eyeSpacingScale - 1) * 0.06;
  const eyeZone = gauss2(absP, theta, HEAD_ANGLES.eyePhi, HEAD_ANGLES.eyeTheta, 0.22, 0.14) * frontMask;
  dx += Math.sign(phi) * eyeZone * eyeDelta;

  // Nose length & width
  const noseLenDelta = (p.noseLengthScale - 1) * 0.055;
  const noseWidDelta = (p.noseWidthScale - 1) * 0.036;
  const noseTipZone = gauss2(phi, theta, 0, HEAD_ANGLES.noseTipTheta, 0.14, 0.12) * frontMask;
  const noseWingZone = gauss2(absP, theta, 0.11, 1.76, 0.09, 0.08) * frontMask;
  dy -= noseTipZone * noseLenDelta;
  dz += noseTipZone * noseLenDelta * 0.28;
  dx += Math.sign(phi) * noseWingZone * noseWidDelta;

  // Mouth width
  const mouthWidDelta = (p.mouthWidthScale - 1) * 0.065;
  const mouthZone = gauss2(absP, theta, 0.2, HEAD_ANGLES.mouthTheta, 0.16, 0.12) * frontMask;
  dx += Math.sign(phi) * mouthZone * mouthWidDelta;

  // Brow height
  const browDelta = (p.browHeightScale - 1) * 0.05;
  const browZone = gauss2(absP, theta, 0.31, HEAD_ANGLES.browTheta, 0.26, 0.11) * frontMask;
  dy += browZone * browDelta;

  // Chin length & projection
  const chinDelta = (p.chinLengthScale - 1) * 0.075;
  const chinZone = gauss2(phi, theta, 0, HEAD_ANGLES.chinTheta, 0.28, 0.18) * frontMask;
  dy -= chinZone * chinDelta;
  dz += chinZone * chinDelta * 0.22;

  return [dx, dy, dz];
}

/**
 * Maps a normalized 2D MediaPipe portrait landmark (x, y) into head spherical angles (phi, theta)
 * aligned to the canonical eyes/mouth/chin coordinate frame so facial hair anchors directly onto
 * the fitted 3D vertices with zero floating.
 */
export function landmarkToHeadAngles(
  lm: { x: number; y: number },
  anchors: FaceFeatureAnchors,
  imgWidth = 1,
  imgHeight = 1,
): { phi: number; theta: number } {
  const aspect = imgWidth / Math.max(1, imgHeight);
  // Undo subtle roll around eye midpoint
  const rx = (lm.x - anchors.eyeMidX) * aspect;
  const ry = lm.y - anchors.eyeMidY;
  const cosR = Math.cos(-anchors.rollRad);
  const sinR = Math.sin(-anchors.rollRad);
  const ux = rx * cosR - ry * sinR;
  const uy = rx * sinR + ry * cosR;

  const eyeSpan = Math.max(
    0.05,
    Math.hypot((anchors.rightEyeX - anchors.leftEyeX) * aspect, anchors.rightEyeY - anchors.leftEyeY),
  );
  const mouthDist = Math.max(
    0.05,
    Math.hypot((anchors.mouthX - anchors.eyeMidX) * aspect, anchors.mouthY - anchors.eyeMidY),
  );

  // World-space face coordinate ratios on the canonical head mesh
  const headEyeHalfX = HEAD_ANGLES.rx * Math.sin(HEAD_ANGLES.eyeTheta) * Math.sin(HEAD_ANGLES.eyePhi);
  const headEyeY = HEAD_ANGLES.ry * Math.cos(HEAD_ANGLES.eyeTheta);
  const headMouthY = HEAD_ANGLES.ry * Math.cos(HEAD_ANGLES.mouthTheta);

  const worldX = (ux / (eyeSpan * 0.5)) * headEyeHalfX;
  const worldY = headEyeY - (uy / mouthDist) * (headEyeY - headMouthY);

  const cosT = clamp(worldY / HEAD_ANGLES.ry, -0.985, 0.985);
  const theta = Math.acos(cosT);
  const sinT = Math.max(0.12, Math.sin(theta));
  const sinP = clamp(worldX / (HEAD_ANGLES.rx * sinT), -0.98, 0.98);
  const phi = Math.asin(sinP);

  return { phi, theta };
}

/**
 * Evaluates procedural T-zone skin roughness (0..1 linear):
 * lower roughness (shinier) on forehead, nose bridge/tip, lips, and inner brow;
 * higher roughness (matte) on cheeks, jaw, temples, neck, and back of skull.
 */
export function evaluateTZoneRoughness(u: number, v: number): number {
  const phi = (u - 0.5) * Math.PI * 2;
  const absP = Math.abs(phi);
  const theta = (1 - v) * Math.PI;
  const frontMask = smoothstep(0.15, 0.72, Math.cos(phi));

  // Base matte cheek/neck roughness
  let r = 0.74;

  // Forehead center slight natural sheen
  r -= gauss2(phi, theta, 0, 1.08, 0.36, 0.16) * frontMask * 0.24;
  // Nose bridge & tip shinier
  r -= gauss2(phi, theta, 0, 1.56, 0.10, 0.18) * frontMask * 0.32;
  r -= gauss2(phi, theta, 0, 1.72, 0.11, 0.08) * frontMask * 0.34;
  // Upper cheekbones subtle glow
  r -= gauss2(absP, theta, 0.44, 1.60, 0.18, 0.10) * frontMask * 0.18;
  // Lips moist specular sheen
  r -= gauss2(phi, theta, 0, 2.025, 0.20, 0.068) * frontMask * 0.42;
  // Chin center gentle highlight
  r -= gauss2(phi, theta, 0, 2.30, 0.15, 0.09) * frontMask * 0.20;

  return clamp(r, 0.26, 0.88);
}

/**
 * Converts a scalar height buffer (0..1) into a tangent-space RGBA normal map buffer (linear).
 */
export function heightFieldToNormalRgba(
  height: Float32Array,
  width: number,
  heightPx: number,
  strength = 1.6,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * heightPx * 4);
  for (let y = 0; y < heightPx; y++) {
    const yUp = Math.max(0, y - 1);
    const yDn = Math.min(heightPx - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const xL = (x - 1 + width) % width;
      const xR = (x + 1) % width;

      const dX = (height[y * width + xR] - height[y * width + xL]) * strength;
      const dY = (height[yDn * width + x] - height[yUp * width + x]) * strength;

      const nx = -dX;
      const ny = dY; // OpenGL tangent-space +Y up
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      const i = (y * width + x) * 4;
      out[i] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      out[i + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      out[i + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      out[i + 3] = 255;
    }
  }
  return out;
}

/**
 * Builds crisp 2D wireframe overlay points & edges from real MediaPipe 468/478 landmarks.
 */
export function buildOverlayFromMediaPipe(landmarks: NormalizedLandmark3D[]): {
  points: LandmarkPoint[];
  edges: LandmarkEdge[];
} {
  const points: LandmarkPoint[] = [];
  const edges: LandmarkEdge[] = [];
  const indexMap = new Map<number, number>();

  const addLm = (mpIdx: number, group: LandmarkPoint['group']): number => {
    const existing = indexMap.get(mpIdx);
    if (existing !== undefined) return existing;
    const lm = landmarks[mpIdx];
    if (!lm) return 0;
    const next = points.length;
    points.push({
      x: clamp(lm.x, 0.01, 0.99),
      y: clamp(lm.y, 0.01, 0.99),
      group,
    });
    indexMap.set(mpIdx, next);
    return next;
  };

  const connect = (indices: readonly number[], group: LandmarkEdge['group'], closed = false) => {
    const localIds = indices.map((i) => addLm(i, group));
    for (let i = 0; i < localIds.length - 1; i++) {
      edges.push({ a: localIds[i], b: localIds[i + 1], group });
    }
    if (closed && localIds.length > 2) {
      edges.push({ a: localIds[localIds.length - 1], b: localIds[0], group });
    }
    return localIds;
  };

  const jaw = connect(MP_INDICES.jawline, 'contour', false);
  const lb = connect(MP_INDICES.leftBrow, 'brow', false);
  const rb = connect(MP_INDICES.rightBrow, 'brow', false);
  const le = connect(MP_INDICES.leftEyeLoop, 'eye', true);
  const re = connect(MP_INDICES.rightEyeLoop, 'eye', true);
  const noseBridge = connect([168, 6, 197, 195, 5, 4, 1], 'nose', false);
  const noseBase = connect([129, 98, 2, 327, 358], 'nose', false);
  const lipsOuter = connect(
    [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146],
    'mouth',
    true,
  );
  connect([78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308], 'mouth', false);

  // Add irises if available
  if (landmarks.length >= 474) {
    addLm(MP_INDICES.leftIris, 'eye');
    addLm(MP_INDICES.rightIris, 'eye');
  }

  // Add forehead dome arc + structural triangulation mesh edges
  const fh = connect([234, 127, 162, 21, 54, 103, 67, 109, 10, 338, 297, 332, 284, 251, 389, 356, 454], 'mesh', false);
  const crossPairs: Array<[number, number]> = [
    [fh[3], lb[0]],
    [fh[5], lb[2]],
    [fh[8], noseBridge[0]],
    [fh[11], rb[2]],
    [fh[13], rb[4]],
    [lb[0], le[0]],
    [lb[2], le[2]],
    [lb[4], le[4]],
    [rb[0], re[0]],
    [rb[2], re[2]],
    [rb[4], re[4]],
    [le[4], noseBridge[1]],
    [re[0], noseBridge[1]],
    [le[6], noseBase[0]],
    [re[6], noseBase[4]],
    [noseBridge[6], noseBase[0]],
    [noseBridge[6], noseBase[4]],
    [jaw[2], le[0]],
    [jaw[4], noseBase[0]],
    [jaw[6], lipsOuter[0]],
    [jaw[10], lipsOuter[15]],
    [jaw[14], lipsOuter[10]],
    [jaw[16], noseBase[4]],
    [jaw[18], re[4]],
    [noseBase[0], lipsOuter[0]],
    [noseBase[2], lipsOuter[5]],
    [noseBase[4], lipsOuter[10]],
  ];

  for (const [a, b] of crossPairs) {
    if (a !== undefined && b !== undefined) edges.push({ a, b, group: 'mesh' });
  }

  return { points, edges };
}
