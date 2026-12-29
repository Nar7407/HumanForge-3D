import * as THREE from 'three';
import {
  DEFAULT_FACE_PROPORTIONS,
  HEAD_ANGLES,
  computeLandmarkWarpOffset,
  type FaceProportions,
} from '../utils/faceFitMath';

export const HEAD_CENTER = new THREE.Vector3(0, 1.42, 0);

function gauss(x: number, mu: number, sigma: number): number {
  const d = (x - mu) / sigma;
  return Math.exp(-0.5 * d * d);
}

function gauss2(x: number, y: number, mx: number, my: number, sx: number, sy: number): number {
  return gauss(x, mx, sx) * gauss(y, my, sy);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Evaluates a point on the high-resolution anatomically sculpted human head mesh
 * in local head coordinates (centered at origin, +Y up, +Z front face),
 * optionally warped to detected MediaPipe 468-landmark face proportions.
 */
export function evalHeadLocalPoint(
  phi: number,
  theta: number,
  out: THREE.Vector3,
  proportions: FaceProportions = DEFAULT_FACE_PROPORTIONS,
): THREE.Vector3 {
  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);
  const sinP = Math.sin(phi);
  const cosP = Math.cos(phi);

  let rx = HEAD_ANGLES.rx;
  let ry = HEAD_ANGLES.ry;
  let rz = HEAD_ANGLES.rz;

  // Parietal fullness above ears, natural rounded cranial dome
  const upperBand = gauss(theta, 0.96, 0.48);
  rx += upperBand * 0.072;
  rz += gauss(theta, 0.72, 0.42) * 0.028;

  // Occiput (rear cranium) natural projection
  const backWeight = smoothstep(-0.18, 0.9, -cosP);
  rz += backWeight * gauss(theta, 1.24, 0.56) * 0.145;
  const frontMask = smoothstep(-0.18, 0.58, cosP);

  // Subtle forehead slope above brow ridge
  const foreheadFlat = gauss2(phi, theta, 0, 1.02, 0.48, 0.18) * frontMask;
  rz -= foreheadFlat * 0.018;

  // Refined lower facial taper into mandibular arch (less pointy chin)
  const jawTaper = smoothstep(1.56, 2.75, theta);
  rx *= 1 - jawTaper * 0.29;
  rz *= 1 - jawTaper * 0.11;

  // Gonial jaw angle
  const gonial = gauss2(Math.abs(phi), theta, 0.94, 2.16, 0.30, 0.24);
  rx += gonial * 0.058;

  // Chin vertical proportion
  const lowerFront = gauss(phi, 0, 0.52) * smoothstep(2.04, 2.86, theta);
  ry += lowerFront * 0.058;

  let x = sinT * sinP * rx;
  let y = cosT * ry;
  let z = sinT * cosP * rz;

  const absP = Math.abs(phi);

  // --- Refined Anatomical Facial Sculpting ---
  // Subtle temporal fossa hollowing
  const temple = gauss2(absP, theta, 0.74, 1.18, 0.20, 0.22);
  x *= 1 - temple * 0.042;
  z -= temple * 0.02;

  // Supraorbital brow ridge
  const brow = gauss2(absP, theta, 0.31, HEAD_ANGLES.browTheta - 0.02, 0.31, 0.095) * frontMask;
  z += brow * 0.058;

  // Glabella bridge plane
  const glabella = gauss2(phi, theta, 0, 1.33, 0.13, 0.075) * frontMask;
  z -= glabella * 0.016;

  // Sculpted orbital eye sockets to cradle recessed glossy eyeballs
  const socket = gauss2(absP, theta, HEAD_ANGLES.eyePhi, HEAD_ANGLES.eyeTheta, 0.155, 0.105) * frontMask;
  z -= socket * 0.088;

  // Sculpted upper & lower eyelid rims wrapping naturally over eyeballs
  const upperLid = gauss2(absP, theta, HEAD_ANGLES.eyePhi, HEAD_ANGLES.eyeTheta - 0.056, 0.135, 0.026) * frontMask;
  const lowerLid = gauss2(absP, theta, HEAD_ANGLES.eyePhi, HEAD_ANGLES.eyeTheta + 0.050, 0.128, 0.024) * frontMask;
  const lidCrease = gauss2(absP, theta, HEAD_ANGLES.eyePhi, HEAD_ANGLES.eyeTheta - 0.086, 0.13, 0.016) * frontMask;
  z += upperLid * 0.044 + lowerLid * 0.028 - lidCrease * 0.014;

  // Zygomatic cheekbones & subtle buccal hollow
  const cheekBone = gauss2(absP, theta, 0.56, 1.62, 0.26, 0.16) * frontMask;
  x += Math.sign(phi) * cheekBone * 0.036;
  z += cheekBone * 0.048;

  const cheekHollow = gauss2(absP, theta, 0.56, 1.94, 0.21, 0.18) * frontMask;
  x -= Math.sign(phi) * cheekHollow * 0.022;

  // Soft nasolabial fold plane (gentle transition so no sharp diagonal cliff)
  const nlDist = Math.abs(absP - (0.15 + Math.max(0, theta - 1.76) * 0.42));
  const nlMask = smoothstep(1.74, 1.84, theta) * (1 - smoothstep(2.04, 2.18, theta)) * frontMask;
  z -= gauss(nlDist, 0, 0.046) * nlMask * 0.01;

  // Smooth anatomical nose bridge, dorsum, tip, alar wings & soft nostrils
  const noseBridge = gauss2(phi, theta, 0, 1.54, 0.105, 0.165) * frontMask;
  const noseTip = gauss2(phi, theta, 0, HEAD_ANGLES.noseTipTheta, 0.086, 0.072) * frontMask;
  const noseWings = gauss2(absP, theta, 0.112, 1.76, 0.064, 0.052) * frontMask;
  const columella = gauss2(phi, theta, 0, 1.805, 0.032, 0.034) * frontMask;
  z += noseBridge * 0.112 + noseTip * 0.125 + noseWings * 0.058 + columella * 0.028;
  y -= noseTip * 0.022;

  // Soft nostril recesses
  const nostril = gauss2(absP, theta, 0.068, 1.815, 0.036, 0.022) * frontMask;
  z -= nostril * 0.028;
  y += nostril * 0.008;

  // Philtrum dimple
  const philtrum = gauss2(phi, theta, 0, 1.895, 0.036, 0.042) * frontMask;
  z -= philtrum * 0.024;

  // Upper & lower sculpted lips with Cupid's bow & parting crease
  const bowCurve = gauss(absP, 0.068, 0.05) - gauss(phi, 0, 0.028) * 0.36;
  const upperLip =
    gauss(theta, HEAD_ANGLES.mouthTheta - 0.048 - bowCurve * 0.008, 0.032) *
    gauss(absP, 0, 0.215) *
    frontMask;
  const mouthCrease = gauss(theta, HEAD_ANGLES.mouthTheta, 0.014) * gauss(absP, 0, 0.205) * frontMask;
  const lowerLip =
    gauss(theta, HEAD_ANGLES.mouthTheta + 0.06, 0.038) * gauss(absP, 0, 0.185) * frontMask;
  const mouthCornerDip = gauss2(absP, theta, 0.215, HEAD_ANGLES.mouthTheta, 0.04, 0.028) * frontMask;
  z += upperLip * 0.06 + lowerLip * 0.068 - mouthCrease * 0.05 - mouthCornerDip * 0.018;

  // Mentolabial fold
  const chinFold = gauss2(phi, theta, 0, 2.18, 0.15, 0.044) * frontMask;
  z -= chinFold * 0.032;

  // Mentum (chin prominence)
  const chin = gauss2(phi, theta, 0, HEAD_ANGLES.chinTheta, 0.165, 0.115) * frontMask;
  z += chin * 0.078;
  y -= chin * 0.026;

  // Under-chin tuck into neck
  const underChin = smoothstep(2.46, 3.04, theta);
  z -= underChin * frontMask * 0.24;
  x *= 1 - underChin * 0.16;

  // Apply MediaPipe 468-landmark proportion warp smoothly
  const [wx, wy, wz] = computeLandmarkWarpOffset(phi, theta, proportions);
  out.set(x + wx, y + wy, z + wz);
  return out;
}

