import * as THREE from 'three';
import type {
  BrushMode,
  GnmAnchors,
  GroomingConfig,
  HairStyleType,
  HairZoneId,
  Vec3Point,
} from '../types/studio';
import {
  DEFAULT_FACE_PROPORTIONS,
  landmarkToHeadAngles,
  type FaceFeatureAnchors,
  type FaceProportions,
} from '../utils/faceFitMath';
import { computeGnmHeadMetrics, samplePolyline } from '../utils/gnmAnchors';
import { computeBrushDisplacement, computeBrushFalloff } from '../utils/studioLogic';
import { buildScalpCapGeometry, sampleHeadSurface } from './headGeometry';

interface StrandDef {
  root: THREE.Vector3;
  normal: THREE.Vector3;
  dir: THREE.Vector3;
  length: number;
  width: number;
  curlFreq: number;
  curlPhase: number;
  colorScale: number;
  layer: 0 | 1 | 2; // 0 = inner volume, 1 = mid flow, 2 = outer wispy sheen
}

interface HairTexturePair {
  headColor: THREE.CanvasTexture;
  headAlpha: THREE.CanvasTexture;
  facialColor: THREE.CanvasTexture;
  facialAlpha: THREE.CanvasTexture;
  scalpAlpha: THREE.CanvasTexture;
}

let cachedHairTextures: HairTexturePair | null = null;

