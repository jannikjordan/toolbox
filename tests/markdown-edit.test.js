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
for (const file of ['marked/marked.umd.js', 'marked-footnote/marked-footnote.umd.js', 'marked-alert/marked-alert.umd.js', 'temml/temml.min.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, 'src/vendor', file), 'utf8'), sandbox);
}
Object.assign(globalThis, { marked: sandbox.marked, markedFootnote: sandbox.markedFootnote, markedAlert: sandbox.markedAlert, temml: sandbox.temml });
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

test('markdown: footnotes, callouts and math render', () => {
  const html = md.toHtml('Text[^a].\n\n> [!WARNING]\n> Careful.\n\n$$\nx^2\n$$\n\n[^a]: The note.\n');
  assert.match(html, /<sup><a id="footnote-ref-a" href="#footnote-a" data-footnote-ref/);
  assert.match(html, /<li id="footnote-a">/);
  assert.match(html, /class="markdown-alert markdown-alert-warning"/);
  assert.match(html, /<div class="md-math" data-md-math="x\^2" data-display="true"><math/);
});

test('markdown: inline math needs tight dollars, prices stay text', () => {
  assert.match(md.toHtml('Area $\\pi r^2$ here'), /<span class="md-math" data-md-math="\\pi r\^2"><math/);
  assert.doesNotMatch(md.toHtml('It costs $5 and $10 today'), /md-math/);
  assert.doesNotMatch(md.toHtml('Use $ x $ loosely'), /md-math/);
  assert.match(md.toHtml('Quote "$a<b$"'), /data-md-math="a&lt;b"/);
});

test('markdown: file name comes from the first heading', () => {
  assert.equal(md.documentTitle('intro\n\n## Über *Rezepte*[^1]\n'), 'Über Rezepte');
  assert.equal(md.documentTitle('plain first line\nmore'), 'plain first line');
  assert.equal(md.documentTitle(''), 'Notes');
  assert.equal(md.slug('Über Rezepte!'), 'uber-rezepte');
});
