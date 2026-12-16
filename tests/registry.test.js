'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Toolbox, toolFiles, root } = require('./load');

test('every tool has the required fields', () => {
  for (const tool of Toolbox.list()) {
    for (const key of ['id', 'name', 'group', 'description']) assert.ok(tool[key], tool.id + ' misses ' + key);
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
  const base = { name: 'x', group: 'x', description: 'x', render() {} };
  assert.throws(() => Toolbox.register({ ...base, id: 'case' }), /duplicate/);
  assert.throws(() => Toolbox.register({ ...base, id: 'Bad Id' }), /kebab-case/);
});

test('no inline styles in source', () => {
  const files = ['index.html', ...toolFiles(), path.join(root, 'src/core/app.js'), path.join(root, 'src/ui/components.js')];
  for (const file of files) {
    const text = fs.readFileSync(path.isAbsolute(file) ? file : path.join(root, file), 'utf8');
    assert.ok(!/style=|\.style\./.test(text), file + ' uses inline styles');
  }
});