function seededRandom(seedStart: number): () => number {
  let s = seedStart;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * Generates shared procedural high-resolution alpha-feathered hair card textures
 * (multiple fine tapered hair strands, soft feathered borders, root-to-tip shading, specular streaks).
 */
export function getSharedHairTextures(): HairTexturePair {
  if (cachedHairTextures) return cachedHairTextures;

  // --- Head Hair Card (512x512): layered wispy curved strands ---
  const hw = 512;
  const hh = 512;
  const hcCanvas = document.createElement('canvas');
  hcCanvas.width = hw;
  hcCanvas.height = hh;
  const hcCtx = hcCanvas.getContext('2d')!;

  const haCanvas = document.createElement('canvas');
  haCanvas.width = hw;
  haCanvas.height = hh;
  const haCtx = haCanvas.getContext('2d')!;

  hcCtx.clearRect(0, 0, hw, hh);
  haCtx.fillStyle = '#000000';
  haCtx.fillRect(0, 0, hw, hh);

  const randH = seededRandom(7731);
  // Rich cohesive tapered base fill so overlapping hair cards never show bald gaps at hairline
  const baseGrad = haCtx.createLinearGradient(0, hh, 0, hh * 0.04);
  baseGrad.addColorStop(0, 'rgba(235,235,235,0.9)');
  baseGrad.addColorStop(0.28, 'rgba(230,230,230,0.82)');
  baseGrad.addColorStop(0.68, 'rgba(155,155,155,0.52)');
  baseGrad.addColorStop(0.92, 'rgba(38,38,38,0.12)');
  baseGrad.addColorStop(1, 'rgba(0,0,0,0)');
  haCtx.save();
  haCtx.fillStyle = baseGrad;
  haCtx.beginPath();
  haCtx.ellipse(hw * 0.5, hh * 0.68, hw * 0.40, hh * 0.56, 0, 0, Math.PI * 2);
  haCtx.fill();
  haCtx.restore();

  const baseColorGrad = hcCtx.createLinearGradient(0, hh, 0, 0);
  baseColorGrad.addColorStop(0, 'rgba(195,195,195,0.88)');
  baseColorGrad.addColorStop(0.42, 'rgba(242,242,242,0.9)');
  baseColorGrad.addColorStop(0.85, 'rgba(218,218,218,0.65)');
  baseColorGrad.addColorStop(1, 'rgba(190,190,190,0)');
  hcCtx.fillStyle = baseColorGrad;
  hcCtx.beginPath();
  hcCtx.ellipse(hw * 0.5, hh * 0.68, hw * 0.40, hh * 0.56, 0, 0, Math.PI * 2);
  hcCtx.fill();

  // Draw 112 individual fine tapered quadratic hair strands spanning edge-to-edge with feathered tips
  for (let i = 0; i < 112; i++) {
    const tCenter = (i + 0.5) / 112;
    const xBase = hw * (0.08 + tCenter * 0.84 + (randH() - 0.5) * 0.035);
    const sway = (randH() - 0.5) * 34;
    const xTip = hw * (0.5 + (tCenter - 0.5) * 0.58) + sway * 0.7;
    const tipY = hh * (0.01 + Math.pow(Math.abs(tCenter - 0.5) * 2, 1.5) * 0.28 + randH() * 0.14);
    const startY = hh * (0.995 - randH() * 0.025);
    const ctrlX = (xBase + xTip) * 0.5 + sway;
    const ctrlY = (startY + tipY) * 0.5;
    const width = 2.8 + randH() * 5.0;

    // Bright neutral grayscale modulation so dark brown hair retains rich silky sheen (never crushed black!)
    const shade = 192 + Math.round(randH() * 62);
    const hi = Math.min(255, shade + 28);
    const cGrad = hcCtx.createLinearGradient(0, startY, 0, tipY);
    cGrad.addColorStop(0, `rgba(${Math.round(shade * 0.82)},${Math.round(shade * 0.82)},${Math.round(shade * 0.82)},0.98)`);
    cGrad.addColorStop(0.45, `rgba(${hi},${hi},${hi},1)`);
    cGrad.addColorStop(0.84, `rgba(${shade},${shade},${shade},0.9)`);
    cGrad.addColorStop(1, `rgba(${Math.round(shade * 0.85)},${Math.round(shade * 0.85)},${Math.round(shade * 0.85)},0)`);

    hcCtx.strokeStyle = cGrad;
    hcCtx.lineWidth = width;
    hcCtx.lineCap = 'round';
    hcCtx.beginPath();
    hcCtx.moveTo(xBase, startY);
    hcCtx.quadraticCurveTo(ctrlX, ctrlY, xTip, tipY);
    hcCtx.stroke();

    // Strong root alpha so hairline stays firmly anchored, wispy feathered tip over top 24%
    const aPeak = 215 + Math.round(randH() * 40);
    const aGrad = haCtx.createLinearGradient(0, startY, 0, tipY);
    aGrad.addColorStop(0, `rgba(${Math.round(aPeak * 0.72)},${Math.round(aPeak * 0.72)},${Math.round(aPeak * 0.72)},0.85)`);
    aGrad.addColorStop(0.08, `rgba(${aPeak},${aPeak},${aPeak},0.98)`);
    aGrad.addColorStop(0.68, `rgba(${aPeak},${aPeak},${aPeak},0.95)`);
    aGrad.addColorStop(0.90, `rgba(${Math.round(aPeak * 0.55)},${Math.round(aPeak * 0.55)},${Math.round(aPeak * 0.55)},0.65)`);
    aGrad.addColorStop(1, 'rgba(0,0,0,0)');

    haCtx.strokeStyle = aGrad;
    haCtx.lineWidth = width * 0.96;
    haCtx.lineCap = 'round';
    haCtx.beginPath();
    haCtx.moveTo(xBase, startY);
    haCtx.quadraticCurveTo(ctrlX, ctrlY, xTip, tipY);
    haCtx.stroke();
  }

  // Feather horizontal borders softly so zero hard card edges ever show
  haCtx.globalCompositeOperation = 'multiply';
  const edgeMask = haCtx.createLinearGradient(0, 0, hw, 0);
  edgeMask.addColorStop(0, '#000000');
  edgeMask.addColorStop(0.11, '#ffffff');
  edgeMask.addColorStop(0.89, '#ffffff');
  edgeMask.addColorStop(1, '#000000');
  haCtx.fillStyle = edgeMask;
  haCtx.fillRect(0, 0, hw, hh);
  haCtx.globalCompositeOperation = 'source-over';

  // --- Facial Hair Fine Stroke Card (256x256): soft wispy brow/beard/mustache hairs ---
  const fw = 256;
  const fh = 256;
  const fcCanvas = document.createElement('canvas');
  fcCanvas.width = fw;
  fcCanvas.height = fh;
  const fcCtx = fcCanvas.getContext('2d')!;

  const faCanvas = document.createElement('canvas');
  faCanvas.width = fw;
  faCanvas.height = fh;
  const faCtx = faCanvas.getContext('2d')!;

  fcCtx.clearRect(0, 0, fw, fh);
  faCtx.fillStyle = '#000000';
  faCtx.fillRect(0, 0, fw, fh);

  const randF = seededRandom(9941);
  // Subtle under-tint so facial hair blends softly without floating disconnected lines
  const fBaseA = faCtx.createLinearGradient(0, fh, 0, 0);
  fBaseA.addColorStop(0, 'rgba(130,130,130,0.45)');
  fBaseA.addColorStop(0.55, 'rgba(150,150,150,0.45)');
  fBaseA.addColorStop(1, 'rgba(0,0,0,0)');
  faCtx.fillStyle = fBaseA;
  faCtx.beginPath();
  faCtx.ellipse(fw * 0.5, fh * 0.58, fw * 0.34, fh * 0.42, 0, 0, Math.PI * 2);
  faCtx.fill();

  const fBaseC = fcCtx.createLinearGradient(0, fh, 0, 0);
  fBaseC.addColorStop(0, 'rgba(205,205,205,0.65)');
  fBaseC.addColorStop(0.5, 'rgba(240,240,240,0.75)');
  fBaseC.addColorStop(1, 'rgba(220,220,220,0)');
  fcCtx.fillStyle = fBaseC;
  fcCtx.beginPath();
  fcCtx.ellipse(fw * 0.5, fh * 0.58, fw * 0.34, fh * 0.42, 0, 0, Math.PI * 2);
  fcCtx.fill();

  for (let i = 0; i < 46; i++) {
    const t = (i + 0.5) / 46;
    const xBase = fw * (0.14 + t * 0.72 + (randF() - 0.5) * 0.04);
    const xTip = fw * (0.5 + (t - 0.5) * 0.44) + (randF() - 0.5) * 20;
    const yTip = fh * (0.04 + Math.abs(t - 0.5) * 0.34 + randF() * 0.14);
    const yStart = fh * (0.97 - randF() * 0.05);
    const width = 2.4 + randF() * 3.4;
    const s = 205 + Math.round(randF() * 50);

    const cg = fcCtx.createLinearGradient(0, yStart, 0, yTip);
    cg.addColorStop(0, `rgba(${Math.round(s * 0.85)},${Math.round(s * 0.85)},${Math.round(s * 0.85)},0.88)`);
    cg.addColorStop(0.5, `rgba(${s},${s},${s},1)`);
    cg.addColorStop(1, `rgba(${s},${s},${s},0)`);
    fcCtx.strokeStyle = cg;
    fcCtx.lineWidth = width;
    fcCtx.lineCap = 'round';
    fcCtx.beginPath();
    fcCtx.moveTo(xBase, yStart);
    fcCtx.quadraticCurveTo((xBase + xTip) * 0.5 + (randF() - 0.5) * 12, (yStart + yTip) * 0.5, xTip, yTip);
    fcCtx.stroke();

    const ag = faCtx.createLinearGradient(0, yStart, 0, yTip);
    ag.addColorStop(0, 'rgba(130,130,130,0.65)');
    ag.addColorStop(0.16, 'rgba(235,235,235,0.96)');
    ag.addColorStop(0.72, 'rgba(200,200,200,0.88)');
    ag.addColorStop(1, 'rgba(0,0,0,0)');
    faCtx.strokeStyle = ag;
    faCtx.lineWidth = width * 0.95;
    faCtx.lineCap = 'round';
    faCtx.beginPath();
    faCtx.moveTo(xBase, yStart);
    faCtx.quadraticCurveTo((xBase + xTip) * 0.5 + (randF() - 0.5) * 12, (yStart + yTip) * 0.5, xTip, yTip);
    faCtx.stroke();
  }

  // --- Scalp Cap Feathered Alpha (256x256): fades softly to zero at bottom hairline ---
  const scCanvas = document.createElement('canvas');
  scCanvas.width = 256;
  scCanvas.height = 256;
  const scCtx = scCanvas.getContext('2d')!;
  const scGrad = scCtx.createLinearGradient(0, 0, 0, 256);
  scGrad.addColorStop(0, '#c8c8c8');
  scGrad.addColorStop(0.62, '#b0b0b0');
  scGrad.addColorStop(0.84, '#505050');
  scGrad.addColorStop(1, '#000000');
  scCtx.fillStyle = scGrad;
  scCtx.fillRect(0, 0, 256, 256);

  const headColor = new THREE.CanvasTexture(hcCanvas);
  headColor.colorSpace = THREE.SRGBColorSpace;
  headColor.needsUpdate = true;

  const headAlpha = new THREE.CanvasTexture(haCanvas);
  headAlpha.needsUpdate = true;

  const facialColor = new THREE.CanvasTexture(fcCanvas);
  facialColor.colorSpace = THREE.SRGBColorSpace;
  facialColor.needsUpdate = true;

  const facialAlpha = new THREE.CanvasTexture(faCanvas);
  facialAlpha.needsUpdate = true;

  const scalpAlpha = new THREE.CanvasTexture(scCanvas);
  scalpAlpha.needsUpdate = true;

  cachedHairTextures = { headColor, headAlpha, facialColor, facialAlpha, scalpAlpha };
  return cachedHairTextures;
}

function estimateOutwardNormal(p: Vec3Point, refCenter: Vec3Point, frontBias = 0.25): THREE.Vector3 {
  const n = new THREE.Vector3(p.x - refCenter.x, (p.y - refCenter.y) * 0.45, p.z - refCenter.z + frontBias);
  if (n.lengthSq() < 1e-6) n.set(0, 0, 1);
  return n.normalize();
}

function buildGnmScalpCapGeometry(gnm: GnmAnchors): THREE.BufferGeometry {
  const m = computeGnmHeadMetrics(gnm);
  const segU = 32;
  const segV = 16;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const frontMaxTheta = Math.max(
    0.32,
    Math.acos(Math.max(-0.85, Math.min(0.95, (m.hairlineY - m.center.y) / m.radiusY))),
  );

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV; // 0 = crown, 1 = hairline
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const phi = (u - 0.5) * Math.PI * 2;
      const absP = Math.abs(phi);
      const maxTheta =
        absP < 0.78
          ? frontMaxTheta
          : absP < 1.55
            ? frontMaxTheta + ((absP - 0.78) / 0.77) * 0.48
            : Math.min(1.52, frontMaxTheta + 0.48 + ((absP - 1.55) / 1.59) * 0.14);
      const theta = 0.03 + v * Math.max(0.28, maxTheta - 0.03);

      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const sinP = Math.sin(phi);
      const cosP = Math.cos(phi);
      const pad = 1.045;

      positions.push(
        m.center.x + m.radiusX * pad * sinT * sinP,
        m.center.y + m.radiusY * pad * cosT,
        m.center.z + m.radiusZ * pad * sinT * cosP,
      );
      uvs.push(u, 1 - v);
    }
  }

  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * (segU + 1) + iu;
      const b = a + 1;
      const c = a + (segU + 1);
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

