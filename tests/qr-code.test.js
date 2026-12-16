'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Toolbox, root } = require('./load');

globalThis.qrcode = require(path.join(root, 'src/vendor/qrcode-generator/qrcode.js'));
globalThis.jsQR = require(path.join(root, 'src/vendor/jsqr/jsQR.js'));
const qr = Toolbox.get('qr-code').logic;

test('qr: created codes read back to the same text', () => {
  for (const text of ['https://toolbox.jannikjordan.de', 'Grüße aus Kiel 🚀', 'WIFI:T:WPA;S:Office;P:secret;;']) {
    for (const level of ['L', 'H']) {
      assert.equal(qr.decode(qr.toPixels(qr.matrix(text, level), 4)), text, text + ' at ' + level);
    }
  }
});

test('qr: version grows with text and level', () => {
  assert.equal(qr.version(qr.matrix('hi', 'L')), 1);
  assert.ok(qr.version(qr.matrix('x'.repeat(200), 'H')) > qr.version(qr.matrix('x'.repeat(200), 'L')));
});

test('qr: too much text gives a clear error', () => {
  assert.throws(() => qr.matrix('x'.repeat(4000), 'H'), /too long/);
});

test('qr: svg has a quiet zone and one path', () => {
  const svg = qr.toSvg(qr.matrix('hi', 'M'));
  assert.match(svg, /viewBox="0 0 29 29"/);
  assert.equal((svg.match(/<path /g) || []).length, 1);
});

test('qr: an image without a code decodes to null', () => {
  const blank = { data: new Uint8ClampedArray(100 * 100 * 4).fill(255), width: 100, height: 100 };
  assert.equal(qr.decode(blank), null);
});

test('qr: links and decode sizes', () => {
  assert.ok(qr.isLink('https://example.com/a?b=1'));
  assert.ok(!qr.isLink('javascript:alert(1)'));
  assert.ok(!qr.isLink('see https://example.com'));
  assert.deepEqual(qr.decodeSize(100, 50), { width: 400, height: 200, smooth: false });
  assert.deepEqual(qr.decodeSize(4000, 2000), { width: 1600, height: 800, smooth: true });
  assert.deepEqual(qr.decodeSize(800, 600), { width: 800, height: 600, smooth: false });
});
