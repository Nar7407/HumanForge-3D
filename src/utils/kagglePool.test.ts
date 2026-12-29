import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createKaggleAccount,
  formatElapsedTime,
  isTunnelFailureStatus,
  parseWorkerStartResponse,
  parseWorkerStatusResponse,
  pickNextAvailableAccount,
  resetAccountStatus,
  sanitizeKaggleUsername,
  setPrimaryAccount,
  updateAccountStatus,
  validateWorkerUrl,
} from './kagglePool';

test('sanitizeKaggleUsername trims whitespace and leading @ signs', () => {
  assert.equal(sanitizeKaggleUsername('  @@user_one  '), 'user_one');
  assert.equal(sanitizeKaggleUsername('dev_kaggle'), 'dev_kaggle');
});

test('validateWorkerUrl validates http/https and strips trailing slashes', () => {
  assert.equal(validateWorkerUrl('').valid, false);
  assert.equal(validateWorkerUrl('ftp://bridge.dev').valid, false);
  const ok = validateWorkerUrl('https://humanforge-bridge.yourname.workers.dev///');
  assert.equal(ok.valid, true);
  assert.equal(ok.normalized, 'https://humanforge-bridge.yourname.workers.dev');
});

test('pickNextAvailableAccount skips quota_hit and excluded accounts', () => {
  const a1 = { ...createKaggleAccount('user1', 'k1'), status: 'quota_hit' as const };
  const a2 = createKaggleAccount('user2', 'k2');
  const a3 = createKaggleAccount('user3', 'k3');

  assert.equal(pickNextAvailableAccount([a1, a2, a3])?.username, 'user2');
  assert.equal(pickNextAvailableAccount([a1, a2, a3], new Set([a2.id]))?.username, 'user3');
  assert.equal(pickNextAvailableAccount([a1]), null);
});

test('setPrimaryAccount moves selected account to index 0', () => {
  const a1 = createKaggleAccount('first', 'k1');
  const a2 = createKaggleAccount('second', 'k2');
  const a3 = createKaggleAccount('third', 'k3');

  const reordered = setPrimaryAccount([a1, a2, a3], a3.id);
  assert.deepEqual(
    reordered.map((a) => a.username),
    ['third', 'first', 'second'],
  );
});

test('updateAccountStatus keeps only one booting or active account and reset restores ready', () => {
  const a1 = createKaggleAccount('user1', 'k1');
  const a2 = createKaggleAccount('user2', 'k2');

  const active1 = updateAccountStatus([a1, a2], a1.id, 'active');
  assert.equal(active1[0].status, 'active');
  assert.equal(active1[1].status, 'ready');

  const active2 = updateAccountStatus(active1, a2.id, 'active');
  assert.equal(active2[0].status, 'ready');
  assert.equal(active2[1].status, 'active');

  const hit = updateAccountStatus(active2, a2.id, 'quota_hit');
  assert.equal(hit[1].status, 'quota_hit');

  const reset = resetAccountStatus(hit, a2.id);
  assert.equal(reset[1].status, 'ready');
});

test('formatElapsedTime formats mm:ss accurately', () => {
  assert.equal(formatElapsedTime(0), '0:00');
  assert.equal(formatElapsedTime(45), '0:45');
  assert.equal(formatElapsedTime(65), '1:05');
  assert.equal(formatElapsedTime(240), '4:00');
});

test('parseWorkerStartResponse detects quotaHit, HTTP 429, errors, and success', () => {
  assert.deepEqual(parseWorkerStartResponse(200, { started: true }), {
    ok: true,
    quotaHit: false,
  });

  const q = parseWorkerStartResponse(200, { quotaHit: true, error: 'Weekly GPU limit hit' });
  assert.equal(q.ok, false);
  assert.equal(q.quotaHit, true);
  assert.equal(q.error, 'Weekly GPU limit hit');

  const r429 = parseWorkerStartResponse(429, null);
  assert.equal(r429.ok, false);
  assert.equal(r429.quotaHit, true);

  const err500 = parseWorkerStartResponse(500, { detail: 'Kaggle API error' });
  assert.equal(err500.ok, false);
  assert.equal(err500.quotaHit, false);
  assert.equal(err500.error, 'Kaggle API error');
});

test('parseWorkerStatusResponse parses ready tunnelUrl and strips trailing slash', () => {
  const waiting = parseWorkerStatusResponse(200, { ready: false });
  assert.equal(waiting.ready, false);
  assert.equal(waiting.quotaHit, false);

  const ready = parseWorkerStatusResponse(200, {
    ready: true,
    tunnelUrl: 'https://live-gpu.trycloudflare.com///',
  });
  assert.equal(ready.ready, true);
  assert.equal(ready.tunnelUrl, 'https://live-gpu.trycloudflare.com');

  const quota = parseWorkerStatusResponse(200, { ready: false, quotaHit: true });
  assert.equal(quota.quotaHit, true);

  assert.equal(isTunnelFailureStatus(530), true);
  assert.equal(isTunnelFailureStatus(502), true);
  assert.equal(isTunnelFailureStatus(400), false);
});
