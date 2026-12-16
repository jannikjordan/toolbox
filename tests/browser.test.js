/*
 * Smoke test in a real headless browser, loading index.html from file:// like a user would.
 * Uses the Chrome that GitHub-hosted runners already have; set CHROME_BIN to pick another one.
 * Skipped (not failed) when no Chrome is found, so `npm test` still works on any laptop.
 * CI sets REQUIRE_BROWSER=1 so a missing browser fails there instead of hiding the test.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { Toolbox, root } = require('./load');

function findChrome() {
  const candidates = [process.env.CHROME_BIN, 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'];
  for (const bin of candidates.filter(Boolean)) {
    const found = spawnSync(bin, ['--version'], { encoding: 'utf8' });
    if (found.status === 0) return bin;
  }
  return null;
}

const chrome = findChrome();
const skip = chrome ? false : 'no Chrome found (set CHROME_BIN)';
if (!chrome && process.env.REQUIRE_BROWSER) throw new Error('REQUIRE_BROWSER is set but no Chrome was found');

function render(hash, file) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'toolbox-chrome-'));
  const url = 'file://' + (file || path.join(root, 'index.html')) + hash;
  try {
    return execFileSync(chrome, [
      '--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run',
      '--user-data-dir=' + profile, '--virtual-time-budget=3000', '--dump-dom', url
    ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 60000 });
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

test('a tool that throws shows a message and keeps the sidebar', { skip }, () => {
  /* A copy of index.html with one extra tool that throws in render, removed again afterwards. */
  const page = path.join(root, 'index.broken-test.html');
  const broken = "<script>Toolbox.register({ id: 'broken-test-tool', name: 'Broken', category: 'text', description: 'x', render: function () { throw new Error('boom'); } });</script>\n";
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace('<script src="src/core/app.js"></script>', broken + '<script src="src/core/app.js"></script>');
  fs.writeFileSync(page, html);
  try {
    const dom = render('#/broken-test-tool', page);
    assert.ok(dom.includes('This tool failed to start: boom'), 'error message missing');
    assert.ok(dom.includes('href="#/base64"'), 'sidebar is empty');
  } finally {
    fs.rmSync(page, { force: true });
  }
});

test('home page lists every tool', { skip }, () => {
  const dom = render('#/');
  for (const tool of Toolbox.list()) assert.ok(dom.includes('href="#/' + tool.id + '"'), tool.id + ' missing in nav');
});

for (const tool of Toolbox.list()) {
  test('tool page renders: ' + tool.id, { skip }, () => {
    const dom = render('#/' + tool.id);
    assert.ok(dom.includes('class="page-body"'), 'page body missing');
    assert.ok(/class="page-body">\s*<[a-z]/.test(dom), 'tool rendered nothing');
    assert.ok(!dom.includes('This tool failed to start'), 'tool threw while rendering');
    for (const other of Toolbox.list()) assert.ok(dom.includes('href="#/' + other.id + '"'), 'sidebar misses ' + other.id);
  });
}
