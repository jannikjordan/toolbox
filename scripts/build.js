#!/usr/bin/env node
/*
 * Copies the app into dist/ (what Cloudflare Pages serves and what the release zip holds).
 * There is no bundling: the source already runs from file://.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');
const pkg = require(path.join(root, 'package.json'));
const INCLUDE = ['index.html', 'src', '_headers', 'LICENSE'];

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist);
for (const item of INCLUDE) {
  const from = path.join(root, item);
  if (fs.existsSync(from)) fs.cpSync(from, path.join(dist, item), { recursive: true });
}
fs.writeFileSync(path.join(dist, 'VERSION'), pkg.version + '\n');
console.log('Built dist/ (v' + pkg.version + ')');
