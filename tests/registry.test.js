'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Toolbox, toolFiles, root } = require('./load');

test('every tool has the required fields', () => {
  for (const tool of Toolbox.list()) {
    for (const key of ['id', 'name', 'category', 'description']) assert.ok(tool[key], tool.id + ' misses ' + key);
    assert.equal(typeof tool.render, 'function');
  }
});

test('every tool file is loaded by index.html', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  for (const file of toolFiles()) {
    const rel = path.relative(root, file).split(path.sep).join('/');
    assert.ok(html.includes('src="' + rel + '"'), rel + ' is missing in index.html');
  }
});

test('register rejects duplicates and bad ids', () => {
  const base = { name: 'x', category: 'text', description: 'x', render() {} };
  assert.throws(() => Toolbox.register({ ...base, id: 'case' }), /duplicate/);
  assert.throws(() => Toolbox.register({ ...base, id: 'Bad Id' }), /kebab-case/);
  assert.throws(() => Toolbox.register({ ...base, id: 'no-cat', category: 'nope' }), /unknown category/);
});

test('categories are unique and every tool uses a defined one', () => {
  const ids = Toolbox.categories().map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const tool of Toolbox.list()) assert.ok(Toolbox.category(tool.category), tool.id + ' has unknown category');
});

test('groups follow categories.js order and skip empty categories', () => {
  const order = Toolbox.categories().map((c) => c.id);
  const groupIds = Toolbox.groups().map((g) => g.id);
  assert.deepEqual(groupIds, order.filter((id) => groupIds.includes(id)));
  for (const group of Toolbox.groups()) assert.ok(group.tools.length > 0);
});

test('no inline styles in source', () => {
  const files = ['index.html', ...toolFiles(), path.join(root, 'src/core/app.js'), path.join(root, 'src/ui/components.js')];
  for (const file of files) {
    const text = fs.readFileSync(path.isAbsolute(file) ? file : path.join(root, file), 'utf8');
    assert.ok(!/style=|\.style\./.test(text), file + ' uses inline styles');
  }
});

test('README lists every tool', () => {
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const line = readme.split('\n').find((l) => l.startsWith('**Tools:**')) || '';
  for (const tool of Toolbox.list()) assert.ok(line.includes(tool.name), tool.name + ' missing in README **Tools:** line');
});

const firstHit = (query) => (Toolbox.search(query)[0] || {}).id;

test('search matches every word on its own, not the whole phrase', () => {
  const top2 = Toolbox.search('password generator').slice(0, 2).map((tool) => tool.id).sort();
  assert.deepEqual(top2, ['passphrase', 'random-string']);
  assert.equal(firstHit('merge pdf'), 'pdf-pages');
  assert.equal(firstHit('base 64'), 'base64');
});

test('search ignores filler words and finds plain and German requests', () => {
  assert.equal(firstHit('jpg to png'), 'image-resize');
  assert.equal(firstHit('make image smaller'), 'image-resize');
  assert.equal(firstHit('wlan'), 'qr-code');
  assert.ok(['random-string', 'passphrase'].includes(firstHit('passwort')));
  assert.equal(firstHit('pdf zusammenfügen'), 'pdf-pages');
});

test('search ranks name hits first and forgives doubled letters', () => {
  assert.equal(firstHit('date'), 'timestamp');
  assert.ok(Toolbox.search('formater').some((tool) => tool.id === 'json-format'));
  assert.deepEqual(Toolbox.search(''), []);
  assert.deepEqual(Toolbox.search('zzzqqq'), []);
});

test('every text in, text out tool offers an example', () => {
  for (const file of toolFiles()) {
    const src = fs.readFileSync(file, 'utf8');
    if (src.includes('ui.textIO(')) assert.match(src, /\bexample: /, path.basename(file) + ' uses textIO without an example');
  }
});
