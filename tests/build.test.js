'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { build } = require('../scripts/build');
const { root } = require('./load');

// Build into a temp dir so the test never races with `npm run build`.
const out = build(fs.mkdtempSync(path.join(os.tmpdir(), 'toolbox-build-')), '2026.12.1');
const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');

test('build writes index.html and VERSION', () => {
  assert.ok(html.includes('<title>Toolbox</title>'));
  assert.equal(fs.readFileSync(path.join(out, 'VERSION'), 'utf8'), '2026.12.1\n');
});

test('every script and stylesheet in index.html exists in the build', () => {
  const refs = [...html.matchAll(/(?:src|href)="([^"#:]+\.(?:js|css))"/g)].map((m) => m[1]);
  assert.ok(refs.length > 5, 'expected script and css references');
  for (const ref of refs) assert.ok(fs.existsSync(path.join(out, ref)), ref + ' missing in build');
});

test('build ships no dev files', () => {
  for (const name of ['tests', 'scripts', 'package.json', '.github', 'AGENTS.md', 'node_modules']) {
    assert.ok(!fs.existsSync(path.join(out, name)), name + ' should not be in the build');
  }
});

test('built JS files are identical to the source', () => {
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
  for (const file of walk(path.join(root, 'src'))) {
    const rel = path.relative(root, file);
    assert.deepEqual(fs.readFileSync(path.join(out, rel)), fs.readFileSync(file), rel);
  }
});
