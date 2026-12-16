#!/usr/bin/env node
/*
 * Renders docs/screenshot.png (start page, light theme) from dist/ with headless Chrome.
 * Run after `npm run build`: npm run screenshot. Set CHROME_BIN to pick a browser.
 * Not part of CI: pixels differ between Chrome versions, so it is regenerated on demand.
 */
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const page = path.join(root, 'dist/index.html');
const chrome = [process.env.CHROME_BIN, 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']
  .filter(Boolean).find((bin) => spawnSync(bin, ['--version']).status === 0);

if (!fs.existsSync(page)) { console.error('Run `npm run build` first.'); process.exit(1); }
if (!chrome) { console.error('No Chrome found, set CHROME_BIN.'); process.exit(1); }

// A fresh profile per shot: no stored theme, so the light Clay theme is used.
function shot(file, extraHash) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'toolbox-shot-'));
  try {
    execFileSync(chrome, [
      '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
      '--user-data-dir=' + profile, '--force-device-scale-factor=2', '--window-size=1280,800',
      '--virtual-time-budget=3000', '--screenshot=' + path.join(root, 'docs', file),
      'file://' + page + extraHash
    ], { stdio: 'ignore', timeout: 60000 });
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
  console.log('Wrote docs/' + file);
}

fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
shot('screenshot.png', '#/');
