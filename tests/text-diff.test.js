'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Toolbox, root } = require('./load');

globalThis.Diff = require(path.join(root, 'src/vendor/diff/diff.min.js'));
const td = Toolbox.get('text-diff').logic;

test('diff: pairs removed and added lines as changes with word parts', () => {
  const rows = td.compare('a\nhello big world\nc\n', 'a\nhello small world\nc\nd');
  assert.deepEqual(rows.map((r) => r.type), ['same', 'change', 'same', 'add']);
  assert.deepEqual(rows[1].left.parts.filter((p) => p.kind === 'del').map((p) => p.text), ['big']);
  assert.deepEqual(rows[1].right.parts.filter((p) => p.kind === 'add').map((p) => p.text), ['small']);
  assert.deepEqual(rows[3].right, { n: 4, text: 'd' });
  assert.deepEqual(td.stats(rows), { added: 1, removed: 0, changed: 1, same: 2 });
});

test('diff: uneven blocks and line numbers', () => {
  const rows = td.compare('x\n1\n2\n3\ny', 'x\nA\ny');
  assert.deepEqual(rows.map((r) => r.type), ['same', 'del', 'del', 'del', 'add', 'same']);
  assert.equal(rows[5].left.n, 5);
  assert.equal(rows[5].right.n, 3);
  /* Similar lines line up even when a block has a removed line in between. */
  const sql = td.compare('AND Canceled = 1\nORDER BY DocNum;', 'ORDER BY DocNum DESC;\n-- end');
  assert.deepEqual(sql.map((r) => r.type), ['del', 'change', 'add']);
});

test('diff: ignore whitespace and case, CRLF and final newline', () => {
  assert.deepEqual(td.compare('A  b\r\nc\r\n', 'a b\nc', { ignoreWhitespace: true, ignoreCase: true }).map((r) => r.type), ['same', 'same']);
  assert.deepEqual(td.compare('A b', 'a b').map((r) => r.type), ['change']);
  assert.deepEqual(td.splitLines(''), []);
  assert.deepEqual(td.splitLines('a\n'), ['a']);
});

test('diff: only changes keeps context and counts skipped lines', () => {
  const old = Array.from({ length: 20 }, (_, i) => 'line ' + i).join('\n');
  const rows = td.onlyChanges(td.compare(old, old.replace('line 10', 'line ten')));
  assert.deepEqual(rows.map((r) => r.type), ['skip', 'same', 'same', 'same', 'change', 'same', 'same', 'same', 'skip']);
  assert.equal(rows[0].count, 7);
  assert.equal(rows[8].count, 6);
});

test('diff: unified patch', () => {
  const p = td.patch('a\nb\n', 'a\nc\n');
  assert.match(p, /--- original/);
  assert.match(p, /\+\+\+ changed/);
  assert.match(p, /-b\n\+c/);
});
