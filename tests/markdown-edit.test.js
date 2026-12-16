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

test('markdown: link addresses from the rich editor are checked', () => {
  assert.equal(md.safeUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1');
  assert.equal(md.safeUrl(' example.com/docs '), 'https://example.com/docs');
  assert.equal(md.safeUrl('mailto:a@example.com'), 'mailto:a@example.com');
  assert.equal(md.safeUrl('#section'), '#section');
  assert.equal(md.safeUrl('./other.md'), './other.md');
  assert.equal(md.safeUrl('javascript:alert(1)'), null);
  assert.equal(md.safeUrl('data:text/html,x'), null);
  assert.equal(md.safeUrl('just words'), null);
  assert.equal(md.safeUrl(''), null);
});

test('markdown: image addresses allow web, relative and inline images only', () => {
  assert.equal(md.safeImageUrl('https://example.com/a.png'), 'https://example.com/a.png');
  assert.equal(md.safeImageUrl('img/logo.svg'), null);
  assert.equal(md.safeImageUrl('./img/logo.svg'), './img/logo.svg');
  assert.ok(md.safeImageUrl('data:image/png;base64,AAAA'));
  assert.equal(md.safeImageUrl('mailto:a@example.com'), null);
  assert.equal(md.safeImageUrl('javascript:alert(1)'), null);
});

test('markdown: code block language becomes a safe class', () => {
  assert.equal(md.langClass('SQL'), 'language-sql');
  assert.equal(md.langClass(' c# '), 'language-c#');
  assert.equal(md.langClass('objective c'), 'language-objective-c');
  assert.equal(md.langClass('"><script>'), '');
  assert.equal(md.langClass(''), '');
  assert.match(md.toHtml('```python\nx = 1\n```'), /<code class="language-python">/);
});