const _p0 = new THREE.Vector3();
const _pPhi = new THREE.Vector3();
const _pTheta = new THREE.Vector3();
const _tPhi = new THREE.Vector3();
const _tTheta = new THREE.Vector3();

/**
 * Computes exact surface point and outward unit normal on the fitted head in HEAD local coords.
 */
export function sampleHeadSurface(
  phi: number,
  theta: number,
  outPos: THREE.Vector3,
  outNormal: THREE.Vector3,
  proportions: FaceProportions = DEFAULT_FACE_PROPORTIONS,
): void {
  const eps = 0.006;
  evalHeadLocalPoint(phi, theta, _p0, proportions);
  evalHeadLocalPoint(phi + eps, theta, _pPhi, proportions);
  evalHeadLocalPoint(phi, Math.min(Math.PI - 0.002, theta + eps), _pTheta, proportions);

  _tPhi.subVectors(_pPhi, _p0);
  _tTheta.subVectors(_pTheta, _p0);
  outNormal.crossVectors(_tTheta, _tPhi).normalize();
  if (outNormal.dot(_p0) < 0) {
    outNormal.negate();
  }
  outPos.copy(_p0);
}

/**
 * Returns the exact 3D local positions for the recessed left & right eyeballs
 * tucked neatly behind the sculpted eyelid aperture of the fitted head mesh.
 */
