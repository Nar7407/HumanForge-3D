import * as THREE from 'three';
import type { PhotoSlots } from '../types/studio';
import {
  HEAD_ANGLES,
  createDefaultAnchors,
  evaluateTZoneRoughness,
  heightFieldToNormalRgba,
  type FaceFeatureAnchors,
} from '../utils/faceFitMath';
import { loadImageElement } from '../utils/sampleColor';
import { averageRegionColor } from '../utils/studioLogic';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Generates a tileable skin micro-pore normal map (linear color space) for fallback/neck skin.
 */
export function createSkinNormalTexture(maxAnisotropy = 4): THREE.DataTexture {
  const size = 256;
  const h = new Float32Array(size * size);
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < size * size; i++) {
    h[i] = 0.5 + (rand() - 0.5) * 0.14;
  }
  // Tiny subtle pores
  for (let p = 0; p < 1600; p++) {
    const px = Math.floor(rand() * size);
    const py = Math.floor(rand() * size);
    h[py * size + px] -= 0.22 * rand();
  }
  // Slight horizontal skin grain waves
  for (let y = 0; y < size; y++) {
    const w = Math.sin(y * 0.45) * 0.03;
    for (let x = 0; x < size; x++) {
      h[y * size + x] += w;
    }
  }
  const rgba = heightFieldToNormalRgba(h, size, size, 1.4);
  const tex = new THREE.DataTexture(rgba, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a subtle knit fabric bump map for the crewneck bust base.
 */
export function createFabricBumpTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#7c7c7c';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 2) {
      for (let x = 0; x < size; x += 2) {
        const v = (x + y) % 4 === 0 ? 152 : 102;
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(x, y, 2, 1.5);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 4);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a radial soft contact shadow disc texture for studio plinth grounding.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.48);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
    grad.addColorStop(0.45, 'rgba(0, 0, 0, 0.36)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates the Stage 3 Chroma-Key UV Skin Mask texture used by Mesh2Hair.
 */
export function createChromaKeyMaskTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const w = 1024;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#08d157';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(0, 80, 32, 0.28)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i <= 32; i++) {
      const p = (i / 32) * w;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(w, p);
      ctx.stroke();
    }

    ctx.fillStyle = '#121826';
    ctx.fillRect(0, 0, w, h * 0.32);
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.33, w * 0.14, h * 0.06, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#08d157';
    ctx.fill();

    ctx.fillStyle = '#121826';
    ctx.beginPath();
    ctx.ellipse(w * 0.29, h * 0.43, w * 0.032, h * 0.09, 0, 0, Math.PI * 2);
    ctx.ellipse(w * 0.71, h * 0.43, w * 0.032, h * 0.09, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillRect(0, h * 0.32, w * 0.21, h * 0.26);
    ctx.fillRect(w * 0.79, h * 0.32, w * 0.21, h * 0.26);

    ctx.fillStyle = '#1c2538';
    ctx.beginPath();
    ctx.ellipse(w * 0.448, h * 0.405, w * 0.035, h * 0.014, -0.1, 0, Math.PI * 2);
    ctx.ellipse(w * 0.552, h * 0.405, w * 0.035, h * 0.014, 0.1, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(18, 28, 42, 0.65)';
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.612, w * 0.055, h * 0.018, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(18, 28, 42, 0.35)';
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.71, w * 0.14, h * 0.075, 0, 0, Math.PI);
    ctx.fill();

    ctx.fillStyle = '#0a0e14';
    ctx.beginPath();
    ctx.ellipse(w * 0.447, h * 0.46, w * 0.022, h * 0.015, 0, 0, Math.PI * 2);
    ctx.ellipse(w * 0.553, h * 0.46, w * 0.022, h * 0.015, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(w * 0.21, h * 0.32);
    ctx.lineTo(w * 0.36, h * 0.32);
    ctx.quadraticCurveTo(w * 0.5, h * 0.265, w * 0.64, h * 0.32);
    ctx.lineTo(w * 0.79, h * 0.32);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a realistic neutral synthetic skin texture when no photo is uploaded yet.
 */
export function createBaseSkinTexture(skinHex = '#d5a88d', maxAnisotropy = 4): THREE.CanvasTexture {
  const w = 1024;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = skinHex;
    ctx.fillRect(0, 0, w, h);

    const cheekGrad = ctx.createRadialGradient(w * 0.42, h * 0.52, 10, w * 0.42, h * 0.52, 140);
    cheekGrad.addColorStop(0, 'rgba(185, 86, 72, 0.16)');
    cheekGrad.addColorStop(1, 'rgba(185, 86, 72, 0)');
    ctx.fillStyle = cheekGrad;
    ctx.fillRect(0, 0, w, h);

    const cheekGradR = ctx.createRadialGradient(w * 0.58, h * 0.52, 10, w * 0.58, h * 0.52, 140);
    cheekGradR.addColorStop(0, 'rgba(185, 86, 72, 0.16)');
    cheekGradR.addColorStop(1, 'rgba(185, 86, 72, 0)');
    ctx.fillStyle = cheekGradR;
    ctx.fillRect(0, 0, w, h);

    const jawGrad = ctx.createLinearGradient(0, h * 0.72, 0, h);
    jawGrad.addColorStop(0, 'rgba(30, 20, 15, 0)');
    jawGrad.addColorStop(1, 'rgba(30, 20, 15, 0.24)');
    ctx.fillStyle = jawGrad;
    ctx.fillRect(0, h * 0.72, w, h * 0.28);

    ctx.fillStyle = 'rgba(155, 78, 72, 0.48)';
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.645, w * 0.048, h * 0.017, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export interface ProjectedPbrMaps {
  albedo: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
  skinHex: string;
  hairHex: string;
  irisHex: string;
}

function sampleBilinear(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  sx: number,
  sy: number,
): [number, number, number] {
  const cx = clamp(sx, 0, w - 1.001);
  const cy = clamp(sy, 0, h - 1.001);
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const fx = cx - x0;
  const fy = cy - y0;
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);

  const i00 = (y0 * w + x0) * 4;
  const i10 = (y0 * w + x1) * 4;
  const i01 = (y1 * w + x0) * 4;
  const i11 = (y1 * w + x1) * 4;

  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;

  return [
    data[i00] * w00 + data[i10] * w10 + data[i01] * w01 + data[i11] * w11,
    data[i00 + 1] * w00 + data[i10 + 1] * w10 + data[i01 + 1] * w01 + data[i11 + 1] * w11,
    data[i00 + 2] * w00 + data[i10 + 2] * w10 + data[i01 + 2] * w01 + data[i11 + 2] * w11,
  ];
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 200;
  const g = parseInt(clean.slice(2, 4), 16) || 155;
  const b = parseInt(clean.slice(4, 6), 16) || 130;
  return [r, g, b];
}

/**
 * Generates a full PBR texture set from the uploaded portrait(s) using accurate
 * planar-to-cylindrical UV mapping aligned to detected MediaPipe 468 landmarks:
 *   1. Albedo (sRGB) with smooth cheek/neck blending + razor-clean almond eye apertures
 *   2. Tangent-space Normal Map (linear) from high-pass luminance pore/wrinkle extraction
 *   3. T-zone Roughness Map (linear) with shinier nose/forehead/lips & matte cheeks/jaw
 */
export async function buildProjectedHeadPbrMaps(
  photos: PhotoSlots,
  projectionStrength: number,
  anchors: FaceFeatureAnchors = createDefaultAnchors(),
  maxAnisotropy = 4,
): Promise<ProjectedPbrMaps> {
  const w = 1024;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  let skinHex = '#c79579';
  let hairHex = '#2a2019';
  let irisHex = '#5d4228';

  if (!ctx) {
    const fallbackTex = createBaseSkinTexture(skinHex, maxAnisotropy);
    return {
      albedo: fallbackTex,
      normalMap: createSkinNormalTexture(maxAnisotropy),
      roughnessMap: new THREE.DataTexture(new Uint8ClampedArray([180, 180, 180, 255]), 1, 1),
      skinHex,
      hairHex,
      irisHex,
    };
  }

  let frontImg: HTMLImageElement | null = null;
  let leftImg: HTMLImageElement | null = null;
  let rightImg: HTMLImageElement | null = null;

  try {
    if (photos.front) frontImg = await loadImageElement(photos.front);
  } catch {
    frontImg = null;
  }
  try {
    if (photos.left) leftImg = await loadImageElement(photos.left);
  } catch {
    leftImg = null;
  }
  try {
    if (photos.right) rightImg = await loadImageElement(photos.right);
  } catch {
    rightImg = null;
  }

  // Prepare offscreen front pixel buffer for accurate planar-to-cylindrical projection
  let frontPx: Uint8ClampedArray | null = null;
  let fW = 0;
  let fH = 0;
  if (frontImg) {
    const maxDim = 768;
    const natW = frontImg.naturalWidth || 512;
    const natH = frontImg.naturalHeight || 512;
    const scale = Math.min(1, maxDim / Math.max(natW, natH));
    fW = Math.max(64, Math.round(natW * scale));
    fH = Math.max(64, Math.round(natH * scale));
    const sCanvas = document.createElement('canvas');
    sCanvas.width = fW;
    sCanvas.height = fH;
    const sCtx = sCanvas.getContext('2d');
    if (sCtx) {
      sCtx.drawImage(frontImg, 0, 0, fW, fH);
      frontPx = sCtx.getImageData(0, 0, fW, fH).data;

      // Sample natural mid-cheek skin color using landmark bounds
      const cheekL = anchors.leftEyeX + (anchors.eyeMidX - anchors.leftEyeX) * 0.12;
      const cheekY0 = anchors.eyeMidY + (anchors.mouthY - anchors.eyeMidY) * 0.35;
      const cheekY1 = anchors.eyeMidY + (anchors.mouthY - anchors.eyeMidY) * 0.62;
      const cL = averageRegionColor(frontPx, fW, fH, cheekL - 0.04, cheekY0, cheekL + 0.04, cheekY1);
      const cR = averageRegionColor(
        frontPx,
        fW,
        fH,
        anchors.rightEyeX - 0.05,
        cheekY0,
        anchors.rightEyeX + 0.03,
        cheekY1,
      );
      const [rl, gl, bl] = parseHexRgb(cL);
      const [rr, gr, br] = parseHexRgb(cR);
      // Match natural mid-cheek brightness evenly so neck/ears blend invisibly with projected face
      const toHex = (v: number) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0');
      skinHex = `#${toHex((rl + rr) * 0.5)}${toHex((gl + gr) * 0.5)}${toHex((bl + br) * 0.5)}`;

      // Sample rich natural hair color from above forehead landmark (slightly lifted so strands stay visible)
      const hairBandY1 = Math.max(0.08, anchors.foreheadY - 0.04);
      const hairBandY0 = Math.max(0.02, hairBandY1 - 0.12);
      const lums: Array<{ l: number; r: number; g: number; b: number }> = [];
      for (let y = Math.floor(hairBandY0 * fH); y < Math.floor(hairBandY1 * fH); y++) {
        for (let x = Math.floor(0.30 * fW); x < Math.floor(0.70 * fW); x++) {
          const i = (y * fW + x) * 4;
          const r = frontPx[i];
          const g = frontPx[i + 1];
          const b = frontPx[i + 2];
          const l = r * 0.299 + g * 0.587 + b * 0.114;
          if (l < 128) lums.push({ l, r, g, b });
        }
      }
      if (lums.length > 20) {
        lums.sort((a, b) => a.l - b.l);
        const take = Math.max(10, Math.floor(lums.length * 0.5));
        let sr = 0;
        let sg = 0;
        let sb = 0;
        for (let k = 0; k < take; k++) {
          sr += lums[k].r;
          sg += lums[k].g;
          sb += lums[k].b;
        }
        hairHex = `#${toHex(Math.max(48, (sr / take) * 1.28))}${toHex(
          Math.max(38, (sg / take) * 1.26),
        )}${toHex(Math.max(30, (sb / take) * 1.24))}`;
      }

      // Sample iris tint right around detected iris centers
      const irisSample = averageRegionColor(
        frontPx,
        fW,
        fH,
        anchors.leftEyeX - 0.008,
        anchors.leftEyeY - 0.008,
        anchors.leftEyeX + 0.008,
        anchors.leftEyeY + 0.008,
      );
      const [ir, ig, ib] = parseHexRgb(irisSample);
      const iLum = ir * 0.299 + ig * 0.587 + ib * 0.114;
      if (iLum > 22 && iLum < 185) {
        irisHex = `#${toHex(ir * 1.32)}${toHex(ig * 1.28)}${toHex(ib * 1.22)}`;
      }
    }
  }

  // 1. Base skin fill across entire UV canvas
  ctx.fillStyle = skinHex;
  ctx.fillRect(0, 0, w, h);

  // Soft scalp base tone over upper cranium & rear skull (matches hair cards cleanly)
  ctx.save();
  const scalpGrad = ctx.createLinearGradient(0, 0, 0, h * 0.36);
  scalpGrad.addColorStop(0, hairHex);
  scalpGrad.addColorStop(0.58, hairHex);
  scalpGrad.addColorStop(0.84, `${hairHex}99`);
  scalpGrad.addColorStop(1, `${hairHex}00`);
  ctx.fillStyle = scalpGrad;
  ctx.fillRect(0, 0, w, h * 0.36);

  const sideFadeL = ctx.createRadialGradient(w * 0.08, h * 0.28, w * 0.06, w * 0.08, h * 0.28, w * 0.32);
  sideFadeL.addColorStop(0, hairHex);
  sideFadeL.addColorStop(0.58, `${hairHex}cc`);
  sideFadeL.addColorStop(1, `${hairHex}00`);
  ctx.fillStyle = sideFadeL;
  ctx.fillRect(0, 0, w * 0.42, h * 0.65);

  const sideFadeR = ctx.createRadialGradient(w * 0.92, h * 0.28, w * 0.06, w * 0.92, h * 0.28, w * 0.32);
  sideFadeR.addColorStop(0, hairHex);
  sideFadeR.addColorStop(0.58, `${hairHex}cc`);
  sideFadeR.addColorStop(1, `${hairHex}00`);
  ctx.fillStyle = sideFadeR;
  ctx.fillRect(w * 0.58, 0, w * 0.42, h * 0.65);
  ctx.restore();

  // Subtle neck ambient shadow
  const neckGrad = ctx.createLinearGradient(0, h * 0.72, 0, h);
  neckGrad.addColorStop(0, 'rgba(0,0,0,0)');
  neckGrad.addColorStop(1, 'rgba(18,10,8,0.26)');
  ctx.fillStyle = neckGrad;
  ctx.fillRect(0, h * 0.72, w, h * 0.28);

  // Soft side-profile cheek warmth blend when left/right photos exist
  const blendSidePatch = (
    img: HTMLImageElement,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    alpha: number,
  ) => {
    const tmp = document.createElement('canvas');
    tmp.width = Math.max(1, Math.round(dw));
    tmp.height = Math.max(1, Math.round(dh));
    const tCtx = tmp.getContext('2d');
    if (!tCtx) return;
    tCtx.drawImage(img, sx, sy, sw, sh, 0, 0, tmp.width, tmp.height);
    tCtx.globalCompositeOperation = 'destination-in';
    tCtx.save();
    tCtx.translate(tmp.width * 0.5, tmp.height * 0.5);
    tCtx.scale(tmp.width * 0.5, tmp.height * 0.5);
    const rg = tCtx.createRadialGradient(0, 0, 0.14, 0, 0, 0.96);
    rg.addColorStop(0, 'rgba(0,0,0,1)');
    rg.addColorStop(0.6, 'rgba(0,0,0,0.45)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    tCtx.fillStyle = rg;
    tCtx.beginPath();
    tCtx.arc(0, 0, 1, 0, Math.PI * 2);
    tCtx.fill();
    tCtx.restore();
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(tmp, dx, dy, dw, dh);
    ctx.restore();
  };

  if (rightImg) {
    blendSidePatch(
      rightImg,
      w * 0.22,
      h * 0.32,
      w * 0.16,
      h * 0.38,
      rightImg.naturalWidth * 0.45,
      rightImg.naturalHeight * 0.30,
      rightImg.naturalWidth * 0.18,
      rightImg.naturalHeight * 0.32,
      projectionStrength * 0.24,
    );
  }
  if (leftImg) {
    blendSidePatch(
      leftImg,
      w * 0.62,
      h * 0.32,
      w * 0.16,
      h * 0.38,
      leftImg.naturalWidth * 0.37,
      leftImg.naturalHeight * 0.30,
      leftImg.naturalWidth * 0.18,
      leftImg.naturalHeight * 0.32,
      projectionStrength * 0.24,
    );
  }

  // 2. Accurate Planar-to-Cylindrical Landmark-Aligned Front Photo Projection
  const baseImage = ctx.getImageData(0, 0, w, h);
  const dst = baseImage.data;

  const [baseSkinR, baseSkinG, baseSkinB] = parseHexRgb(skinHex);

  if (frontPx && fW > 0 && fH > 0) {
    const aspect = fW / fH;
    const cosR = Math.cos(anchors.rollRad);
    const sinR = Math.sin(anchors.rollRad);

    const eyeSpan = Math.max(
      0.05,
      Math.hypot((anchors.rightEyeX - anchors.leftEyeX) * aspect, anchors.rightEyeY - anchors.leftEyeY),
    );
    const eyeToMouth = Math.max(
      0.05,
      Math.hypot((anchors.mouthX - anchors.eyeMidX) * aspect, anchors.mouthY - anchors.eyeMidY),
    );

    // Estimate subtle horizontal photo lighting skew between left & right cheeks to softly delight
    const cheekY0 = anchors.eyeMidY + (anchors.mouthY - anchors.eyeMidY) * 0.35;
    const cheekY1 = anchors.eyeMidY + (anchors.mouthY - anchors.eyeMidY) * 0.62;
    const leftCheekHex = averageRegionColor(frontPx, fW, fH, anchors.leftEyeX - 0.02, cheekY0, anchors.leftEyeX + 0.05, cheekY1);
    const rightCheekHex = averageRegionColor(frontPx, fW, fH, anchors.rightEyeX - 0.05, cheekY0, anchors.rightEyeX + 0.02, cheekY1);
    const [lcR, lcG, lcB] = parseHexRgb(leftCheekHex);
    const [rcR, rcG, rcB] = parseHexRgb(rightCheekHex);
    const lumaL = Math.max(15, lcR * 0.299 + lcG * 0.587 + lcB * 0.114);
    const lumaR = Math.max(15, rcR * 0.299 + rcG * 0.587 + rcB * 0.114);
    const avgLuma = (lumaL + lumaR) * 0.5;
    const gainL = clamp(1 + (avgLuma / lumaL - 1) * 0.72, 0.78, 1.38);
    const gainR = clamp(1 + (avgLuma / lumaR - 1) * 0.72, 0.78, 1.38);

    // Canonical world-space coordinates on the 3D head mesh
    const headEyeHalfX = HEAD_ANGLES.rx * Math.sin(HEAD_ANGLES.eyeTheta) * Math.sin(HEAD_ANGLES.eyePhi);
    const headEyeY = HEAD_ANGLES.ry * Math.cos(HEAD_ANGLES.eyeTheta);
    const headMouthY = HEAD_ANGLES.ry * Math.cos(HEAD_ANGLES.mouthTheta);
    const headEyeToMouth = headEyeY - headMouthY;

    const uMin = Math.floor(w * 0.22);
    const uMax = Math.ceil(w * 0.78);
    const vMin = Math.floor(h * 0.20);
    const vMax = Math.ceil(h * 0.88);

    for (let y = vMin; y < vMax; y++) {
      const vNorm = y / h;
      const theta = vNorm * Math.PI;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const wy = HEAD_ANGLES.ry * cosT;
      const relY = (headEyeY - wy) / headEyeToMouth; // 0 at eyes, 1 at mouth

      // Vertical face mask: higher forehead transition & smoother under-chin fade
      const topFade = smoothstep(0.76, 1.02, theta);
      const botFade = 1 - smoothstep(2.40, 2.74, theta);
      const vMask = topFade * botFade;
      if (vMask <= 0.002) continue;

      for (let x = uMin; x < uMax; x++) {
        const uNorm = x / w;
        const phi = (uNorm - 0.5) * Math.PI * 2;
        const absP = Math.abs(phi);

        // Generous horizontal cheek-to-ear falloff for invisible temple blending
        const maxPhi = theta > 1.85 ? 1.06 - (theta - 1.85) * 0.16 : 1.12;
        const hMask = 1 - smoothstep(maxPhi * 0.56, maxPhi, absP);
        const mask = vMask * hMask * projectionStrength;
        if (mask <= 0.002) continue;

        // Exact planar projection coordinate (uses sin(phi) so spherical curve unwraps cleanly)
        const wx = HEAD_ANGLES.rx * sinT * Math.sin(phi);
        const relX = wx / headEyeHalfX; // -1 at viewer-left eye, +1 at viewer-right eye

        // Map to rotated photo coordinates relative to detected eye midpoint
        const dxImg = relX * (eyeSpan * 0.5);
        const dyImg = relY * eyeToMouth;

        const rotX = dxImg * cosR - dyImg * sinR;
        const rotY = dxImg * sinR + dyImg * cosR;

        const px = (anchors.eyeMidX + rotX / aspect) * fW;
        const py = (anchors.eyeMidY + rotY) * fH;

        if (px < 0 || px >= fW || py < 0 || py >= fH) continue;

        const [rawR, rawG, rawB] = sampleBilinear(frontPx, fW, fH, px, py);

        // Apply gentle horizontal delighting so 3D studio lights drive shading cleanly
        const sideT = smoothstep(-1.1, 1.1, relX);
        const gain = gainL * (1 - sideT) + gainR * sideT;
        const sr = clamp(rawR * gain, 0, 255);
        const sg = clamp(rawG * gain, 0, 255);
        const sb = clamp(rawB * gain, 0, 255);

        // Gentle skin-tone edge color harmonization on outer perimeter so cheek/temple transition is invisible
        const edgeBoost = 1 - smoothstep(0.32, 0.92, mask);
        const targetR = sr * (1 - edgeBoost * 0.34) + baseSkinR * (edgeBoost * 0.34);
        const targetG = sg * (1 - edgeBoost * 0.34) + baseSkinG * (edgeBoost * 0.34);
        const targetB = sb * (1 - edgeBoost * 0.34) + baseSkinB * (edgeBoost * 0.34);

        const idx = (y * w + x) * 4;
        dst[idx] = Math.round(dst[idx] * (1 - mask) + targetR * mask);
        dst[idx + 1] = Math.round(dst[idx + 1] * (1 - mask) + targetG * mask);
        dst[idx + 2] = Math.round(dst[idx + 2] * (1 - mask) + targetB * mask);
        dst[idx + 3] = 255;
      }
    }

    // 3. Paint soft upper-eyelid AO lash shadow + clean smooth almond eye apertures
    //    so glossy recessed eyeballs catch real studio reflections inside sculpted sockets!
    for (const side of [-1, 1]) {
      const eyePhi = side * HEAD_ANGLES.eyePhi;
      const eyeTheta = HEAD_ANGLES.eyeTheta;
      const halfPhi = 0.104;
      const upperHeight = 0.032;
      const lowerHeight = 0.024;

      const x0 = Math.floor((0.5 + (eyePhi - halfPhi * 1.45) / (Math.PI * 2)) * w);
      const x1 = Math.ceil((0.5 + (eyePhi + halfPhi * 1.45) / (Math.PI * 2)) * w);
      const y0 = Math.floor(((eyeTheta - upperHeight * 2.1) / Math.PI) * h);
      const y1 = Math.ceil(((eyeTheta + lowerHeight * 1.9) / Math.PI) * h);

      for (let y = y0; y <= y1; y++) {
        const theta = (y / h) * Math.PI;
        for (let x = x0; x <= x1; x++) {
          const phi = (x / w - 0.5) * Math.PI * 2;
          const uEye = (phi - eyePhi) / halfPhi; // -1 inner/outer corners to +1
          const absU = Math.abs(uEye);

          // Almond curve narrowing neatly at inner tear duct and outer canthus
          const arch = Math.pow(Math.max(0, 1 - uEye * uEye), 0.72);
          const outerLift = uEye * side * 0.004;
          const topBound = eyeTheta - upperHeight * arch - outerLift;
          const botBound = eyeTheta + lowerHeight * arch - outerLift * 0.4;

          const idx = (y * w + x) * 4;

          if (absU < 1.0 && theta > topBound && theta < botBound) {
            // Inside clean eye opening -> cut alpha to reveal recessed glossy 3D eyeball!
            dst[idx + 3] = 0;
          } else if (absU < 1.18) {
            // Soft dark upper eyelash / inner crease shadow right around the aperture edge
            const distTop = Math.abs(theta - topBound);
            const distBot = Math.abs(theta - botBound);
            if (theta <= topBound && distTop < 0.015) {
              const s = (1 - distTop / 0.015) * (1 - smoothstep(0.9, 1.18, absU));
              dst[idx] = Math.round(dst[idx] * (1 - s * 0.78));
              dst[idx + 1] = Math.round(dst[idx + 1] * (1 - s * 0.8));
              dst[idx + 2] = Math.round(dst[idx + 2] * (1 - s * 0.82));
            } else if (theta >= botBound && distBot < 0.008) {
              const s = (1 - distBot / 0.008) * (1 - smoothstep(0.9, 1.18, absU));
              dst[idx] = Math.round(dst[idx] * (1 - s * 0.36));
              dst[idx + 1] = Math.round(dst[idx + 1] * (1 - s * 0.38));
              dst[idx + 2] = Math.round(dst[idx + 2] * (1 - s * 0.38));
            }
          }
        }
      }
    }
  }

  ctx.putImageData(baseImage, 0, 0);

  const albedo = new THREE.CanvasTexture(canvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.anisotropy = maxAnisotropy;
  albedo.needsUpdate = true;

  // 4. Generate High-Pass Luminance Normal Map + T-Zone Roughness Map (512x512 linear)
  const pbrW = 512;
  const pbrH = 512;
  const downC = document.createElement('canvas');
  downC.width = pbrW;
  downC.height = pbrH;
  const dCtx = downC.getContext('2d');
  const luma = new Float32Array(pbrW * pbrH);
  const heightField = new Float32Array(pbrW * pbrH);
  const roughData = new Uint8ClampedArray(pbrW * pbrH * 4);

  if (dCtx) {
    dCtx.drawImage(canvas, 0, 0, pbrW, pbrH);
    const pData = dCtx.getImageData(0, 0, pbrW, pbrH).data;
    const baseSkinLuma = (baseSkinR * 0.299 + baseSkinG * 0.587 + baseSkinB * 0.114) / 255;
    for (let i = 0; i < pbrW * pbrH; i++) {
      const idx = i * 4;
      // Inpaint transparent eye cutouts with base skin luma so high-pass blur produces ZERO halo rings
      if (pData[idx + 3] < 200) {
        luma[i] = baseSkinLuma;
      } else {
        luma[i] = (pData[idx] * 0.299 + pData[idx + 1] * 0.587 + pData[idx + 2] * 0.114) / 255;
      }
    }

    // Fast separable box blur (radius 3) for high-pass skin detail extraction
    const blurTmp = new Float32Array(pbrW * pbrH);
    const blur = new Float32Array(pbrW * pbrH);
    const rad = 3;
    for (let y = 0; y < pbrH; y++) {
      for (let x = 0; x < pbrW; x++) {
        let sum = 0;
        for (let k = -rad; k <= rad; k++) {
          const sx = (x + k + pbrW) % pbrW;
          sum += luma[y * pbrW + sx];
        }
        blurTmp[y * pbrW + x] = sum / (rad * 2 + 1);
      }
    }
    for (let y = 0; y < pbrH; y++) {
      for (let x = 0; x < pbrW; x++) {
        let sum = 0;
        for (let k = -rad; k <= rad; k++) {
          const sy = clamp(y + k, 0, pbrH - 1);
          sum += blurTmp[sy * pbrW + x];
        }
        blur[y * pbrW + x] = sum / (rad * 2 + 1);
      }
    }

    let seed = 4242;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let y = 0; y < pbrH; y++) {
      const v = 1 - y / pbrH;
      for (let x = 0; x < pbrW; x++) {
        const u = x / pbrW;
        const i = y * pbrW + x;

        // Subtle high-pass portrait pore detail (clamped cleanly so no carved shadow artifacts)
        const rawHp = clamp((luma[i] - blur[i]) * 1.15, -0.22, 0.22);
        const pore = (rand() - 0.5) * 0.06;
        heightField[i] = clamp(0.5 + rawHp + pore, 0, 1);

        // T-zone roughness modulated softly by micro-pores
        const baseRough = evaluateTZoneRoughness(u, v);
        const rVal = Math.round(clamp(baseRough - rawHp * 0.12 + (rand() - 0.5) * 0.03, 0.30, 0.88) * 255);
        const o = i * 4;
        roughData[o] = rVal;
        roughData[o + 1] = rVal;
        roughData[o + 2] = rVal;
        roughData[o + 3] = 255;
      }
    }
  }

  const normalRgba = heightFieldToNormalRgba(heightField, pbrW, pbrH, 1.45);
  const normalMap = new THREE.DataTexture(normalRgba, pbrW, pbrH, THREE.RGBAFormat);
  // CRITICAL: match CanvasTexture flipY=true so normalMap aligns pixel-for-pixel with albedo!
  normalMap.flipY = true;
  normalMap.anisotropy = maxAnisotropy;
  normalMap.needsUpdate = true;

  const roughnessMap = new THREE.DataTexture(roughData, pbrW, pbrH, THREE.RGBAFormat);
  roughnessMap.flipY = true;
  roughnessMap.anisotropy = maxAnisotropy;
  roughnessMap.needsUpdate = true;

  return { albedo, normalMap, roughnessMap, skinHex, hairHex, irisHex };
}
