#!/usr/bin/env node
/*
 * Copies the app into dist/ (what Cloudflare Pages serves and what the release zip holds).
 * There is no bundling: the source already runs from file://.
 *
 * Usage: node scripts/build.js [--out <dir>]
 * TOOLBOX_VERSION=2026.12.1 overrides the version written to VERSION (set by the release workflow).
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const INCLUDE = ['index.html', 'src', '_headers', 'LICENSE'];

function build(outDir, version) {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  for (const item of INCLUDE) {
    const from = path.join(root, item);
    if (fs.existsSync(from)) fs.cpSync(from, path.join(outDir, item), { recursive: true });
  }
  fs.writeFileSync(path.join(outDir, 'VERSION'), version + '\n');
  return outDir;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const outIndex = args.indexOf('--out');
  const outDir = path.resolve(outIndex === -1 ? path.join(root, 'dist') : args[outIndex + 1]);
  const version = process.env.TOOLBOX_VERSION || 'dev';
  build(outDir, version);
  console.log('Built ' + path.relative(process.cwd(), outDir) + '/ (' + version + ')');
}

module.exports = { build, INCLUDE };
