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

const { toSql, columnKind } = Toolbox.get('csv-edit').logic;
const excel = 'CardCode\tName\tUmsatz\tMenge\n0012\tMüller\'s GmbH\t1.234,50\t3\nC100\t\t980\t\n';

test('csv to sql: one INSERT with VALUES, types and quoting', () => {
  assert.equal(toSql(excel), [
    'INSERT INTO #Import ([CardCode], [Name], [Umsatz], [Menge])',
    'VALUES',
    "\t(N'0012', N'Müller''s GmbH', 1234.50, 3),",
    "\t(N'C100', NULL, 980, NULL);"
  ].join('\n'));
});

test('csv to sql: other outputs and options', () => {
  const plain = 'a,b\n1,x\n2,y';
  assert.equal(toSql(plain, { mode: 'insert', table: 'dbo.T' }), "INSERT INTO dbo.T ([a], [b]) VALUES (1, N'x');\nINSERT INTO dbo.T ([a], [b]) VALUES (2, N'y');");
  assert.equal(toSql(plain, { mode: 'values', unicode: false }), "SELECT\n\t*\nFROM (\n\tVALUES\n\t\t(1, 'x'),\n\t\t(2, 'y')\n) AS t ([a], [b])");
  assert.equal(toSql(plain, { mode: 'union', detectNumbers: false }), "SELECT N'1' AS [a], N'x' AS [b]\nUNION ALL\nSELECT N'2', N'y'");
  assert.equal(toSql('1;2', { header: false, mode: 'insert', table: 'my table' }), 'INSERT INTO [my table] ([Col1], [Col2]) VALUES (1, 2);');
  assert.match(toSql(excel, { createTable: true }), /^CREATE TABLE #Import \(\n\t\[CardCode\] NVARCHAR\(50\) NULL,\n\t\[Name\] NVARCHAR\(50\) NULL,\n\t\[Umsatz\] DECIMAL\(19, 6\) NULL,\n\t\[Menge\] INT NULL\n\);\n/);
  const many = 'n\n' + Array.from({ length: 1001 }, (_, i) => i).join('\n');
  assert.equal(toSql(many).split('INSERT INTO').length - 1, 2);
  assert.throws(() => toSql('only,header'), /No data rows/);
});

test('csv to sql: column type detection', () => {
  assert.equal(columnKind(['1', '22', '']).type, 'int');
  assert.equal(columnKind(['0012', '5']).type, 'text');
  assert.equal(columnKind(['1.5', '2']).type, 'decimal');
  assert.deepEqual(columnKind(['12.000', '1,5']), { type: 'decimal', german: true });
  assert.equal(columnKind(['2025-01-01']).type, 'text');
});

test('csv: short rows are listed and column types guessed', () => {
  const r = csv.parse('name;n;day;ok\nAnna;1;2024-03-01;yes\nBen;2,5\nCara;3;01.02.2025;no');
  assert.deepEqual(r.short, [2]);
  assert.deepEqual(csv.columnTypes(r.rows, true), ['text', 'number', 'date', 'yes/no']);
  assert.deepEqual(csv.columnTypes([['a', 'b'], ['', '0012']], true), ['empty', 'text']);
});