function generateGnmAnchoredStrands(
  zone: HairZoneId,
  cfg: GroomingConfig,
  gnm: GnmAnchors,
): StrandDef[] {
  const strands: StrandDef[] = [];
  const rand = seededRandom(
    zone === 'headHair' ? 1101 : zone === 'eyebrows' ? 1202 : zone === 'beard' ? 1303 : zone === 'mustache' ? 1404 : 1505,
  );
  const density = cfg.density;
  const lenScale = cfg.length;
  const vol = cfg.volume;
  const metrics = computeGnmHeadMetrics(gnm);
  const unitScale = metrics.headHeight / 1.45;
  const faceRef: Vec3Point = {
    x: metrics.center.x,
    y: (metrics.browTopY + metrics.chinY) * 0.5,
    z: metrics.center.z,
  };

  if (zone === 'headHair') {
    const count = Math.round(280 + density * 300);
    const frontMaxTheta = Math.max(
      0.38,
      Math.acos(Math.max(-0.9, Math.min(0.95, (metrics.hairlineY - metrics.center.y) / metrics.radiusY))),
    );
    for (let i = 0; i < count; i++) {
      const u = rand();
      const v = rand();
      const phi = (u - 0.5) * Math.PI * 2;
      const absP = Math.abs(phi);

      const hairlineTheta =
        absP < 0.78
          ? frontMaxTheta
          : absP < 1.55
            ? frontMaxTheta + ((absP - 0.78) / 0.77) * 0.46
            : Math.min(1.52, frontMaxTheta + 0.46 + ((absP - 1.55) / 1.59) * 0.14);

      const theta = 0.04 + Math.pow(v, 0.74) * Math.max(0.26, hairlineTheta - 0.04);
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const sinP = Math.sin(phi);
      const cosP = Math.cos(phi);

      const rootPt = new THREE.Vector3(
        metrics.center.x + metrics.radiusX * sinT * sinP,
        metrics.center.y + metrics.radiusY * cosT,
        metrics.center.z + metrics.radiusZ * sinT * cosP,
      );
      const norm = new THREE.Vector3(
        (sinT * sinP) / metrics.radiusX,
        cosT / metrics.radiusY,
        (sinT * cosP) / metrics.radiusZ,
      ).normalize();

      const layerRoll = rand();
      const layer: 0 | 1 | 2 = layerRoll < 0.4 ? 0 : layerRoll < 0.78 ? 1 : 2;
      const isTop = theta < frontMaxTheta + 0.12 || absP < 1.18;
      const dir = new THREE.Vector3();
      if (isTop) {
        const sideSign = phi > -0.22 ? 1 : -1;
        dir.set(sideSign * 0.34, 0.18 + vol * 0.08, -0.88 + (rand() - 0.5) * 0.18);
      } else {
        dir.set(Math.sin(phi) * 0.14, -0.88, -0.44 - (absP / Math.PI) * 0.12);
      }
      const nd = dir.dot(norm);
      dir.addScaledVector(norm, -nd + (isTop ? 0.22 : 0.12)).normalize();

      // Outward hairline clearance so ribbons never clip straight through the forehead
      const lift = (layer === 0 ? 0.036 : layer === 1 ? 0.048 : 0.062) * unitScale;
      const length =
        (isTop ? 0.24 + rand() * 0.14 : 0.19 + rand() * 0.13) *
        unitScale *
        (layer === 0 ? 0.92 : layer === 2 ? 1.1 : 1.0) *
        lenScale;
      const width =
        (0.14 + rand() * 0.07) *
        unitScale *
        (layer === 0 ? 1.18 : layer === 2 ? 0.84 : 1.0) *
        (0.8 + vol * 0.26);

      strands.push({
        root: rootPt.addScaledVector(norm, lift),
        normal: norm,
        dir,
        length,
        width,
        curlFreq: 1.1 + rand() * 1.1,
        curlPhase: rand() * Math.PI * 2,
        colorScale: layer === 0 ? 0.84 + rand() * 0.18 : layer === 1 ? 1.0 + rand() * 0.24 : 1.16 + rand() * 0.3,
        layer,
      });
    }
    return strands;
  }

  if (zone === 'eyebrows') {
    const curves: Vec3Point[][] = [];
    if (gnm.leftBrow.length >= 2) curves.push(gnm.leftBrow);
    if (gnm.rightBrow.length >= 2) curves.push(gnm.rightBrow);
    if (curves.length === 0) return strands;

    const countPerSide = Math.round(28 + density * 24);
    for (const curve of curves) {
      for (let i = 0; i < countPerSide; i++) {
        const t = i / Math.max(1, countPerSide - 1);
        const { point, tangent } = samplePolyline(curve, t);
        const norm = estimateOutwardNormal(point, faceRef, 0.22);
        const dir = new THREE.Vector3(tangent.x, tangent.y, tangent.z).normalize();
        const nd = dir.dot(norm);
        dir.addScaledVector(norm, -nd + 0.05).normalize();

        const root = new THREE.Vector3(
          point.x,
          point.y + (rand() - 0.5) * 0.012 * unitScale,
          point.z,
        ).addScaledVector(norm, 0.01 * unitScale);

        strands.push({
          root,
          normal: norm,
          dir,
          length: (0.045 + rand() * 0.02) * unitScale * Math.min(1.15, 0.72 + lenScale * 0.28),
          width: (0.028 + rand() * 0.012) * unitScale,
          curlFreq: 0.8,
          curlPhase: rand() * Math.PI * 2,
          colorScale: 0.95 + rand() * 0.25,
          layer: 1,
        });
      }
    }
    return strands;
  }

  if (zone === 'mustache') {
    const mc = gnm.mustacheCenter;
    const ml = gnm.mouthLeft;
    const mr = gnm.mouthRight;
    if (!mc && !ml && !mr) return strands;

    const pLeft = ml ?? { x: (mc?.x ?? 0) - 0.14 * unitScale, y: (mc?.y ?? 0) - 0.03 * unitScale, z: mc?.z ?? 0.4 };
    const pRight = mr ?? { x: (mc?.x ?? 0) + 0.14 * unitScale, y: (mc?.y ?? 0) - 0.03 * unitScale, z: mc?.z ?? 0.4 };
    const pMid = mc ?? {
      x: (pLeft.x + pRight.x) * 0.5,
      y: Math.max(pLeft.y, pRight.y) + 0.045 * unitScale,
      z: Math.max(pLeft.z, pRight.z) + 0.03 * unitScale,
    };

    // Anchor mustache strictly between mouthLeft, mustacheCenter, and mouthRight
    const count = Math.round(30 + density * 28);
    for (let i = 0; i < count; i++) {
      const t = (i + rand() * 0.35) / count;
      const omt = 1 - t;
      const pt: Vec3Point = {
        x: omt * omt * pLeft.x + 2 * omt * t * pMid.x + t * t * pRight.x,
        y: omt * omt * (pLeft.y + 0.02 * unitScale) + 2 * omt * t * pMid.y + t * t * (pRight.y + 0.02 * unitScale),
        z: omt * omt * pLeft.z + 2 * omt * t * pMid.z + t * t * pRight.z,
      };
      const norm = estimateOutwardNormal(pt, faceRef, 0.25);
      const sideSign = pt.x >= pMid.x ? 1 : -1;
      const dir = new THREE.Vector3(sideSign * 0.62, -0.76, 0.1).normalize();
      const nd = dir.dot(norm);
      dir.addScaledVector(norm, -nd + 0.08).normalize();

      strands.push({
        root: new THREE.Vector3(pt.x, pt.y + (rand() - 0.5) * 0.008 * unitScale, pt.z).addScaledVector(
          norm,
          0.01 * unitScale,
        ),
        normal: norm,
        dir,
        length: (0.042 + rand() * 0.02) * unitScale * (0.68 + lenScale * 0.34),
        width: (0.03 + rand() * 0.014) * unitScale,
        curlFreq: 1.05,
        curlPhase: rand() * Math.PI * 2,
        colorScale: 0.94 + rand() * 0.28,
        layer: 1,
      });
    }
    return strands;
  }

  // Beard or Stubble: strictly along jawContour and chin (never dropping onto neck/shoulders)
  const jawPts: Vec3Point[] =
    gnm.jawContour.length >= 2
      ? gnm.jawContour
      : gnm.chin
        ? [
            { x: gnm.chin.x - 0.22 * unitScale, y: gnm.chin.y + 0.12 * unitScale, z: gnm.chin.z - 0.06 * unitScale },
            gnm.chin,
            { x: gnm.chin.x + 0.22 * unitScale, y: gnm.chin.y + 0.12 * unitScale, z: gnm.chin.z - 0.06 * unitScale },
          ]
        : [];
  if (jawPts.length < 2) return strands;

  const isBeard = zone === 'beard';
  const minAllowedY = metrics.chinY - 0.015 * metrics.headHeight;
  const count = isBeard ? Math.round(140 + density * 150) : Math.round(120 + density * 130);

  for (let i = 0; i < count; i++) {
    const t = rand();
    const { point } = samplePolyline(jawPts, t);
    const upOffset = (isBeard ? 0.075 : 0.055) * unitScale * rand();
    const pt: Vec3Point = {
      x: point.x,
      y: Math.max(minAllowedY, point.y + upOffset),
      z: point.z,
    };
    const norm = estimateOutwardNormal(pt, faceRef, 0.18);
    const dir = new THREE.Vector3(norm.x * 0.12, -0.94, norm.z * 0.14).normalize();
    const nd = dir.dot(norm);
    dir.addScaledVector(norm, -nd + (isBeard ? 0.09 : 0.06)).normalize();

    strands.push({
      root: new THREE.Vector3(pt.x, pt.y, pt.z).addScaledVector(
        norm,
        (isBeard ? 0.011 : 0.008) * unitScale,
      ),
      normal: norm,
      dir,
      length: isBeard
        ? (0.085 + rand() * 0.075) * unitScale * Math.min(1.2, 0.72 + lenScale * 0.48)
        : (0.024 + rand() * 0.014) * unitScale * Math.max(0.75, lenScale * 0.62),
      width: (isBeard ? 0.062 + rand() * 0.032 : 0.028 + rand() * 0.014) * unitScale,
      curlFreq: isBeard ? 1.6 + rand() * 1.4 : 1.0,
      curlPhase: rand() * Math.PI * 2,
      colorScale: 0.92 + rand() * 0.28,
      layer: isBeard && rand() < 0.5 ? 0 : 1,
    });
  }

  return strands;
}