export function getFittedEyePositions(
  proportions: FaceProportions = DEFAULT_FACE_PROPORTIONS,
): { left: THREE.Vector3; right: THREE.Vector3; radius: number } {
  const rightPos = new THREE.Vector3();
  const leftPos = new THREE.Vector3();
  const norm = new THREE.Vector3();

  // Note: viewer-left is negative phi (-eyePhi), viewer-right is positive phi (+eyePhi)
  sampleHeadSurface(-HEAD_ANGLES.eyePhi, HEAD_ANGLES.eyeTheta, leftPos, norm, proportions);
  sampleHeadSurface(HEAD_ANGLES.eyePhi, HEAD_ANGLES.eyeTheta, rightPos, norm, proportions);

  const eyeRadius = 0.114;
  // Recess center smoothly behind the sculpted eyelid rim so cornea wraps right inside opening
  leftPos.z -= eyeRadius * 0.68;
  rightPos.z -= eyeRadius * 0.68;
  leftPos.y += 0.004;
  rightPos.y += 0.004;

  return { left: leftPos, right: rightPos, radius: eyeRadius };
}

/**
 * Builds the high-resolution head BufferGeometry (default 96x72) with frontal-aligned UVs,
 * MediaPipe face warping, and 4 OpenXR morph targets: [0] smile, [1] blink, [2] jawOpen, [3] browRaise
 */
