'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Toolbox, root } = require('./load');

globalThis.sqlFormatter = require(path.join(root, 'src/vendor/sql-formatter/sql-formatter.min.js'));
const { format } = Toolbox.get('sql-format').logic;
const oneLine = (sql) => sql.replace(/\s+/g, ' ');

/* Real queries from Jannik, in his own layout. Formatting them must not change them. */
const RECON = [
  'SELECT',
  '\tT0.ReconNum,',
  '\tT0.TransId,',
  '\tT1.ReconDate,',
  '\tT0.ShortName,',
  '\tT0.SrcObjTyp AS ObjType,',
  '\tT0.SrcObjAbs AS DocEntry,',
  '\tROW_NUMBER() OVER (PARTITION BY T0.ShortName, T0.SrcObjTyp, T0.SrcObjAbs ORDER BY T0.ReconNum DESC) - 1 AS [LineNum]',
  'FROM',
  '\tITR1 T0',
  'LEFT JOIN',
  '\tOITR T1 ON T1.ReconNum = T0.ReconNum'
].join('\n');

const MAILS = [
  'SELECT',
  '\tT1.CardCode,',
  "\tCASE WHEN T1.U_MailAG IS NOT NULL THEN 'Ja' ELSE 'Nein' END AS [Angebote],",
  '\tCASE',
  "\t\tWHEN T1.U_MailMN IS NOT NULL AND T1.U_MailMN LIKE '%@%' THEN 'Ja' -- Mail für Mahnungen",
  "\t\tWHEN T1.E_Mail IS NOT NULL AND T1.E_Mail LIKE '%@%' THEN 'Ja' -- CompanyMail",
  "\t\tELSE 'Nein'",
  '\tEND AS [Irgendeine E-Mail]',
  'FROM',
  '\tOINV T0',
  'LEFT JOIN',
  '\tOCRD T1 ON T1.CardCode = T0.CardCode',
  'OUTER APPLY (',
  "\tSELECT STRING_AGG(ContactPersonMail, '; ') WITHIN GROUP (ORDER BY ContactPersonMail) AS ContactPersonMails",
  '\tFROM (',
  '\t\tSELECT DISTINCT E_MailL AS ContactPersonMail',
  '\t\tFROM OCPR',
  '\t\tWHERE CardCode = T1.CardCode',
  '\t) AS DistinctContactPersonMail',
  ') AS ContactPersonMailsAgg',
  'WHERE',
  "\tT1.CardType = 'C'",
  "\tAND T0.DocDate >= '2025-01-01'",
  '\t-- AND (T8.CANCELED IS NULL OR T8.CANCELED = \'N\')',
  'GROUP BY',
  '\tT1.CardCode,',
  '\t--T1.CardName,',
  '\tT1.U_MailMN',
  'ORDER BY',
  '\tT1.CardName'
].join('\n');

test('sql: his own layout stays as it is', () => {
  assert.equal(format(RECON), RECON);
  assert.equal(format(MAILS), MAILS);
});

test('sql: a one-line query comes out in his layout', () => {
  assert.equal(format(oneLine(RECON)), RECON);
  const messy = 'select t.name as TableName, STRING_AGG(c.name,\', \') within group (order by ic.key_ordinal) as PrimaryKey ' +
    'from sys.tables t inner join sys.indexes i on t.object_id = i.object_id and i.is_primary_key = 1 group by t.name;';
  assert.equal(format(messy), [
    'SELECT',
    '\tt.name AS TableName,',
    "\tSTRING_AGG(c.name, ', ') WITHIN GROUP (ORDER BY ic.key_ordinal) AS PrimaryKey",
    'FROM',
    '\tsys.tables t',
    'INNER JOIN',
    '\tsys.indexes i ON t.object_id = i.object_id AND i.is_primary_key = 1',
    'GROUP BY',
    '\tt.name;'
  ].join('\n'));
});

test('sql: JOIN conditions split only where the source split them', () => {
  const sql = 'SELECT a FROM JDT1 T0 LEFT JOIN INV6 T2 ON T2.DocEntry = T0.CreatedBy\n AND T2.InstlmntID = T0.SourceLine AND T2.DunnLevel > 0';
  assert.equal(format(sql), [
    'SELECT', '\ta', 'FROM', '\tJDT1 T0', 'LEFT JOIN',
    '\tINV6 T2 ON T2.DocEntry = T0.CreatedBy',
    '\t\tAND T2.InstlmntID = T0.SourceLine AND T2.DunnLevel > 0'
  ].join('\n'));
});

test('sql: views, BETWEEN, subqueries, several statements', () => {
  const out = format("ALTER VIEW [dbo].[v] AS -- note\nSELECT a FROM t WHERE d BETWEEN 1 AND 2 AND x IN (SELECT id FROM y)\nSELECT 1");
  assert.equal(out, [
    'ALTER VIEW [dbo].[v]', 'AS -- note', 'SELECT', '\ta', 'FROM', '\tt', 'WHERE',
    '\td BETWEEN 1 AND 2', '\tAND x IN (', '\t\tSELECT id', '\t\tFROM y', '\t)',
    '', '', 'SELECT', '\t1'
  ].join('\n'));
});

test('sql: long CASE with one WHEN is expanded, short one stays inline', () => {
  const long = "SELECT CASE WHEN T5.Comments LIKE '%Basierend auf Angebote [0-9]%' THEN SUBSTRING(T5.Comments, 1, CHARINDEX('Basierend auf Angebote', T5.Comments) - 1) ELSE T5.Comments END AS [Kommentar] FROM ORDR T5";
  assert.match(format(long), /^SELECT\n\tCASE\n\t\tWHEN .* THEN SUBSTRING\(.*\)\n\t\tELSE T5\.Comments\n\tEND AS \[Kommentar\]\n/);
  assert.equal(format('select case when x = 1 then -1 else 0 end as y from t'), 'SELECT\n\tCASE WHEN x = 1 THEN -1 ELSE 0 END AS y\nFROM\n\tt');
});

test('sql: other styles', () => {
  assert.equal(format(RECON, { style: 'left' }), RECON.replace(/\t/g, ''));
  assert.equal(format(RECON, { indent: '2' }), RECON.replace(/\t/g, '  '));
  assert.equal(format(RECON, { style: 'compact' }).split('\n')[2], 'LEFT JOIN OITR T1 ON T1.ReconNum = T0.ReconNum');
  assert.equal(format(MAILS, { style: 'one' }).split('\n').length, 1);
  assert.match(format(MAILS, { style: 'one' }), /THEN 'Ja' \/\* Mail für Mahnungen \*\/ WHEN/);
  assert.match(format('select a from t', { style: 'standard' }), /^SELECT\n\ta\nFROM\n\tt$/);
  assert.equal(format('select Name from t', { keywordCase: 'keep' }), 'select\n\tName\nfrom\n\tt');
});

test('sql: identifiers, strings and comments are never changed', () => {
  const out = format("select [Order], T0.[Name], N'it''s' as s, \"Desc\" from t -- select from");
  assert.ok(out.includes("[Order],") && out.includes('T0.[Name],') && out.includes("N'it''s' AS s,") && out.includes('"Desc"'));
  assert.ok(out.endsWith('-- select from'));
});

test('sql: bad input gives a clear error', () => {
  assert.throws(() => format('select (a from t'), /Unbalanced/);
  assert.throws(() => format('select a) from t'), /Unbalanced/);
  assert.throws(() => format("select 'abc from t"), /Unclosed string/);
  assert.equal(format('   '), '');
});