function generateZoneStrands(
  zone: HairZoneId,
  cfg: GroomingConfig,
  proportions: FaceProportions,
  anchors?: FaceFeatureAnchors | null,
  gnmAnchors?: GnmAnchors | null,
): StrandDef[] {
  if (gnmAnchors) {
    return generateGnmAnchoredStrands(zone, cfg, gnmAnchors);
  }
  const strands: StrandDef[] = [];
  const rand = seededRandom(
    zone === 'headHair' ? 101 : zone === 'eyebrows' ? 202 : zone === 'beard' ? 303 : zone === 'mustache' ? 404 : 505,
  );
  const density = cfg.density;
  const lenScale = cfg.length;
  const vol = cfg.volume;

  if (zone === 'headHair') {
    const count = Math.round(320 + density * 340);
    for (let i = 0; i < count; i++) {
      const u = rand();
      const v = rand();
      const phi = (u - 0.5) * Math.PI * 2;
      const absP = Math.abs(phi);

      const hairlineTheta =
        absP < 0.72
          ? 0.91 - (0.72 - absP) * 0.06
          : absP < 1.38
            ? 0.91 + (absP - 0.72) * 0.92
            : 1.52 + (absP - 1.38) * 0.34;

      // Distribute richly near hairline too so forehead transition is seamless & lush
      const theta = 0.04 + Math.pow(v, 0.72) * (hairlineTheta - 0.01);
      sampleHeadSurface(phi, theta, _pos, _norm, proportions);

      const layerRoll = rand();
      const layer: 0 | 1 | 2 = layerRoll < 0.40 ? 0 : layerRoll < 0.78 ? 1 : 2;
      const isTop = theta < 0.88;
      const dir = new THREE.Vector3();
      if (isTop) {
        const sideSign = phi > -0.25 ? 1 : -1;
        dir.set(sideSign * 0.34, 0.14 + vol * 0.08, -0.88 + (rand() - 0.5) * 0.18);
      } else {
        // Sides & nape hug tightly backward-downward along skull curvature
        dir.set(Math.sin(phi) * 0.14, -0.92, -0.34 - (absP / Math.PI) * 0.12);
      }
      // Project flow direction smoothly onto the scalp tangent plane with slight lift
      const nDot = dir.dot(_norm);
      dir.addScaledVector(_norm, -nDot + (isTop ? 0.16 : 0.08)).normalize();

      const lengthBase = isTop ? 0.28 + rand() * 0.18 : 0.22 + rand() * 0.16;
      const length = lengthBase * (layer === 0 ? 0.94 : layer === 2 ? 1.14 : 1.0) * lenScale;
      const width = (0.145 + rand() * 0.075) * (layer === 0 ? 1.18 : layer === 2 ? 0.84 : 1.0) * (0.8 + vol * 0.28);
      const lift = layer === 0 ? 0.008 : layer === 1 ? 0.016 : 0.026;

      strands.push({
        root: _pos.clone().addScaledVector(_norm, lift),
        normal: _norm.clone(),
        dir,
        length,
        width,
        curlFreq: 1.1 + rand() * 1.1,
        curlPhase: rand() * Math.PI * 2,
        colorScale: layer === 0 ? 0.84 + rand() * 0.18 : layer === 1 ? 1.0 + rand() * 0.24 : 1.16 + rand() * 0.30,
        layer,
      });
    }
  } else if (zone === 'eyebrows') {
    const countPerSide = Math.round(28 + density * 28);
    for (const side of [-1, 1]) {
      const browCurve = anchors ? (side === -1 ? anchors.leftBrow : anchors.rightBrow) : null;
      for (let i = 0; i < countPerSide; i++) {
        const t = i / Math.max(1, countPerSide - 1);
        let phi = side * (0.14 + t * 0.31);
        let theta = 1.295 - Math.sin(t * Math.PI) * 0.022 + (rand() - 0.5) * 0.014;

        if (browCurve && browCurve.length >= 2 && anchors) {
          const posF = t * (browCurve.length - 1);
          const idx0 = Math.floor(posF);
          const idx1 = Math.min(browCurve.length - 1, idx0 + 1);
          const frac = posF - idx0;
          const lm = {
            x: browCurve[idx0].x * (1 - frac) + browCurve[idx1].x * frac,
            y: browCurve[idx0].y * (1 - frac) + browCurve[idx1].y * frac,
          };
          const mapped = landmarkToHeadAngles(lm, anchors);
          phi = mapped.phi;
          theta = mapped.theta + (rand() - 0.5) * 0.012;
        }

        sampleHeadSurface(phi, theta, _pos, _norm, proportions);
        const dir = new THREE.Vector3(side * 0.94, 0.14 - t * 0.28, -0.06).normalize();
        const nd = dir.dot(_norm);
        dir.addScaledVector(_norm, -nd + 0.06).normalize();

        strands.push({
          root: _pos.clone().addScaledVector(_norm, 0.0065),
          normal: _norm.clone(),
          dir,
          length: (0.048 + rand() * 0.022) * Math.min(1.1, 0.72 + lenScale * 0.28),
          width: 0.032 + rand() * 0.014,
          curlFreq: 0.85,
          curlPhase: rand() * Math.PI * 2,
          colorScale: 0.95 + rand() * 0.28,
          layer: 1,
        });
      }
    }
  } else if (zone === 'mustache') {
    const count = Math.round(32 + density * 32);
    const lipArc = anchors?.upperLip;
    for (let i = 0; i < count; i++) {
      const t = (i + rand() * 0.4) / count;
      let phi = (t - 0.5) * 0.42;
      let theta = 1.915 + Math.abs(t - 0.5) * 0.09 + (rand() - 0.5) * 0.015;

      if (lipArc && lipArc.length >= 2 && anchors) {
        const posF = t * (lipArc.length - 1);
        const idx0 = Math.floor(posF);
        const idx1 = Math.min(lipArc.length - 1, idx0 + 1);
        const frac = posF - idx0;
        const lm = {
          x: lipArc[idx0].x * (1 - frac) + lipArc[idx1].x * frac,
          y: lipArc[idx0].y * (1 - frac) + lipArc[idx1].y * frac - 0.022,
        };
        const mapped = landmarkToHeadAngles(lm, anchors);
        phi = mapped.phi;
        theta = mapped.theta + (rand() - 0.5) * 0.012;
      }

      sampleHeadSurface(phi, theta, _pos, _norm, proportions);
      const sideSign = phi >= 0 ? 1 : -1;
      const dir = new THREE.Vector3(sideSign * 0.62, -0.76, 0.1).normalize();
      const nd = dir.dot(_norm);
      dir.addScaledVector(_norm, -nd + 0.08).normalize();

      strands.push({
        root: _pos.clone().addScaledVector(_norm, 0.0065),
        normal: _norm.clone(),
        dir,
        length: (0.044 + rand() * 0.022) * (0.68 + lenScale * 0.34),
        width: 0.032 + rand() * 0.014,
        curlFreq: 1.1,
        curlPhase: rand() * Math.PI * 2,
        colorScale: 0.94 + rand() * 0.28,
        layer: 1,
      });
    }
  } else if (zone === 'beard') {
    const count = Math.round(160 + density * 180);
    const jawArc = anchors?.jawline;
    for (let i = 0; i < count; i++) {
      const t = rand();
      let phi = (t - 0.5) * 1.76;
      const absP = Math.abs(phi);
      let theta = (absP < 0.35 ? 2.15 : 1.94 + absP * 0.12) + rand() * 0.32;

      if (jawArc && jawArc.length >= 3 && anchors) {
        const posF = t * (jawArc.length - 1);
        const idx0 = Math.floor(posF);
        const idx1 = Math.min(jawArc.length - 1, idx0 + 1);
        const frac = posF - idx0;
        const lm = {
          x: jawArc[idx0].x * (1 - frac) + jawArc[idx1].x * frac,
          y: jawArc[idx0].y * (1 - frac) + jawArc[idx1].y * frac - rand() * 0.06,
        };
        const mapped = landmarkToHeadAngles(lm, anchors);
        phi = mapped.phi;
        theta = mapped.theta + (rand() - 0.35) * 0.08;
      }

      sampleHeadSurface(phi, theta, _pos, _norm, proportions);
      const dir = new THREE.Vector3(_norm.x * 0.14, -0.95, _norm.z * 0.12).normalize();
      const nd = dir.dot(_norm);
      dir.addScaledVector(_norm, -nd + 0.10).normalize();

      strands.push({
        root: _pos.clone().addScaledVector(_norm, 0.0075),
        normal: _norm.clone(),
        dir,
        length: (0.11 + rand() * 0.10) * lenScale,
        width: (0.068 + rand() * 0.036) * (0.78 + vol * 0.28),
        curlFreq: 1.8 + rand() * 1.5,
        curlPhase: rand() * Math.PI * 2,
        colorScale: 0.92 + rand() * 0.30,
        layer: rand() < 0.5 ? 0 : 1,
      });
    }
  } else {
    // stubble: fine visible jawline wisps tightly hugging chin/cheeks
    const count = Math.round(140 + density * 150);
    const jawArc = anchors?.jawline;
    for (let i = 0; i < count; i++) {
      const t = rand();
      let phi = (t - 0.5) * 1.68;
      const absP = Math.abs(phi);
      let theta = (absP < 0.24 ? 1.98 : 1.96 + (absP - 0.24) * 0.1) + rand() * 0.36;

      if (jawArc && jawArc.length >= 3 && anchors) {
        const posF = t * (jawArc.length - 1);
        const idx0 = Math.floor(posF);
        const idx1 = Math.min(jawArc.length - 1, idx0 + 1);
        const frac = posF - idx0;
        const lm = {
          x: jawArc[idx0].x * (1 - frac) + jawArc[idx1].x * frac,
          y: jawArc[idx0].y * (1 - frac) + jawArc[idx1].y * frac - rand() * 0.075,
        };
        const mapped = landmarkToHeadAngles(lm, anchors);
        phi = mapped.phi;
        theta = mapped.theta + (rand() - 0.45) * 0.05;
      }
      if (Math.abs(phi) < 0.21 && theta > 1.95 && theta < 2.13) continue;

      sampleHeadSurface(phi, theta, _pos, _norm, proportions);
      const dir = new THREE.Vector3(_norm.x * 0.12, -0.9, _norm.z * 0.14).normalize();
      const nd = dir.dot(_norm);
      dir.addScaledVector(_norm, -nd + 0.06).normalize();

      strands.push({
        root: _pos.clone().addScaledVector(_norm, 0.0055),
        normal: _norm.clone(),
        dir,
        length: (0.028 + rand() * 0.016) * Math.max(0.75, lenScale * 0.62),
        width: 0.032 + rand() * 0.016,
        curlFreq: 1.0,
        curlPhase: rand() * Math.PI * 2,
        colorScale: 0.90 + rand() * 0.24,
        layer: 0,
      });
    }
  }

  return strands;
}

