'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { Toolbox, root } = require('./load');

/* The UMD build of marked exports nothing under Node's module system; run it like a browser script instead. */
const sandbox = {};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(root, 'src/vendor/marked/marked.umd.js'), 'utf8'), sandbox);
globalThis.marked = sandbox.marked;
const md = Toolbox.get('markdown-edit').logic;

test('markdown: GitHub flavour renders', () => {
  const html = md.toHtml('# Title\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n- [x] done\n\n~~old~~ `code`');
  assert.match(html, /<h1>Title<\/h1>/);
  assert.match(html, /<table>/);
  assert.match(html, /<input checked="" disabled="" type="checkbox"> done/);
  assert.match(html, /<del>old<\/del> <code>code<\/code>/);
});

test('markdown: only local images are loaded', () => {
  assert.ok(md.isLocalSrc('data:image/png;base64,AAAA'));
  assert.ok(md.isLocalSrc('blob:null/123'));
  assert.ok(!md.isLocalSrc('https://tracker.example/pixel.gif'));
  assert.ok(!md.isLocalSrc('data:text/html,<script>'));
  assert.ok(!md.isLocalSrc(''));
});
