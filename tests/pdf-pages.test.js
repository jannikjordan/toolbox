'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Toolbox, root } = require('./load');

globalThis.PDFLib = require(path.join(root, 'src/vendor/pdf-lib/pdf-lib.min.js'));
const pdf = Toolbox.get('pdf-pages').logic;
const { PDFDocument, degrees } = globalThis.PDFLib;

async function makePdf(sizes, rotation) {
  const doc = await PDFDocument.create();
  sizes.forEach((s) => {
    const page = doc.addPage(s);
    if (rotation) page.setRotation(degrees(rotation));
  });
  return doc.save();
}

test('pdf: page ranges', () => {
  assert.deepEqual(pdf.parseRanges('1-2, 3; 4-', 5), [[0, 1], [2], [3, 4]]);
  assert.throws(() => pdf.parseRanges('', 3), /Enter page ranges/);
  assert.throws(() => pdf.parseRanges('2-9', 3), /outside pages 1 to 3/);
  assert.throws(() => pdf.parseRanges('3-1', 3), /backwards/);
  assert.throws(() => pdf.parseRanges('a', 3), /not a page/);
});

test('pdf: paper labels and rotation', () => {
  assert.equal(pdf.paperLabel(595.28, 841.89), 'A4 portrait');
  assert.equal(pdf.paperLabel(842, 595), 'A4 landscape');
  assert.equal(pdf.paperLabel(612, 792), 'Letter portrait');
  assert.equal(pdf.paperLabel(283.46, 283.46), '100 × 100 mm');
  assert.equal(pdf.normRotation(-90), 270);
  assert.equal(pdf.normRotation(450), 90);
});

test('pdf: merge, reorder and rotate pages', async () => {
  const a = await pdf.load(await makePdf([[595, 842], [842, 595]]));
  const b = await pdf.load(await makePdf([[612, 792]], 90));
  const bytes = await pdf.build([
    { doc: b, index: 0, rotate: 90 },
    { doc: a, index: 1, rotate: 0 },
    { doc: a, index: 0, rotate: 270 }
  ]);
  const out = await PDFDocument.load(bytes);
  assert.equal(out.getPageCount(), 3);
  assert.deepEqual(out.getPages().map((p) => p.getRotation().angle), [180, 0, 270]);
  assert.deepEqual(out.getPages().map((p) => Math.round(p.getSize().width)), [612, 842, 595]);
});

test('pdf: broken files give a clear error', async () => {
  await assert.rejects(pdf.load(new TextEncoder().encode('not a pdf')), /not a readable PDF/);
});

test('pdf: move a page and fit previews', () => {
  assert.deepEqual(pdf.moveItem(['a', 'b', 'c', 'd'], 0, 2), ['b', 'c', 'a', 'd']);
  assert.deepEqual(pdf.moveItem(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
  assert.deepEqual(pdf.moveItem(['a', 'b'], 0, 9), ['b', 'a']);
  assert.deepEqual(pdf.moveItem(['a', 'b'], 5, 0), ['a', 'b']);
  assert.equal(pdf.fitScale(595, 842, 421), 0.5);
  assert.equal(pdf.fitScale(842, 595, 421), 0.5);
  assert.equal(pdf.fitScale(0, 0, 100), 1);
});

test('pdf: preview renderer files are vendored as plain scripts', () => {
  const fs = require('node:fs');
  for (const rel of ['src/vendor/pdfjs/pdf.worker.min.js', 'src/vendor/pdfjs/pdf.min.js']) {
    const text = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.ok(!/^\s*(import|export)\s/m.test(text.slice(0, 2000)) && !/export\s*\{[^}]*\}\s*;?\s*$/.test(text), rel + ' must not be an ES module');
  }
  assert.ok(fs.existsSync(path.join(root, 'src/vendor/pdfjs/LICENSE')), 'pdf.js licence missing');
});