const _pos = new THREE.Vector3();
const _norm = new THREE.Vector3();
const _side = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _p = new THREE.Vector3();

function buildHairCardGeometry(strands: StrandDef[], cfg: GroomingConfig): THREE.BufferGeometry {
  const segs = 5;
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const rootWeights: number[] = [];
  const indices: number[] = [];

  const baseColor = new THREE.Color(cfg.color);
  const c = new THREE.Color();
  const curlAmp = cfg.curl * 0.032;
  const puff = 0.012 + cfg.volume * 0.032;

  let vOffset = 0;
  for (const s of strands) {
    _side.crossVectors(s.dir, s.normal);
    if (_side.lengthSq() < 1e-4) _side.crossVectors(s.dir, _up);
    _side.normalize();

    for (let k = 0; k <= segs; k++) {
      const t = k / segs;
      const arc = Math.sin(t * Math.PI);
      const wave = Math.sin(t * Math.PI * s.curlFreq + s.curlPhase) * curlAmp * t;
      // Gently widen slightly in mid-shaft then taper subtly at tip (card alpha feathering finishes the wispy tip)
      const widthEnv = 0.92 + Math.sin(t * Math.PI) * 0.2 - t * 0.25;
      const halfW = s.width * 0.5 * widthEnv;

      _p.copy(s.root)
        .addScaledVector(s.dir, s.length * t)
        .addScaledVector(s.normal, arc * puff)
        .addScaledVector(_side, wave);
      _p.y -= t * t * s.length * 0.14;

      // Gentle root-to-tip shading without crushing dark hair to black
      const rootTint = 0.88 + Math.sin(t * Math.PI * 0.85) * 0.3;
      c.copy(baseColor).multiplyScalar(s.colorScale * rootTint);

      positions.push(
        _p.x - _side.x * halfW,
        _p.y - _side.y * halfW,
        _p.z - _side.z * halfW,
        _p.x + _side.x * halfW,
        _p.y + _side.y * halfW,
        _p.z + _side.z * halfW,
      );
      // CanvasTexture flipY=true: v=0 is bottom (root), v=1 is top (wispy tip)
      uvs.push(0, t, 1, t);
      colors.push(c.r, c.g, c.b, c.r, c.g, c.b);
      rootWeights.push(t, t);
    }

    for (let k = 0; k < segs; k++) {
      const a = vOffset + k * 2;
      const b = a + 1;
      const d = a + 2;
      const e = a + 3;
      indices.push(a, d, b);
      indices.push(b, d, e);
    }
    vOffset += (segs + 1) * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('aRootWeight', new THREE.Float32BufferAttribute(rootWeights, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildStrandLinesGeometry(strands: StrandDef[], cfg: GroomingConfig): THREE.BufferGeometry {
  const segs = 5;
  const positions: number[] = [];
  const colors: number[] = [];
  const rootWeights: number[] = [];

  const baseColor = new THREE.Color(cfg.color);
  const c0 = new THREE.Color();
  const c1 = new THREE.Color();
  const curlAmp = cfg.curl * 0.05;
  const puff = 0.01 + cfg.volume * 0.04;
  const pPrev = new THREE.Vector3();

  for (const s of strands) {
    _side.crossVectors(s.dir, s.normal);
    if (_side.lengthSq() < 1e-4) _side.crossVectors(s.dir, _up);
    _side.normalize();

    for (let f = -1; f <= 1; f++) {
      const spread = f * s.width * 0.25;
      for (let k = 0; k < segs; k++) {
        const t0 = k / segs;
        const t1 = (k + 1) / segs;
        const w0 = Math.sin(t0 * Math.PI * s.curlFreq + s.curlPhase + f * 0.5) * curlAmp * t0;
        const w1 = Math.sin(t1 * Math.PI * s.curlFreq + s.curlPhase + f * 0.5) * curlAmp * t1;

        pPrev
          .copy(s.root)
          .addScaledVector(s.dir, s.length * t0)
          .addScaledVector(s.normal, Math.sin(t0 * Math.PI) * puff)
          .addScaledVector(_side, spread + w0);
        pPrev.y -= t0 * t0 * s.length * 0.2;

        _p.copy(s.root)
          .addScaledVector(s.dir, s.length * t1)
          .addScaledVector(s.normal, Math.sin(t1 * Math.PI) * puff)
          .addScaledVector(_side, spread * (1 + t1 * 0.15) + w1);
        _p.y -= t1 * t1 * s.length * 0.2;

        c0.copy(baseColor).multiplyScalar(s.colorScale * (0.66 + t0 * 0.5));
        c1.copy(baseColor).multiplyScalar(s.colorScale * (0.66 + t1 * 0.5));

        positions.push(pPrev.x, pPrev.y, pPrev.z, _p.x, _p.y, _p.z);
        colors.push(c0.r, c0.g, c0.b, c1.r, c1.g, c1.b);
        rootWeights.push(t0, t1);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('aRootWeight', new THREE.Float32BufferAttribute(rootWeights, 1));
  return geo;
}

function buildTubeStrandsGeometry(strands: StrandDef[], cfg: GroomingConfig): THREE.BufferGeometry {
  const segs = 4;
  const sides = 4;
  const positions: number[] = [];
  const colors: number[] = [];
  const rootWeights: number[] = [];
  const indices: number[] = [];

  const baseColor = new THREE.Color(cfg.color);
  const c = new THREE.Color();
  const curlAmp = cfg.curl * 0.045;
  const puff = 0.012 + cfg.volume * 0.04;
  const ringUp = new THREE.Vector3();

  let vOffset = 0;
  for (const s of strands) {
    _side.crossVectors(s.dir, s.normal);
    if (_side.lengthSq() < 1e-4) _side.crossVectors(s.dir, _up);
    _side.normalize();
    ringUp.crossVectors(_side, s.dir).normalize();

    for (let k = 0; k <= segs; k++) {
      const t = k / segs;
      const radius = Math.max(0.0018, s.width * 0.16 * (1 - t * 0.8));
      const wave = Math.sin(t * Math.PI * s.curlFreq + s.curlPhase) * curlAmp * t;

      _p.copy(s.root)
        .addScaledVector(s.dir, s.length * t)
        .addScaledVector(s.normal, Math.sin(t * Math.PI) * puff)
        .addScaledVector(_side, wave);
      _p.y -= t * t * s.length * 0.18;

      c.copy(baseColor).multiplyScalar(s.colorScale * (0.72 + t * 0.45));

      for (let j = 0; j < sides; j++) {
        const a = (j / sides) * Math.PI * 2;
        const cosA = Math.cos(a);
        const sinA = Math.sin(a);
        positions.push(
          _p.x + (_side.x * cosA + ringUp.x * sinA) * radius,
          _p.y + (_side.y * cosA + ringUp.y * sinA) * radius,
          _p.z + (_side.z * cosA + ringUp.z * sinA) * radius,
        );
        colors.push(c.r, c.g, c.b);
        rootWeights.push(t);
      }
    }

    for (let k = 0; k < segs; k++) {
      const ringA = vOffset + k * sides;
      const ringB = ringA + sides;
      for (let j = 0; j < sides; j++) {
        const jNext = (j + 1) % sides;
        indices.push(ringA + j, ringB + j, ringA + jNext);
        indices.push(ringA + jNext, ringB + j, ringB + jNext);
      }
    }
    vOffset += (segs + 1) * sides;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('aRootWeight', new THREE.Float32BufferAttribute(rootWeights, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildHairZoneObject(
  zone: HairZoneId,
  cfg: GroomingConfig,
  style: HairStyleType,
  proportions: FaceProportions = DEFAULT_FACE_PROPORTIONS,
  anchors?: FaceFeatureAnchors | null,
  gnmAnchors?: GnmAnchors | null,
): THREE.Object3D | null {
  if (!cfg.zones[zone]) return null;
  const strands = generateZoneStrands(zone, cfg, proportions, anchors, gnmAnchors);
  if (strands.length === 0) return null;

  if (style === 'strands') {
    const geo = buildStrandLinesGeometry(strands, cfg);
    const mat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: zone === 'stubble' ? 0.42 : zone === 'eyebrows' ? 0.72 : 0.9,
    });
    const lines = new THREE.LineSegments(geo, mat);
    lines.name = `Mesh2Hair_${zone}`;
    return lines;
  }

  if (style === 'tubes') {
    const geo = buildTubeStrandsGeometry(strands, cfg);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: zone === 'stubble' ? 0.72 : 0.48,
      metalness: 0.08,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `Mesh2Hair_${zone}`;
    mesh.castShadow = zone === 'headHair' || zone === 'beard';
    mesh.receiveShadow = true;
    return mesh;
  }

  // Default upgraded mode: Layered alpha-feathered hair cards!
  const textures = getSharedHairTextures();
  const group = new THREE.Group();
  group.name = `Mesh2Hair_${zone}`;

  if (zone === 'headHair') {
    // 1. Subtle soft feathered scalp base cap underneath hair cards
    const capGeo = gnmAnchors
      ? buildGnmScalpCapGeometry(gnmAnchors)
      : buildScalpCapGeometry(proportions);
    const capMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(cfg.color).multiplyScalar(0.84),
      alphaMap: textures.scalpAlpha,
      transparent: true,
      alphaTest: 0.08,
      depthWrite: false,
      roughness: 0.68,
      metalness: 0.06,
      side: THREE.DoubleSide,
    });
    const capMesh = new THREE.Mesh(capGeo, capMat);
    capMesh.name = 'Scalp_Base_Cap';
    capMesh.renderOrder = 2;
    group.add(capMesh);

    // 2. Three back-to-front sorted hair card passes for soft volumetric depth
    const layers: Array<0 | 1 | 2> = [0, 1, 2];
    for (const layerIdx of layers) {
      const layerStrands = strands.filter((s) => s.layer === layerIdx);
      if (layerStrands.length === 0) continue;
      const geo = buildHairCardGeometry(layerStrands, cfg);
      const mat = new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        map: textures.headColor,
        alphaMap: textures.headAlpha,
        alphaTest: 0.14,
        transparent: true,
        opacity: layerIdx === 0 ? 0.98 : layerIdx === 1 ? 0.94 : 0.82,
        vertexColors: true,
        roughness: layerIdx === 2 ? 0.34 : 0.46,
        metalness: 0.06,
        sheen: 0.48,
        sheenRoughness: 0.42,
        sheenColor: new THREE.Color(cfg.color).offsetHSL(0.02, 0.08, 0.34),
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = `HairCards_Layer_${layerIdx}`;
      mesh.renderOrder = 3 + layerIdx;
      group.add(mesh);
    }
    return group;
  }

  // Facial zones: Eyebrows, Mustache, Beard, Stubble using fine wispy stroke cards
  const geo = buildHairCardGeometry(strands, cfg);
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: textures.facialColor,
    alphaMap: textures.facialAlpha,
    alphaTest: 0.12,
    transparent: true,
    opacity:
      zone === 'stubble'
        ? 0.56
        : zone === 'eyebrows'
          ? 0.82
          : zone === 'mustache'
            ? 0.84
            : 0.94,
    vertexColors: true,
    roughness: 0.52,
    metalness: 0.05,
    sheen: 0.28,
    sheenRoughness: 0.52,
    sheenColor: new THREE.Color(cfg.color).offsetHSL(0.02, 0.06, 0.28),
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `FacialHairCards_${zone}`;
  mesh.renderOrder = 6;
  group.add(mesh);
  return group;
}

/**
 * Disposes ONLY geometries and per-instance materials inside a hair group
 * (preserves shared cached procedural hair textures for instant slider rebuilds).
 */
export function disposeHairGroup(group: THREE.Group): void {
  const sharedTex = new Set<THREE.Texture>(
    cachedHairTextures
      ? [
          cachedHairTextures.headColor,
          cachedHairTextures.headAlpha,
          cachedHairTextures.facialColor,
          cachedHairTextures.facialAlpha,
          cachedHairTextures.scalpAlpha,
        ]
      : [],
  );

  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    child.traverse((obj) => {
      if ((obj as THREE.Mesh).geometry) {
        (obj as THREE.Mesh).geometry.dispose();
      }
      const mat = (obj as THREE.Mesh).material;
      const disposeMat = (m: THREE.Material) => {
        const std = m as THREE.MeshStandardMaterial;
        if (std.map && !sharedTex.has(std.map)) std.map.dispose();
        if (std.alphaMap && !sharedTex.has(std.alphaMap)) std.alphaMap.dispose();
        m.dispose();
      };
      if (Array.isArray(mat)) mat.forEach(disposeMat);
      else if (mat) disposeMat(mat);
    });
  }
}

export function disposeSharedHairTextures(): void {
  if (!cachedHairTextures) return;
  cachedHairTextures.headColor.dispose();
  cachedHairTextures.headAlpha.dispose();
  cachedHairTextures.facialColor.dispose();
  cachedHairTextures.facialAlpha.dispose();
  cachedHairTextures.scalpAlpha.dispose();
  cachedHairTextures = null;
}

/**
 * Applies interactive sculpting brush deformation to all hair card/strand/tube geometries,
 * pinning hair roots (aRootWeight === 0) flush to the scalp while smoothly moving mid/tip vertices.
 */
export function applyBrushDeformToHairGroup(
  hairGroup: THREE.Group,
  worldHitPoint: THREE.Vector3,
  brushMode: BrushMode,
  radius: number,
  strength = 0.032,
): boolean {
  if (brushMode === 'none') return false;
  const localHit = hairGroup.worldToLocal(worldHitPoint.clone());
  let modified = false;

  hairGroup.traverse((obj) => {
    const geom = (obj as THREE.Mesh | THREE.LineSegments).geometry;
    if (!geom) return;
    const posAttr = geom.getAttribute('position') as THREE.BufferAttribute | undefined;
    const rootAttr = geom.getAttribute('aRootWeight') as THREE.BufferAttribute | undefined;
    const normAttr = geom.getAttribute('normal') as THREE.BufferAttribute | undefined;
    if (!posAttr || !rootAttr) return;

    let meshChanged = false;
    for (let i = 0; i < posAttr.count; i++) {
      const rootWeight = rootAttr.getX(i);
      if (rootWeight < 0.08) continue;

      const vx = posAttr.getX(i);
      const vy = posAttr.getY(i);
      const vz = posAttr.getZ(i);
      const dist = Math.hypot(vx - localHit.x, vy - localHit.y, vz - localHit.z);
      if (dist >= radius) continue;

      const falloff = computeBrushFalloff(dist, radius) * rootWeight;
      if (falloff <= 0.001) continue;

      let nx = 0;
      let ny = 0;
      let nz = 0;
      if (normAttr) {
        nx = normAttr.getX(i);
        ny = normAttr.getY(i);
        nz = normAttr.getZ(i);
      } else {
        const len = Math.hypot(vx, vy, vz) || 1;
        nx = vx / len;
        ny = vy / len;
        nz = vz / len;
      }

      const [dx, dy, dz] = computeBrushDisplacement(
        brushMode,
        vx,
        vy,
        vz,
        nx,
        ny,
        nz,
        localHit.x,
        localHit.y,
        localHit.z,
        strength,
        falloff,
      );
      posAttr.setXYZ(i, vx + dx, vy + dy, vz + dz);
      meshChanged = true;
    }

    if (meshChanged) {
      posAttr.needsUpdate = true;
      if ((obj as THREE.Mesh).isMesh) {
        geom.computeVertexNormals();
      }
      modified = true;
    }
  });

  return modified;
}
