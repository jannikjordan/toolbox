'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Toolbox } = require('./load');

const img = Toolbox.get('image-resize').logic;
const original = { width: 1920, height: 1080 };

test('image-resize: keep ratio follows the changed side', () => {
  assert.deepEqual(img.resizeTo(original, 'width', 960, original, true), { width: 960, height: 540 });
  assert.deepEqual(img.resizeTo(original, 'height', 100, original, true), { width: 178, height: 100 });
  assert.deepEqual(img.resizeTo(original, 'width', 500, { width: 1920, height: 1080 }, false), { width: 500, height: 1080 });
});

test('image-resize: percent and limits', () => {
  assert.deepEqual(img.percentOf(original, 50), { width: 960, height: 540 });
  assert.deepEqual(img.percentOf({ width: 1, height: 1 }, 25), { width: 1, height: 1 });
  assert.equal(img.parseSide(' 640 '), 640);
  assert.equal(img.parseSide('0'), null);
  assert.equal(img.parseSide('abc'), null);
  assert.equal(img.parseSide('99999'), 16384);
});

test('image-resize: formats and names', () => {
  assert.equal(img.defaultFormat('image/png'), 'png');
  assert.equal(img.defaultFormat('image/jpeg'), 'jpeg');
  assert.equal(img.defaultFormat('image/heic'), 'jpeg');
  assert.equal(img.defaultFormat('image/webp'), 'webp');
  assert.equal(img.outputName('Screenshot 2026.12.png', 'jpeg', { width: 800, height: 600 }), 'Screenshot 2026.12-800x600.jpg');
  assert.equal(img.outputName('', 'png', { width: 1, height: 2 }), 'image-1x2.png');
  assert.equal(img.formatBytes(512), '512 B');
  assert.equal(img.formatBytes(2048), '2.0 KB');
  assert.equal(img.formatBytes(3 * 1024 * 1024), '3.0 MB');
});

test('image-resize: drag handles', () => {
  const now = { width: 960, height: 540 };
  assert.deepEqual(img.dragSize(original, 'e', { x: 480.4, y: 9999 }, now, false), { width: 480, height: 540 });
  assert.deepEqual(img.dragSize(original, 's', { x: 9999, y: 100 }, now, false), { width: 960, height: 100 });
  assert.deepEqual(img.dragSize(original, 'se', { x: 640, y: 480 }, now, false), { width: 640, height: 480 });
  assert.deepEqual(img.dragSize(original, 'e', { x: 480, y: 0 }, now, true), { width: 480, height: 270 });
  assert.deepEqual(img.dragSize(original, 's', { x: 0, y: 270 }, now, true), { width: 480, height: 270 });
  // corner with keep follows the side that moved further
  assert.deepEqual(img.dragSize(original, 'se', { x: 1920, y: 100 }, now, true), { width: 1920, height: 1080 });
  assert.deepEqual(img.dragSize(original, 'se', { x: 100, y: 1080 }, now, true), { width: 1920, height: 1080 });
  assert.deepEqual(img.dragSize(original, 'se', { x: -50, y: -50 }, now, false), { width: 1, height: 1 });
});
