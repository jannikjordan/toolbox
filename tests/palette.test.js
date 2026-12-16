'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Toolbox, root } = require('./load');
require(path.join(root, 'src/core/palette.js'));

const { remember, sections } = Toolbox.palette;

test('palette: recents put the newest first, without doubles, at most five', () => {
  assert.deepEqual(remember([], 'a'), ['a']);
  assert.deepEqual(remember(['a', 'b', 'c'], 'b'), ['b', 'a', 'c']);
  assert.deepEqual(remember(['a', 'b', 'c', 'd', 'e'], 'f'), ['f', 'a', 'b', 'c', 'd']);
  assert.deepEqual(remember(undefined, 'a'), ['a']);
});

test('palette: empty query shows recents, then every tool by category', () => {
  const first = Toolbox.list()[0];
  const out = sections('', [first.id, 'gone-tool']);
  assert.equal(out[0].title, 'Recent');
  assert.deepEqual(out[0].tools.map((t) => t.id), [first.id]);
  const listed = out.slice(1).flatMap((s) => s.tools.map((t) => t.id));
  assert.deepEqual(listed.sort(), Toolbox.list().map((t) => t.id).sort());
  assert.notEqual(sections('', [])[0].title, 'Recent');
});

test('palette: a query lists search hits in search order', () => {
  const out = sections('pdf', []);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].tools, Toolbox.search('pdf'));
  assert.deepEqual(sections('zzzqqq', []), []);
});
