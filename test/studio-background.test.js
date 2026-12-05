import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BACKDROPS, grayscalePixels } from '../src/studio-background.js';

test('black and white presets have exact RGB values', () => {
  assert.equal(BACKDROPS.black.color, '#000000');
  assert.equal(BACKDROPS.white.color, '#ffffff');
});

test('grayscale changes RGB but preserves alpha', () => {
  const pixels = new Uint8ClampedArray([255, 0, 0, 127, 0, 255, 0, 255]);
  grayscalePixels(pixels);
  assert.deepEqual([...pixels], [54, 54, 54, 127, 182, 182, 182, 255]);
});
