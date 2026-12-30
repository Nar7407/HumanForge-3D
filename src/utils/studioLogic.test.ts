import test from 'node:test';
import assert from 'node:assert/strict';
import {
  averageRegionColor,
  buildBackendFetchInit,
  buildBackendHeaders,
  computeBrushDisplacement,
  computeBrushFalloff,
  formatBytes,
  formatPolyCount,
  generateGlrLandmarkMesh,
  isValidGlbBuffer,
  normalizeBackendUrl,
  parseErrorDetail,
  parseHealthResponse,
  rgbToHex,
  validateBackendUrl,
} from './studioLogic';

test('generateGlrLandmarkMesh produces valid normalized landmarks and edges', () => {
  const mesh = generateGlrLandmarkMesh(0.5, 0.46, 1.0);
  assert.ok(mesh.points.length >= 50, 'should produce dense facial landmarks');
  assert.ok(mesh.edges.length >= 60, 'should connect facial topology edges');
  for (const pt of mesh.points) {
    assert.ok(pt.x >= 0 && pt.x <= 1, 'x should be normalized');
    assert.ok(pt.y >= 0 && pt.y <= 1, 'y should be normalized');
  }
  for (const edge of mesh.edges) {
    assert.ok(edge.a >= 0 && edge.a < mesh.points.length);
    assert.ok(edge.b >= 0 && edge.b < mesh.points.length);
  }
});

test('computeBrushFalloff clamps smoothly from 1 at center to 0 outside radius', () => {
  assert.equal(computeBrushFalloff(0, 0.3), 1);
  assert.equal(computeBrushFalloff(0.3, 0.3), 0);
  assert.equal(computeBrushFalloff(0.5, 0.3), 0);
  const mid = computeBrushFalloff(0.15, 0.3);
  assert.ok(mid > 0.4 && mid < 0.6);
});

test('computeBrushDisplacement handles grow, shrink, pinch, puff, and none', () => {
  assert.deepEqual(
    computeBrushDisplacement('none', 0, 0, 0, 0, 1, 0, 0, 0, 0, 0.1, 1),
    [0, 0, 0],
  );
  const grow = computeBrushDisplacement('grow', 0, 0, 0, 0, 1, 0, 0, 0, 0, 0.1, 1);
  assert.ok(grow[1] > 0);
  const shrink = computeBrushDisplacement('shrink', 0, 0, 0, 0, 1, 0, 0, 0, 0, 0.1, 1);
  assert.ok(shrink[1] < 0);
  const pinch = computeBrushDisplacement('pinch', 1, 0, 0, 0, 1, 0, 0, 0, 0, 0.1, 1);
  assert.ok(pinch[0] < 0, 'pinch pulls toward hit point');
  const puff = computeBrushDisplacement('puff', 1, 0, 0, 0, 1, 0, 0, 0, 0, 0.1, 1);
  assert.ok(puff[0] > 0 && puff[1] > 0, 'puff expands away from center and along normal');
});

test('normalizeBackendUrl and validateBackendUrl upgrade http to https and strip /health + trailing slashes', () => {
  assert.equal(normalizeBackendUrl('  https://xxxx.trycloudflare.com///  '), 'https://xxxx.trycloudflare.com');
  assert.equal(normalizeBackendUrl('  http://demo.a.free.pinggy.link/health///  '), 'https://demo.a.free.pinggy.link');
  assert.equal(normalizeBackendUrl('HTTP://demo.ngrok-free.app/HEALTH/'), 'https://demo.ngrok-free.app');
  assert.equal(validateBackendUrl('').valid, false);
  assert.equal(validateBackendUrl('ftp://host.local').valid, false);
  assert.equal(validateBackendUrl('not-a-url').valid, false);
  const good = validateBackendUrl('http://abcd.a.pinggy.link/health///');
  assert.equal(good.valid, true);
  assert.equal(good.normalized, 'https://abcd.a.pinggy.link');
});

