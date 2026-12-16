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

/* build-info.js is the one file the build writes itself. */
test('built JS files are identical to the source', () => {
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
  for (const file of walk(path.join(root, 'src'))) {
    const rel = path.relative(root, file);
    if (rel.split(path.sep).join('/') === 'src/core/build-info.js') continue;
    assert.deepEqual(fs.readFileSync(path.join(out, rel)), fs.readFileSync(file), rel);
  }
});

const { buildInfo } = require('../scripts/build');
const noGit = { commit: () => '', branch: () => '', mainVersion: () => '' };
const SHA = '0123456789abcdef0123456789abcdef01234567';

test('build info: release version links to its release page', () => {
  const info = buildInfo({ TOOLBOX_VERSION: '2026.12.4', GITHUB_SHA: SHA }, noGit);
  assert.equal(info.kind, 'release');
  assert.equal(info.version, 'v2026.12.4');
  assert.match(info.url, /\/releases\/tag\/v2026\.12\.4$/);
});

test('build info: a dev deploy on Cloudflare Pages shows its commit', () => {
  const info = buildInfo({ CF_PAGES_BRANCH: 'dev', CF_PAGES_COMMIT_SHA: SHA }, noGit);
  assert.deepEqual(info, { kind: 'commit', branch: 'dev', commit: SHA, url: 'https://github.com/jannikjordan/toolbox/commit/' + SHA });
});

test('build info: a main deploy shows the version from its tag, or the commit without tags', () => {
  const tagged = buildInfo({ CF_PAGES_BRANCH: 'main', CF_PAGES_COMMIT_SHA: SHA }, { ...noGit, mainVersion: () => 'v2026.12.5' });
  assert.equal(tagged.version, 'v2026.12.5');
  assert.equal(buildInfo({ CF_PAGES_BRANCH: 'main', CF_PAGES_COMMIT_SHA: SHA }, noGit).kind, 'commit');
});

test('build info: no git and no env is local; the build writes build-info.js', () => {
  assert.deepEqual(buildInfo({}, noGit), { kind: 'local' });
  const dir = build(fs.mkdtempSync(path.join(os.tmpdir(), 'toolbox-build-')), 'v2026.12.4', { kind: 'release', version: 'v2026.12.4', url: 'x' });
  const text = fs.readFileSync(path.join(dir, 'src/core/build-info.js'), 'utf8');
  assert.match(text, /"version":"v2026\.12\.4"/);
  assert.match(fs.readFileSync(path.join(root, 'src/core/build-info.js'), 'utf8'), /kind: 'local'/);
});