export function buildSculptedHeadGeometry(
  radialSegs = 96,
  heightSegs = 72,
  proportions: FaceProportions = DEFAULT_FACE_PROPORTIONS,
): THREE.BufferGeometry {
  const verts: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const smileDeltas: number[] = [];
  const blinkDeltas: number[] = [];
  const jawOpenDeltas: number[] = [];
  const browRaiseDeltas: number[] = [];

  const pt = new THREE.Vector3();
  const minTheta = 0.03;
  const maxTheta = 2.92;

  for (let iy = 0; iy <= heightSegs; iy++) {
    const vNorm = iy / heightSegs;
    const theta = minTheta + vNorm * (maxTheta - minTheta);

    for (let ix = 0; ix <= radialSegs; ix++) {
      const uNorm = ix / radialSegs;
      const phi = (uNorm - 0.5) * Math.PI * 2;
      evalHeadLocalPoint(phi, theta, pt, proportions);

      verts.push(pt.x, pt.y, pt.z);
      uvs.push(uNorm, 1 - theta / Math.PI);

      const absP = Math.abs(phi);
      const frontMask = smoothstep(-0.1, 0.55, Math.cos(phi));

      // Morph 0: Smile
      const mouthCorner = gauss2(absP, theta, 0.21, HEAD_ANGLES.mouthTheta, 0.14, 0.1) * frontMask;
      const cheekLift = gauss2(absP, theta, 0.36, 1.72, 0.19, 0.15) * frontMask;
      smileDeltas.push(
        pt.x + Math.sign(phi) * mouthCorner * 0.045,
        pt.y + mouthCorner * 0.068 + cheekLift * 0.028,
        pt.z + cheekLift * 0.024 - mouthCorner * 0.014,
      );

      // Morph 1: Blink
      const upperEye =
        gauss2(absP, theta, HEAD_ANGLES.eyePhi, HEAD_ANGLES.eyeTheta - 0.045, 0.125, 0.055) * frontMask;
      const lowerEye =
        gauss2(absP, theta, HEAD_ANGLES.eyePhi, HEAD_ANGLES.eyeTheta + 0.045, 0.12, 0.04) * frontMask;
      blinkDeltas.push(
        pt.x,
        pt.y - upperEye * 0.068 + lowerEye * 0.024,
        pt.z + upperEye * 0.032 + lowerEye * 0.008,
      );

      // Morph 2: Jaw Open
      const jawWeight =
        smoothstep(2.01, 2.15, theta) *
        (1 - smoothstep(2.68, 2.9, theta)) *
        gauss(absP, 0, 0.65) *
        frontMask;
      jawOpenDeltas.push(
        pt.x * (1 - jawWeight * 0.03),
        pt.y - jawWeight * 0.185,
        pt.z - jawWeight * 0.058,
      );

      // Morph 3: Brow Raise
      const browW = gauss2(absP, theta, 0.29, 1.24, 0.29, 0.12) * frontMask;
      browRaiseDeltas.push(pt.x, pt.y + browW * 0.078, pt.z + browW * 0.014);
    }
  }

  const row = radialSegs + 1;
  for (let iy = 0; iy < heightSegs; iy++) {
    for (let ix = 0; ix < radialSegs; ix++) {
      const a = iy * row + ix;
      const b = a + 1;
      const c = (iy + 1) * row + ix;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  geo.morphAttributes.position = [
    new THREE.Float32BufferAttribute(smileDeltas, 3),
    new THREE.Float32BufferAttribute(blinkDeltas, 3),
    new THREE.Float32BufferAttribute(jawOpenDeltas, 3),
    new THREE.Float32BufferAttribute(browRaiseDeltas, 3),
  ];
  geo.userData.morphNames = ['smile', 'blink', 'jawOpen', 'browRaise'];
  return geo;
}

/**
 * Builds a tight-fitting scalp base cap geometry (+0.004 outward offset) hugging the
 * cranium hairline contour so layered alpha-feathered hair cards never expose bald patches.
 */
export function buildScalpCapGeometry(
  proportions: FaceProportions = DEFAULT_FACE_PROPORTIONS,
  radialSegs = 48,
  heightSegs = 18,
): THREE.BufferGeometry {
  const verts: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pos = new THREE.Vector3();
  const norm = new THREE.Vector3();

  for (let iy = 0; iy <= heightSegs; iy++) {
    const v = iy / heightSegs; // 0 = crown, 1 = hairline border
    for (let ix = 0; ix <= radialSegs; ix++) {
      const u = ix / radialSegs;
      const phi = (u - 0.5) * Math.PI * 2;
      const absP = Math.abs(phi);

      const hairlineTheta =
        absP < 0.72
          ? HEAD_ANGLES.hairlineCenterTheta - (0.72 - absP) * 0.08
          : absP < 1.38
            ? HEAD_ANGLES.hairlineCenterTheta + (absP - 0.72) * 0.92
            : 1.51 + (absP - 1.38) * 0.34;

      const theta = 0.03 + v * (hairlineTheta - 0.03);
      sampleHeadSurface(phi, theta, pos, norm, proportions);
      const lift = 0.005 + (1 - v) * 0.009;
      pos.addScaledVector(norm, lift);

      verts.push(pos.x, pos.y, pos.z);
      uvs.push(u, 1 - v);
    }
  }

  const row = radialSegs + 1;
  for (let iy = 0; iy < heightSegs; iy++) {
    for (let ix = 0; ix < radialSegs; ix++) {
      const a = iy * row + ix;
      const b = a + 1;
      const c = (iy + 1) * row + ix;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an anatomically contoured ear using a sculpted Bezier profile extruded with smooth bevels.
 */
export function buildEarGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.175);
  shape.bezierCurveTo(-0.075, -0.188, -0.118, -0.112, -0.098, -0.02);
  shape.bezierCurveTo(-0.128, 0.092, -0.108, 0.215, -0.015, 0.225);
  shape.bezierCurveTo(0.068, 0.23, 0.102, 0.138, 0.09, 0.02);
  shape.bezierCurveTo(0.084, -0.078, 0.062, -0.158, 0, -0.175);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.056,
    bevelEnabled: true,
    bevelThickness: 0.024,
    bevelSize: 0.02,
    bevelSegments: 3,
    curveSegments: 18,
  });
  geo.center();

  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const dish = Math.exp(-((x * x) / 0.004 + (y * y) / 0.012)) * 0.026;
    pos.setZ(i, z - (z > 0 ? dish : 0) - Math.max(0, y) * 0.042);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the sculpted neck + upper sternocleidomastoid bust mesh tucked cleanly into the collar.
 */
export function buildNeckBustGeometry(): THREE.BufferGeometry {
  const segR = 44;
  const segH = 20;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= segH; iy++) {
    const t = iy / segH;
    const y = 0.88 - t * 0.56;

    for (let ix = 0; ix <= segR; ix++) {
      const u = ix / segR;
      const angle = (u - 0.5) * Math.PI * 2;
      const sinA = Math.sin(angle);
      const cosA = Math.cos(angle);

      const collarFlare = Math.pow(smoothstep(0.55, 1.0, t), 1.4);
      const rx = 0.33 + collarFlare * 0.14;
      const rz = 0.345 + collarFlare * 0.08;

      const scm = gauss(Math.abs(angle), 0.58, 0.21) * (1 - collarFlare) * 0.028;
      const throat = gauss(angle, 0, 0.36) * (1 - collarFlare) * 0.022;

      positions.push(sinA * rx, y, cosA * rz + scm + throat - 0.07);
      uvs.push(u, 1 - t);
    }
  }

  const row = segR + 1;
  for (let iy = 0; iy < segH; iy++) {
    for (let ix = 0; ix < segR; ix++) {
      const a = iy * row + ix;
      const b = a + 1;
      const c = (iy + 1) * row + ix;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the dark charcoal crewneck collar/shoulders bust resting flush on the studio plinth.
 */
export function buildCrewneckShouldersGeometry(): THREE.BufferGeometry {
  const segR = 52;
  const segH = 18;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= segH; iy++) {
    const t = iy / segH;
    for (let ix = 0; ix <= segR; ix++) {
      const u = ix / segR;
      const angle = (u - 0.5) * Math.PI * 2;
      const sinA = Math.sin(angle);
      const cosA = Math.cos(angle);

      const dropFront = Math.max(0, cosA) * 0.13 * (1 - t);
      const y = 0.48 - dropFront - t * 0.42;
      const shoulderWide = smoothstep(0.0, 0.72, t);
      const rx = 0.45 + shoulderWide * 0.68 + Math.sin(t * Math.PI) * 0.06;
      const rz = 0.38 + shoulderWide * 0.25;
      const collarLip = t < 0.15 ? 0.034 * Math.sin((t / 0.15) * Math.PI) : 0;

      positions.push(sinA * (rx + collarLip), y, cosA * (rz + collarLip) - 0.05);
      uvs.push(u * 2, t);
    }
  }

  const row = segR + 1;
  for (let iy = 0; iy < segH; iy++) {
    for (let ix = 0; ix < segR; ix++) {
      const a = iy * row + ix;
      const b = a + 1;
      const c = (iy + 1) * row + ix;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a high-detail radial fiber iris & sclera CanvasTexture for alive glossy eyeballs,
 * optionally tinted by the iris color sampled from the uploaded portrait.
 */
export function createIrisTexture(irisHex = '#5f4328'): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size / 2;
    const cy = size / 2;

    // Warm crisp realistic sclera with subtle inner shading toward eyelid edges
    const scleraGrad = ctx.createRadialGradient(cx, cy, size * 0.05, cx, cy, size * 0.48);
    scleraGrad.addColorStop(0, '#f7f4f0');
    scleraGrad.addColorStop(0.26, '#f2ede6');
    scleraGrad.addColorStop(0.65, '#e7dfd5');
    scleraGrad.addColorStop(0.9, '#d1beb2');
    scleraGrad.addColorStop(1, '#b69083');
    ctx.fillStyle = scleraGrad;
    ctx.fillRect(0, 0, size, size);

    // Subtle tiny scleral capillary hints near outer corners
    ctx.strokeStyle = 'rgba(182, 92, 86, 0.2)';
    ctx.lineWidth = 1.0;
    for (let i = 0; i < 12; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const a = (side === 1 ? 0 : Math.PI) + ((i / 12) - 0.5) * 0.55;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * size * 0.32, cy + Math.sin(a) * size * 0.32);
      ctx.quadraticCurveTo(
        cx + Math.cos(a + 0.06) * size * 0.22,
        cy + Math.sin(a - 0.06) * size * 0.22,
        cx + Math.cos(a) * size * 0.14,
        cy + Math.sin(a) * size * 0.14,
      );
      ctx.stroke();
    }

    // Parse sampled iris base color for multi-ring realism (lifted so eyes stay alive & readable)
    const rawIris = new THREE.Color(irisHex);
    const hsl = { h: 0, s: 0, l: 0 };
    rawIris.getHSL(hsl);
    const base = new THREE.Color().setHSL(hsl.h, Math.min(0.68, Math.max(0.28, hsl.s)), Math.max(0.34, Math.min(0.54, hsl.l)));
    const darkRim = base.clone().multiplyScalar(0.38).getStyle();
    const midIris = base.clone().getStyle();
    const innerRing = base.clone().offsetHSL(0.03, 0.1, 0.22).getStyle();

    // Anatomically accurate iris radius on 2π equirectangular sphere so crisp white sclera shows!
    const irisR = size * 0.068;
    // Soft feathered limbal ring
    const limbalGrad = ctx.createRadialGradient(cx, cy, irisR * 0.78, cx, cy, irisR * 1.1);
    limbalGrad.addColorStop(0, midIris);
    limbalGrad.addColorStop(0.65, darkRim);
    limbalGrad.addColorStop(1, 'rgba(34, 28, 22, 0)');
    ctx.fillStyle = limbalGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, irisR * 1.1, 0, Math.PI * 2);
    ctx.fill();

    // Main iris stroma
    const irisGrad = ctx.createRadialGradient(cx, cy, irisR * 0.24, cx, cy, irisR);
    irisGrad.addColorStop(0, innerRing);
    irisGrad.addColorStop(0.42, midIris);
    irisGrad.addColorStop(0.84, darkRim);
    irisGrad.addColorStop(1, '#1a1410');
    ctx.beginPath();
    ctx.arc(cx, cy, irisR, 0, Math.PI * 2);
    ctx.fillStyle = irisGrad;
    ctx.fill();

    // Dense radial iris fibers
    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < 96; i++) {
      const angle = (i / 96) * Math.PI * 2;
      ctx.rotate((Math.PI * 2) / 96);
      const alpha = i % 3 === 0 ? 0.36 : 0.2;
      ctx.strokeStyle =
        i % 2 === 0
          ? `rgba(218, 186, 138, ${alpha})`
          : `rgba(18, 12, 8, ${alpha + 0.1})`;
      ctx.lineWidth = i % 4 === 0 ? 1.5 : 0.9;
      ctx.beginPath();
      ctx.moveTo(irisR * 0.32, 0);
      ctx.lineTo(irisR * (0.86 + (Math.sin(angle * 7) * 0.05)), Math.sin(angle * 5) * 1.8);
      ctx.stroke();
    }
    ctx.restore();

    // Crisp pupil
    ctx.beginPath();
    ctx.arc(cx, cy, irisR * 0.41, 0, Math.PI * 2);
    ctx.fillStyle = '#050507';
    ctx.fill();

    // Subtle primary studio softbox catchlight
    ctx.save();
    ctx.translate(cx - irisR * 0.27, cy - irisR * 0.28);
    ctx.rotate(-0.35);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.fillRect(-irisR * 0.11, -irisR * 0.075, irisR * 0.22, irisR * 0.15);
    ctx.restore();

    // Tiny secondary rim catchlight
    ctx.beginPath();
    ctx.arc(cx + irisR * 0.28, cy + irisR * 0.24, irisR * 0.06, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(200, 232, 255, 0.48)';
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
