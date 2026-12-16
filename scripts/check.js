#!/usr/bin/env node
/* Syntax check for every JS file. No dependencies on purpose. */
'use strict';
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const skip = new Set(['node_modules', 'dist', '.git']);

function walk(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

let failed = 0;
for (const file of walk(root, [])) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (error) {
    failed += 1;
    process.stderr.write(error.stderr.toString());
  }
}
if (failed) {
  console.error(failed + ' file(s) failed the syntax check');
  process.exit(1);
}
console.log('Syntax OK');
