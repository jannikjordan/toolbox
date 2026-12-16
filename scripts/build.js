#!/usr/bin/env node
/*
 * Copies the app into dist/ (what Cloudflare Pages serves and what the release zip holds).
 * There is no bundling: the source already runs from file://.
 *
 * Usage: node scripts/build.js [--out <dir>]
 * TOOLBOX_VERSION=v2026.12.1 marks a release build (set by the release workflow).
 *
 * The build also writes src/core/build-info.js, which the header shows:
 * - a release (TOOLBOX_VERSION set, or a main build whose commit is tagged or about to be): the version,
 * - any other build (dev on Cloudflare Pages, a local npm run build): the commit.
 * Cloudflare Pages sets CF_PAGES_BRANCH and CF_PAGES_COMMIT_SHA, GitHub Actions GITHUB_REF_NAME and GITHUB_SHA.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const INCLUDE = ['index.html', 'src', '_headers', 'LICENSE'];
const REPO = 'https://github.com/jannikjordan/toolbox';
const RELEASE_TAG = /^v?\d{4}\.\d{2}\.\d+$/;

function git(args) {
  try {
    // No prompt and a time limit: a build must never hang on a fetch that wants credentials.
    return execFileSync('git', args, {
      cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 20000,
      env: Object.assign({}, process.env, { GIT_TERMINAL_PROMPT: '0' })
    }).trim();
  } catch (e) {
    return '';
  }
}

/*
 * On main, Cloudflare builds before the release workflow has tagged the commit, so the version is
 * read from a tag on HEAD or else predicted the way the workflow picks it (scripts/release.js).
 * Without any tags (shallow clone) there is nothing to predict from, and the commit is shown instead.
 */
function mainVersion() {
  git(['fetch', '--quiet', '--tags']);
  const tagged = git(['tag', '--points-at', 'HEAD']).split('\n').filter((t) => RELEASE_TAG.test(t))[0];
  if (tagged) return tagged;
  if (!git(['tag', '--list']).split('\n').some((t) => RELEASE_TAG.test(t))) return '';
  try {
    return execFileSync(process.execPath, [path.join(__dirname, 'release.js'), 'next-version'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch (e) {
    return '';
  }
}

/* What the header shows for this build. env and lookups are passed in so tests can check every case. */
function buildInfo(env, lookup) {
  lookup = lookup || { commit: () => git(['rev-parse', 'HEAD']), branch: () => git(['rev-parse', '--abbrev-ref', 'HEAD']), mainVersion: mainVersion };
  const commit = env.CF_PAGES_COMMIT_SHA || env.GITHUB_SHA || lookup.commit() || '';
  const branch = env.CF_PAGES_BRANCH || env.GITHUB_REF_NAME || lookup.branch() || '';
  let version = env.TOOLBOX_VERSION || '';
  if (!version && branch === 'main') version = lookup.mainVersion();
  if (version) {
    if (version.charAt(0) !== 'v') version = 'v' + version;
    return { kind: 'release', version: version, commit: commit, url: REPO + '/releases/tag/' + version };
  }
  if (commit) return { kind: 'commit', branch: branch, commit: commit, url: REPO + '/commit/' + commit };
  return { kind: 'local' };
}

function infoScript(info) {
  return '/* Written by scripts/build.js. */\n(function (global) {\n  \'use strict\';\n\n  global.Toolbox.build = ' +
    JSON.stringify(info) + ';\n})(typeof window !== \'undefined\' ? window : globalThis);\n';
}

function build(outDir, version, info) {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  for (const item of INCLUDE) {
    const from = path.join(root, item);
    if (fs.existsSync(from)) fs.cpSync(from, path.join(outDir, item), { recursive: true });
  }
  fs.writeFileSync(path.join(outDir, 'VERSION'), version + '\n');
  fs.writeFileSync(path.join(outDir, 'src/core/build-info.js'), infoScript(info || { kind: 'local' }));
  return outDir;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const outIndex = args.indexOf('--out');
  const outDir = path.resolve(outIndex === -1 ? path.join(root, 'dist') : args[outIndex + 1]);
  const info = buildInfo(process.env);
  const version = info.version || (info.commit ? info.commit.slice(0, 7) : 'dev');
  build(outDir, version, info);
  console.log('Built ' + path.relative(process.cwd(), outDir) + '/ (' + (info.kind === 'release' ? version : info.kind + ' ' + version) + ')');
}

module.exports = { build, buildInfo, INCLUDE };
