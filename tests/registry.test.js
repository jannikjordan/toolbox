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

test('README tool table matches the tool files (run npm run readme)', () => {
  const { generate, stale } = require('../scripts/readme');
  assert.deepEqual(stale(generate()), []);
});

test('every text in, text out tool offers an example', () => {
  for (const file of toolFiles()) {
    const src = fs.readFileSync(file, 'utf8');
    if (src.includes('ui.textIO(')) assert.match(src, /\bexample: /, path.basename(file) + ' uses textIO without an example');
  }
});

test('every tool description is one short sentence (palette and start page show it in one line)', () => {
  for (const tool of Toolbox.list()) {
    assert.ok(tool.description.length <= 72, tool.id + ' description is ' + tool.description.length + ' characters, keep it at 72 or less');
    assert.match(tool.description, /^[A-Z][^.]*\.$/, tool.id + ' description should be one sentence ending with a period');
  }
});
