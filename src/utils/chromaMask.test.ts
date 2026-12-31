import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyChromaKeyMaskToRgba,
  chromaMaskLinearVertexColor,
  isLikelySkinRgb,
} from './chromaMask';
import {
  STUDIO_VIEW_META,
  countCapturedViews,
  createEmptyTurnaroundViews,
  createInitialPipelineStages,
} from './studioLogic';

test('isLikelySkinRgb masks skin tones while preserving dark hair and blue eyes', () => {
  assert.equal(isLikelySkinRgb(215, 162, 132), true, 'light-warm skin should mask');
  assert.equal(isLikelySkinRgb(166, 112, 82), true, 'medium skin should mask');
  assert.equal(isLikelySkinRgb(28, 22, 18), false, 'dark hair should remain intact');
  assert.equal(isLikelySkinRgb(42, 108, 215), false, 'blue iris should remain intact');
  assert.equal(isLikelySkinRgb(190, 190, 190), false, 'neutral studio gray should remain intact');
});

test('applyChromaKeyMaskToRgba converts skin to #00FF00 and leaves hair untouched', () => {
  const input = new Uint8ClampedArray([
    210, 155, 125, 255, // skin pixel
    25, 20, 16, 255,    // dark hair pixel
  ]);
  const masked = applyChromaKeyMaskToRgba(input);
  assert.deepEqual(Array.from(masked.slice(0, 4)), [0, 255, 0, 255]);
  assert.deepEqual(Array.from(masked.slice(4, 8)), [25, 20, 16, 255]);
});

test('chromaMaskLinearVertexColor masks warm linear skin vertex and preserves dark hair', () => {
  assert.deepEqual(chromaMaskLinearVertexColor(0.68, 0.36, 0.22), [0, 1, 0]);
  assert.deepEqual(chromaMaskLinearVertexColor(0.02, 0.015, 0.01), [0.02, 0.015, 0.01]);
});

test('7-step pipeline and 6-view turnaround metadata cover required backend fields', () => {
  const stages = createInitialPipelineStages();
  assert.equal(stages.length, 7);
  assert.deepEqual(
    stages.map((s) => s.id),
    ['views', 'glr', 'gnm', 'texture', 'chroma', 'mesh2hair', 'assembly'],
  );

  assert.equal(STUDIO_VIEW_META.length, 6);
  assert.deepEqual(
    STUDIO_VIEW_META.map((m) => m.formField),
    [
      'views_front',
      'views_left45',
      'views_right45',
      'views_left90',
      'views_right90',
      'views_back180',
    ],
  );

  const views = createEmptyTurnaroundViews();
  views.front = 'data:image/png;base64,AAA';
  views.back180 = 'data:image/png;base64,BBB';
  assert.equal(countCapturedViews(views), 2);
});
