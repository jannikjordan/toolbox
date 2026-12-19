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
    assert.ok(dom.includes('href="#/encode"'), 'sidebar is empty');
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

/*
 * Layout rule: on a desktop window the app is exactly one screen high (only the sidebar scrolls),
 * panels side by side always have the same height, and start page category boxes stay whole. A copy of index.html with a probe script
 * visits every tool and writes what it measured into the DOM, which --dump-dom hands back.
 */
const PROBE = `<script>
(function () {
  var ids = [''].concat(Toolbox.list().map(function (t) { return t.id; }));
  var out = [];
  function measure(id) {
    var doc = document.scrollingElement;
    var content = document.querySelector('.content');
    var problems = [];
    if (doc.scrollWidth > innerWidth + 1) problems.push('page scrolls sideways');
    /* Phones scroll the page down as usual; only sideways scrolling is a problem there. */
    if (innerWidth <= 760) {
      if (problems.length) out.push((id || 'home') + ': ' + problems.join(', '));
      return;
    }
    if (doc.scrollHeight > innerHeight + 1) problems.push('page scrolls by ' + (doc.scrollHeight - innerHeight) + 'px');
    if (content.scrollHeight > content.clientHeight + 1) problems.push('content scrolls by ' + (content.scrollHeight - content.clientHeight) + 'px');
    /* Start page: every category is one whole box with its tools (CSS columns once split boxes and left empty ones). */
    document.querySelectorAll('.tool-section').forEach(function (box) {
      if (box.getClientRects().length !== 1) problems.push('category box split in ' + box.getClientRects().length + ' parts');
      if (!box.querySelector('.tool-card')) problems.push('empty category box');
    });
    document.querySelectorAll('.grid-2, .grid-3').forEach(function (row) {
      var panels = Array.prototype.filter.call(row.children, function (el) { return el.classList.contains('panel'); });
      panels.forEach(function (a) {
        panels.forEach(function (b) {
          if (a.offsetTop === b.offsetTop && Math.abs(a.offsetHeight - b.offsetHeight) > 1) problems.push('panels side by side differ: ' + a.offsetHeight + ' vs ' + b.offsetHeight);
        });
      });
    });
    if (problems.length) out.push((id || 'home') + ': ' + problems.filter(function (p, i) { return problems.indexOf(p) === i; }).join(', '));
  }
  function next(i) {
    if (i >= ids.length) {
      var pre = document.createElement('pre');
      pre.id = 'layout-result';
      pre.textContent = JSON.stringify({ size: innerWidth + 'x' + innerHeight, problems: out });
      document.body.appendChild(pre);
      return;
    }
    location.hash = '#/' + ids[i];
    setTimeout(function () { measure(ids[i]); next(i + 1); }, 60);
  }
  setTimeout(function () { next(0); }, 60);
})();
</script>`;

function probeLayout(width, height) {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace('</body>', PROBE + '\n</body>');
  const file = path.join(root, '.layout-probe-' + process.pid + '.html');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'toolbox-chrome-'));
  fs.writeFileSync(file, html);
  try {
    const dom = execFileSync(chrome, [
      '--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--hide-scrollbars',
      '--user-data-dir=' + profile, '--window-size=' + width + ',' + height,
      '--virtual-time-budget=20000', '--dump-dom', 'file://' + file
    ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 120000 });
    const match = /<pre id="layout-result">([^<]*)<\/pre>/.exec(dom);
    assert.ok(match, 'layout probe did not finish');
    return JSON.parse(match[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
  } finally {
    fs.rmSync(file, { force: true });
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

for (const [width, height] of [[1280, 720], [1366, 768], [1920, 1080]]) {
  test('every page fits a ' + width + 'x' + height + ' window with equal panel heights', { skip }, () => {
    // Headless Chrome may give a smaller viewport than --window-size asks for; ask again with the difference added.
    let result = probeLayout(width, height);
    const got = result.size.split('x').map(Number);
    if (got[1] !== height || got[0] !== width) result = probeLayout(width + width - got[0], height + height - got[1]);
    assert.equal(result.size, width + 'x' + height, 'could not get the viewport size');
    assert.deepEqual(result.problems, [], 'viewport ' + result.size);
  });
}

test('no page scrolls sideways on a 500px wide phone (the narrowest headless Chrome window)', { skip }, () => {
  let result = probeLayout(500, 844);
  const got = result.size.split('x').map(Number);
  if (got[0] !== 500) result = probeLayout(500 + 500 - got[0], 844 + 844 - got[1]);
  assert.equal(result.size.split('x')[0], '500', 'could not get the viewport width');
  assert.deepEqual(result.problems, [], 'viewport ' + result.size);
});
