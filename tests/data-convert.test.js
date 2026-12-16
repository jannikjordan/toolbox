'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Toolbox, root } = require('./load');

globalThis.jsyaml = require(path.join(root, 'src/vendor/js-yaml/js-yaml.min.js'));
const dc = Toolbox.get('data-convert').logic;

test('data-convert: XML to JSON with attributes, text and lists', () => {
  const xml = '<?xml version="1.0"?>\n<!-- c -->\n<order id="1001"><customer>Kiel &amp; Co</customer>' +
    '<item sku="A-1">Cable</item><item sku="B-7">Switch</item><note/><zip>024</zip><![CDATA[]]></order>';
  assert.deepEqual(dc.xmlToValue(xml), {
    order: {
      '@id': '1001',
      customer: 'Kiel & Co',
      item: [{ '@sku': 'A-1', '#text': 'Cable' }, { '@sku': 'B-7', '#text': 'Switch' }],
      note: '',
      zip: '024'
    }
  });
});

test('data-convert: JSON to XML escapes and wraps', () => {
  assert.equal(dc.valueToXml({ a: { '@x': 'q"<', b: [1, 2], c: null, '#text': 'hi & bye' } }),
    '<?xml version="1.0" encoding="UTF-8"?>\n<a x="q&quot;&lt;">\n  hi &amp; bye\n  <b>1</b>\n  <b>2</b>\n  <c />\n</a>\n');
  assert.match(dc.valueToXml([1, 2]), /<root>\n  <item>1<\/item>\n  <item>2<\/item>\n<\/root>/);
  assert.match(dc.valueToXml({ a: 1, b: 2 }), /^<\?xml[^\n]*\n<root>/);
  assert.equal(dc.xmlName('first name'), 'first_name');
  assert.equal(dc.xmlName('1st'), '_1st');
});

test('data-convert: round trips between all three', () => {
  const json = '{"order":{"@id":"1","items":{"item":[{"name":"a","qty":"2"},{"name":"b","qty":"1"}]},"note":"Grüße"}}';
  const all = dc.convert('json', json);
  assert.deepEqual(dc.parse('yaml', all.yaml), JSON.parse(json));
  assert.deepEqual(dc.parse('xml', all.xml), JSON.parse(json));
  const again = dc.convert('xml', all.xml);
  assert.equal(again.xml, all.xml);
  assert.equal(again.json, all.json);
});

test('data-convert: YAML keeps types, indent option', () => {
  const out = dc.convert('yaml', 'a: 1\nb: [x, true]\nc: "007"\n', { indent: 4 });
  assert.equal(out.json, '{\n    "a": 1,\n    "b": [\n        "x",\n        true\n    ],\n    "c": "007"\n}\n');
});

test('data-convert: clear errors', () => {
  assert.throws(() => dc.parse('json', '{"a": 1,}'), /Trailing comma before "}" \(line 1, column 9\)/);
  assert.throws(() => dc.parse('yaml', 'a: ['), /flow collection/);
  assert.throws(() => dc.parse('xml', '<a><b></a>'), /Expected <\/b>/);
  assert.throws(() => dc.parse('xml', '<a/><b/>'), /one root/);
  assert.throws(() => dc.parse('json', '   '), /Nothing/);
});