test('buildBackendHeaders and buildBackendFetchInit enforce CORS options and Pinggy/ngrok headers', () => {
  const pinggyInit = buildBackendFetchInit('https://abcd.a.free.pinggy.link/health', { method: 'GET' });
  assert.equal(pinggyInit.mode, 'cors');
  assert.equal(pinggyInit.credentials, 'omit');
  assert.deepEqual(pinggyInit.headers, { 'X-Pinggy-No-Screen': '1' });

  const ngrokHeaders = buildBackendHeaders('https://abc123.ngrok-free.app/api/reconstruct', {
    Accept: 'model/gltf-binary',
  });
  assert.deepEqual(ngrokHeaders, {
    Accept: 'model/gltf-binary',
    'ngrok-skip-browser-warning': 'true',
  });

  const plainInit = buildBackendFetchInit('https://xxxx.trycloudflare.com', { method: 'POST' });
  assert.equal(plainInit.mode, 'cors');
  assert.equal(plainInit.credentials, 'omit');
  assert.deepEqual(plainInit.headers, {});
});

test('parseHealthResponse validates ok status and handles tunnel offline errors', () => {
  const ok = parseHealthResponse(200, { status: 'ok' });
  assert.equal(ok.ok, true);
  assert.equal(ok.label, 'Connected (GNM v4 + GLR v4)');

  const badBody = parseHealthResponse(200, { status: 'starting' });
  assert.equal(badBody.ok, false);
  assert.ok(badBody.error?.includes('status'));

  const tunnelDown = parseHealthResponse(530, null);
  assert.equal(tunnelDown.ok, false);
  assert.ok(tunnelDown.error?.includes('530'));

  const badGateway = parseHealthResponse(502, null);
  assert.equal(badGateway.ok, false);
  assert.ok(badGateway.error?.includes('Tunnel offline'));
});

test('parseErrorDetail extracts FastAPI detail messages and falls back cleanly', () => {
  assert.equal(
    parseErrorDetail(400, JSON.stringify({ detail: 'No face detected in uploaded photo.' })),
    'No face detected in uploaded photo.',
  );
  assert.equal(
    parseErrorDetail(422, JSON.stringify({ detail: [{ msg: 'Field required: file' }] })),
    'Field required: file',
  );
  assert.equal(
    parseErrorDetail(500, JSON.stringify({ message: 'CUDA out of memory' })),
    'CUDA out of memory',
  );
  assert.ok(parseErrorDetail(530, '<html>error</html>').includes('530'));
  assert.ok(parseErrorDetail(500, 'Internal error').includes('500'));
});

test('isValidGlbBuffer verifies glTF binary magic header and minimum length', () => {
  const valid = new ArrayBuffer(12);
  const view = new DataView(valid);
  view.setUint32(0, 0x46546c67, true); // "glTF"
  assert.equal(isValidGlbBuffer(valid), true);

  const html = new TextEncoder().encode('<!doctype html>').buffer;
  assert.equal(isValidGlbBuffer(html), false);

  const tooShort = new ArrayBuffer(8);
  assert.equal(isValidGlbBuffer(tooShort), false);
});

test('formatPolyCount and formatBytes format numbers cleanly', () => {
  assert.equal(formatPolyCount(0), '0');
  assert.equal(formatPolyCount(4520), '4,520');
  assert.equal(formatPolyCount(28400), '28.4k');
  assert.equal(formatPolyCount(1450000), '1.45M');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(2 * 1024 * 1024), '2.00 MB');
});

test('rgbToHex and averageRegionColor compute accurate hex colors', () => {
  assert.equal(rgbToHex(45, 35, 28), '#2d231c');
  // 2x2 solid image RGBA (#804020)
  const px = new Uint8ClampedArray([
    128, 64, 32, 255,
    128, 64, 32, 255,
    128, 64, 32, 255,
    128, 64, 32, 255,
  ]);
  assert.equal(averageRegionColor(px, 2, 2, 0, 0, 1, 1), '#804020');
});
