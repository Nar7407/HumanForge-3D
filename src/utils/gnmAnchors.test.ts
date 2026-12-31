import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeGnmHeadMetrics,
  parseGnmAnchorsHeader,
  samplePolyline,
  transformAnchorPoint,
  transformGnmAnchors,
} from './gnmAnchors';

test('parseGnmAnchorsHeader parses tuple and object formats and rejects invalid JSON', () => {
  assert.equal(parseGnmAnchorsHeader(null), null);
  assert.equal(parseGnmAnchorsHeader('not-json'), null);
  assert.equal(parseGnmAnchorsHeader('{}'), null);

  const raw = JSON.stringify({
    rightBrow: [[0.02, 0.04, 0.09], [0.05, 0.045, 0.08]],
    leftBrow: [{ x: -0.02, y: 0.04, z: 0.09 }, { x: -0.05, y: 0.045, z: 0.08 }],
    mustacheCenter: [0, -0.02, 0.1],
    mouthLeft: [-0.025, -0.03, 0.09],
    mouthRight: [0.025, -0.03, 0.09],
    chin: [0, -0.09, 0.08],
    jawContour: [[-0.06, -0.04, 0.04], [0, -0.09, 0.08], [0.06, -0.04, 0.04]],
    scalpTop: [0, 0.14, 0.0],
    bboxMin: [-0.09, -0.12, -0.1],
    bboxMax: [0.09, 0.14, 0.11],
  });

  const parsed = parseGnmAnchorsHeader(raw);
  assert.ok(parsed);
  assert.equal(parsed.rightBrow.length, 2);
  assert.equal(parsed.leftBrow[0].x, -0.02);
  assert.deepEqual(parsed.mustacheCenter, { x: 0, y: -0.02, z: 0.1 });
  assert.deepEqual(parsed.chin, { x: 0, y: -0.09, z: 0.08 });

  // URL-encoded header support
  const encoded = encodeURIComponent(raw);
  assert.ok(parseGnmAnchorsHeader(encoded));
});

test('transformAnchorPoint and transformGnmAnchors apply identical Box3 scale and offset', () => {
  const tx = { center: { x: 0, y: 0.01, z: 0.005 }, scale: 7.5, yOffset: -0.12 };
  const p = transformAnchorPoint({ x: 0.02, y: 0.05, z: 0.025 }, tx);
  assert.ok(Math.abs(p.x - 0.15) < 1e-6);
  assert.ok(Math.abs(p.y - 0.18) < 1e-6);
  assert.ok(Math.abs(p.z - 0.15) < 1e-6);

  const raw = parseGnmAnchorsHeader(
    JSON.stringify({
      chin: [0, -0.09, 0.08],
      scalpTop: [0, 0.14, 0.0],
      jawContour: [[-0.06, -0.04, 0.04], [0.06, -0.04, 0.04]],
    }),
  )!;
  const transformed = transformGnmAnchors(raw, tx);
  assert.ok(transformed.chin && transformed.scalpTop);
  assert.ok(transformed.scalpTop.y > transformed.chin.y);
  assert.equal(transformed.jawContour.length, 2);
});

test('samplePolyline interpolates endpoints and midpoint tangent accurately', () => {
  const pts = [
    { x: -1, y: 0, z: 0 },
    { x: 1, y: 0, z: 0 },
  ];
  const mid = samplePolyline(pts, 0.5);
  assert.ok(Math.abs(mid.point.x) < 1e-6);
  assert.ok(Math.abs(mid.tangent.x - 1) < 1e-6);
});

test('computeGnmHeadMetrics keeps hairline strictly above browTopY', () => {
  const raw = parseGnmAnchorsHeader(
    JSON.stringify({
      leftBrow: [[-0.25, 0.25, 0.45], [-0.08, 0.28, 0.48]],
      rightBrow: [[0.08, 0.28, 0.48], [0.25, 0.25, 0.45]],
      chin: [0, -0.58, 0.4],
      jawContour: [[-0.45, -0.25, 0.2], [0, -0.58, 0.4], [0.45, -0.25, 0.2]],
      scalpTop: [0, 0.85, 0.0],
      bboxMin: [-0.6, -0.8, -0.6],
      bboxMax: [0.6, 0.85, 0.55],
    }),
  )!;

  const metrics = computeGnmHeadMetrics(raw);
  assert.ok(metrics.hairlineY > metrics.browTopY, 'hairline must stay above brows');
  assert.ok(metrics.scalpTopY > metrics.hairlineY, 'scalpTop must be above hairline');
  assert.ok(metrics.radiusX >= 0.6, 'radiusX must cover full cranial bbox width');
  assert.ok(metrics.radiusZ >= 0.56, 'radiusZ must cover full cranial bbox depth');
  assert.ok(Math.abs(metrics.center.z - -0.0175) < 0.02, 'center.z must stay aligned with bbox center');
});
