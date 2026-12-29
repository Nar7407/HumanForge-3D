import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FACE_PROPORTIONS,
  buildOverlayFromMediaPipe,
  computeLandmarkWarpOffset,
  createDefaultAnchors,
  evaluateTZoneRoughness,
  extractFaceAnalysisFromMediaPipe,
  heightFieldToNormalRgba,
  landmarkToHeadAngles,
  type NormalizedLandmark3D,
} from './faceFitMath';

function makeSyntheticMediaPipe478(): NormalizedLandmark3D[] {
  const pts: NormalizedLandmark3D[] = Array.from({ length: 478 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
  }));
  pts[10] = { x: 0.5, y: 0.22, z: -0.02 }; // forehead
  pts[152] = { x: 0.5, y: 0.76, z: -0.01 }; // chin
  pts[234] = { x: 0.28, y: 0.48, z: -0.14 }; // left cheek
  pts[454] = { x: 0.72, y: 0.48, z: -0.14 }; // right cheek
  pts[172] = { x: 0.34, y: 0.66, z: -0.08 }; // left jaw
  pts[397] = { x: 0.66, y: 0.66, z: -0.08 }; // right jaw
  pts[1] = { x: 0.5, y: 0.55, z: 0.08 }; // nose tip
  pts[129] = { x: 0.44, y: 0.56, z: 0.01 };
  pts[358] = { x: 0.56, y: 0.56, z: 0.01 };
  pts[33] = { x: 0.36, y: 0.43, z: -0.01 };
  pts[133] = { x: 0.44, y: 0.43, z: -0.01 };
  pts[159] = { x: 0.40, y: 0.415, z: 0 };
  pts[145] = { x: 0.40, y: 0.445, z: 0 };
  pts[468] = { x: 0.40, y: 0.43, z: 0 }; // left iris
  pts[362] = { x: 0.56, y: 0.43, z: -0.01 };
  pts[263] = { x: 0.64, y: 0.43, z: -0.01 };
  pts[386] = { x: 0.60, y: 0.415, z: 0 };
  pts[374] = { x: 0.60, y: 0.445, z: 0 };
  pts[473] = { x: 0.60, y: 0.43, z: 0 }; // right iris
  pts[61] = { x: 0.42, y: 0.64, z: 0 };
  pts[291] = { x: 0.58, y: 0.64, z: 0 };
  pts[13] = { x: 0.5, y: 0.635, z: 0.02 };
  pts[14] = { x: 0.5, y: 0.645, z: 0.02 };
  pts[105] = { x: 0.39, y: 0.37, z: 0.01 };
  pts[334] = { x: 0.61, y: 0.37, z: 0.01 };
  return pts;
}

test('extractFaceAnalysisFromMediaPipe extracts bounded proportions and iris-centered anchors', () => {
  const lms = makeSyntheticMediaPipe478();
  const { proportions, anchors } = extractFaceAnalysisFromMediaPipe(lms, 600, 800);
  assert.ok(Math.abs(anchors.eyeMidX - 0.5) < 0.001);
  assert.ok(Math.abs(anchors.leftEyeX - 0.4) < 0.001);
  assert.ok(Math.abs(anchors.rightEyeX - 0.6) < 0.001);
  for (const val of Object.values(proportions)) {
    assert.ok(val >= 0.75 && val <= 1.3, `proportion out of safe range: ${val}`);
  }
});

test('computeLandmarkWarpOffset returns zero for default proportions and widens jaw smoothly', () => {
  assert.deepEqual(computeLandmarkWarpOffset(0.6, 2.1, DEFAULT_FACE_PROPORTIONS), [0, 0, 0]);
  const wide = { ...DEFAULT_FACE_PROPORTIONS, jawWidthScale: 1.2 };
  const [dxR] = computeLandmarkWarpOffset(0.65, 2.16, wide);
  const [dxL] = computeLandmarkWarpOffset(-0.65, 2.16, wide);
  assert.ok(dxR > 0, 'right jaw should expand +X');
  assert.ok(dxL < 0, 'left jaw should expand -X');
  const [dxBack] = computeLandmarkWarpOffset(Math.PI, 2.16, wide);
  assert.ok(Math.abs(dxBack) < 0.001, 'back of skull stays unwarped');
});

test('landmarkToHeadAngles maps detected eyes symmetrically around phi = 0', () => {
  const anchors = createDefaultAnchors();
  const l = landmarkToHeadAngles({ x: anchors.leftEyeX, y: anchors.leftEyeY }, anchors);
  const r = landmarkToHeadAngles({ x: anchors.rightEyeX, y: anchors.rightEyeY }, anchors);
  assert.ok(Math.abs(l.phi + r.phi) < 0.01);
  assert.ok(l.phi < -0.2 && r.phi > 0.2);
  assert.ok(Math.abs(l.theta - 1.445) < 0.05);
});

test('evaluateTZoneRoughness is shinier on nose/lips than matte cheeks/neck', () => {
  const noseRough = evaluateTZoneRoughness(0.5, 1 - 1.72 / Math.PI);
  const lipsRough = evaluateTZoneRoughness(0.5, 1 - 2.025 / Math.PI);
  const cheekRough = evaluateTZoneRoughness(0.5 + 0.65 / (Math.PI * 2), 1 - 1.85 / Math.PI);
  const backRough = evaluateTZoneRoughness(0.05, 0.5);
  assert.ok(noseRough < cheekRough, 'nose tip should be shinier than cheeks');
  assert.ok(lipsRough < cheekRough, 'lips should be shinier than cheeks');
  assert.ok(backRough >= 0.7, 'back of skull should remain matte');
});

test('heightFieldToNormalRgba encodes flat surface as neutral (128,128,255) tangent normal', () => {
  const flat = new Float32Array(16).fill(0.5);
  const rgba = heightFieldToNormalRgba(flat, 4, 4, 2.0);
  assert.equal(rgba.length, 4 * 4 * 4);
  assert.equal(rgba[0], 128);
  assert.equal(rgba[1], 128);
  assert.equal(rgba[2], 255);
  assert.equal(rgba[3], 255);
});

test('buildOverlayFromMediaPipe generates connected facial topology overlay', () => {
  const lms = makeSyntheticMediaPipe478();
  const overlay = buildOverlayFromMediaPipe(lms);
  assert.ok(overlay.points.length >= 40);
  assert.ok(overlay.edges.length >= 45);
});
