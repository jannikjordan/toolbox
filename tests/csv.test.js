'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Toolbox, root } = require('./load');

globalThis.Papa = require(path.join(root, 'src/vendor/papaparse/papaparse.min.js'));
const csv = Toolbox.get('csv-edit').logic;

test('csv: parse detects the separator and evens out rows', () => {
  const semi = csv.parse('﻿Name;Ort;Betrag\nJannik;Kiel;1.234,50\nPhilip;"Ham;burg"\n\n');
  assert.equal(semi.delimiter, ';');
  assert.deepEqual(semi.rows, [['Name', 'Ort', 'Betrag'], ['Jannik', 'Kiel', '1.234,50'], ['Philip', 'Ham;burg', '']]);
  assert.equal(csv.parse('a\tb\n1\t2').delimiter, '\t');
  assert.deepEqual(csv.parse('a,b\n"x\ny",2', 'comma').rows, [['a', 'b'], ['x\ny', '2']]);
  assert.throws(() => csv.parse('a,b\n"open,1'), /Unclosed quote/);
});

test('csv: write back with quotes, CRLF and optional BOM', () => {
  const rows = [['Name', 'Note'], ['A', 'has; semicolon'], ['B', 'say "hi"']];
  assert.equal(csv.toCsv(rows, ';'), 'Name;Note\r\nA;"has; semicolon"\r\nB;"say ""hi"""');
  assert.ok(csv.toCsv(rows, ',', true).startsWith('﻿Name,Note'));
  const round = csv.parse(csv.toCsv(rows, ';'), 'semicolon').rows;
  assert.deepEqual(round, rows);
});

test('csv: sort keeps the header and sorts numbers as numbers', () => {
  const rows = [['n', 'name'], ['10', 'b'], ['9', 'a'], ['1.234,5', 'c'], ['-2', 'd']];
  assert.deepEqual(csv.sortRows(rows, 0, 'asc', true).map((r) => r[0]), ['n', '-2', '9', '10', '1.234,5']);
  assert.deepEqual(csv.sortRows(rows, 1, 'desc', true).map((r) => r[1]), ['name', 'd', 'c', 'b', 'a']);
  assert.deepEqual(csv.sortRows([['b'], ['a10'], ['a9']], 0, 'asc', false).map((r) => r[0]), ['a9', 'a10', 'b']);
  assert.deepEqual(csv.sortRows([['12.000'], ['980'], ['1.234,50']], 0, 'asc', false).map((r) => r[0]), ['980', '1.234,50', '12.000']);
  assert.deepEqual(csv.sortRows([['1,200.5'], ['99.5'], ['1000']], 0, 'asc', false).map((r) => r[0]), ['99.5', '1000', '1,200.5']);
});
