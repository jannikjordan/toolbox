'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Toolbox, root } = require('./load');

require(path.join(root, 'src/ui/highlight.js'));
const hl = Toolbox.highlight;
const join = (tokens) => tokens.map((t) => t[1]).join('');
const typed = (tokens, type) => tokens.filter((t) => t[0] === type).map((t) => t[1]);

test('highlight: tokens join back to the exact input', () => {
  const samples = {
    json: '{\n  "name": "Kiel \\"Nord\\"",\n  "n": -1.5e3,\n  "ok": true,\n  "list": [null, 2]\n}',
    xml: '<?xml version="1.0"?>\n<!-- note -->\n<order id="1" paid=\'no\'>\n  <item sku=A-1/>\n  <![CDATA[a < b]]> &amp; text\n</order>',
    sql: "SELECT c.id, count(o.id) AS n -- total\nFROM \"customers\" c /* all */ WHERE c.name = 'O''Brien' AND x > 10.5;"
  };
  for (const [lang, text] of Object.entries(samples)) assert.equal(join(hl[lang](text)), text, lang);
  assert.equal(join(hl.json('{"broken')), '{"broken');
  assert.equal(join(hl.xml('<a b="1')), '<a b="1');
});

test('highlight: JSON keys, strings, numbers and literals', () => {
  const t = hl.json('{"a": "x", "b": 2, "c": false}');
  assert.deepEqual(typed(t, 'key'), ['"a"', '"b"', '"c"']);
  assert.deepEqual(typed(t, 'str'), ['"x"']);
  assert.deepEqual(typed(t, 'num'), ['2']);
  assert.deepEqual(typed(t, 'lit'), ['false']);
});

test('highlight: XML tags, attributes and comments', () => {
  const t = hl.xml('<a href="x">t</a><!-- c -->');
  assert.deepEqual(typed(t, 'tag'), ['<a', '>', '</a', '>']);
  assert.deepEqual(typed(t, 'attr'), ['href']);
  assert.deepEqual(typed(t, 'str'), ['"x"']);
  assert.deepEqual(typed(t, 'com'), ['<!-- c -->']);
});

test('highlight: SQL keywords, functions, strings and comments', () => {
  const t = hl.sql("select count(id) from t where name = 'a' -- x");
  assert.deepEqual(typed(t, 'kw'), ['select', 'from', 'where']);
  assert.deepEqual(typed(t, 'fn'), ['count']);
  assert.deepEqual(typed(t, 'str'), ["'a'"]);
  assert.deepEqual(typed(t, 'com'), ['-- x']);
});
