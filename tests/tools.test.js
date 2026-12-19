'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Toolbox } = require('./load');

const logic = (id) => Toolbox.get(id).logic;

test('case converter', () => {
  const { convert } = logic('case');
  assert.equal(convert('Hello World', 'upper'), 'HELLO WORLD');
  assert.equal(convert('Hello World', 'lower'), 'hello world');
  assert.equal(convert('hello wORLD', 'title'), 'Hello World');
  assert.equal(convert('hello world foo', 'camel'), 'helloWorldFoo');
  assert.equal(convert('helloWorld fooBar', 'snake'), 'hello_world_foo_bar');
  assert.equal(convert('Hello World', 'kebab'), 'hello-world');
  assert.equal(convert('max retries', 'constant'), 'MAX_RETRIES');
  assert.equal(convert('grüße aus kiel', 'upper'), 'GRÜSSE AUS KIEL');
  assert.equal(convert('a b\nc d', 'snake'), 'a_b\nc_d');
});

test('base64 round trip with UTF-8 and URL-safe', () => {
  const { base64Encode: encode, base64Decode: decode } = logic('encode');
  assert.equal(encode('Hello'), 'SGVsbG8=');
  assert.equal(decode('SGVsbG8='), 'Hello');
  assert.equal(decode('SGVsbG8'), 'Hello');
  const text = 'Grüße 👋 ?>';
  assert.equal(decode(encode(text)), text);
  assert.equal(decode(encode(text, true)), text);
  assert.ok(!/[+/=]/.test(encode('???>>>', true)));
  assert.throws(() => decode('not base64!'));
});

test('url encode and decode', () => {
  const { urlEncode: encode, urlDecode: decode } = logic('encode');
  assert.equal(encode('a b&c=d'), 'a%20b%26c%3Dd');
  assert.equal(encode('https://x.de/a b?q=1', 'full'), 'https://x.de/a%20b?q=1');
  assert.equal(decode('a+b%20c', true), 'a b c');
  assert.equal(decode('a+b', false), 'a+b');
  assert.throws(() => decode('%E0%A4%A'));
});

test('random string uses only the pool and the right length', () => {
  const { buildPool, generate, entropyBits } = logic('password');
  const pool = buildPool({ digits: true });
  assert.equal(pool, '0123456789');
  const value = generate(pool, 64);
  assert.equal(value.length, 64);
  assert.match(value, /^[0-9]+$/);
  assert.equal(buildPool({ upper: true, digits: true, noLookAlikes: true }).includes('O'), false);
  assert.equal(generate('', 10), '');
  assert.equal(entropyBits(64, 10), 60);
});

test('random string rejects biased values', () => {
  const { generate } = logic('password');
  let call = 0;
  // First value is above the unbiased limit for a pool of 3 and must be skipped.
  const fake = (arr) => { arr.fill(call++ === 0 ? 0xffffffff : 4); arr[1] = 5; return arr; };
  const out = generate('abc', 2, fake);
  assert.equal(out, 'cb');
});

test('markdown tree', () => {
  const { toTree, smartEnter, indentLine } = logic('markdown-edit');
  const input = ['+ root', '    + src', '        + a.js', '    + README.md'].join('\n');
  assert.equal(toTree(input, 'unicode'), ['root', '├── src', '│   └── a.js', '└── README.md'].join('\n'));
  assert.equal(toTree(input, 'ascii'), ['root', '|-- src', '|   \\-- a.js', '\\-- README.md'].join('\n'));
  assert.equal(toTree('- a\n\t- b', 'unicode'), 'a\n└── b');
  assert.deepEqual(smartEnter('- a', 3), { value: '- a\n- ', cursor: 6 });
  assert.deepEqual(indentLine('- a', 1, false), { value: '    - a', cursor: 5 });
  assert.equal(smartEnter('plain', 5), null);
});

test('line wrapper', () => {
  const { wrap, preset } = logic('lines');
  const ids = '252\n264\n\n 266 \r\n269\n';
  assert.equal(wrap(ids, preset('sql-in')), "('252', '264', '266', '269')");
  assert.equal(wrap(ids, preset('sql-num')), '(252, 264, 266, 269)');
  assert.equal(wrap('a\nb', preset('json')), '["a", "b"]');
  assert.equal(wrap('a\nb\nc', preset('quoted')), "'a',\n'b',\n'c'");
  assert.equal(wrap('x', preset('sql-in')), "('x')");
  assert.equal(wrap('a\nb', { prefix: '- ', suffix: ';' }), '- a;\n- b;');
  assert.equal(wrap('a\nb\nc', { prefix: '<', suffix: '>', firstOn: true, firstPrefix: 'F', firstSuffix: 'f', lastOn: true, lastPrefix: 'L', lastSuffix: 'l' }), 'Faf\n<b>\nLcl');
  assert.equal(wrap(' a \n\nb', { trim: false, skipEmpty: false, join: true, separator: '|' }), ' a ||b');
  assert.equal(wrap('\n \n', preset('sql-in')), '');
});

test('json formatter', () => {
  const { jsonFormat: format, findError } = logic('format');
  assert.equal(format('{"b":1,"a":[1,2]}'), '{\n  "b": 1,\n  "a": [\n    1,\n    2\n  ]\n}');
  assert.equal(format('{"b":1,"a":2}', { sortKeys: true, minify: true }), '{"a":2,"b":1}');
  assert.equal(format('{ "a" : { "z": 1, "y": 2 } }', { sortKeys: true, minify: true }), '{"a":{"y":2,"z":1}}');
  assert.equal(format('[1]', { indent: 'tab' }), '[\n\t1\n]');
  assert.equal(format('  '), '');
  assert.throws(() => format('{"a":1,\n"b":}'), /Unexpected character "}" \(line 2, column 5\)/);
  assert.throws(() => format('{"a":1,}'), /Trailing comma before "}"/);
  assert.throws(() => format("{'a':1}"), /Expected a "key"/);
  assert.throws(() => format('[1,2'), /end of input/);
  assert.equal(findError('{"ok": [true, null, -1.5e3, "\\u00e4"]}'), null);
});

test('format detects JSON or XML', () => {
  const { detect } = logic('format');
  assert.equal(detect('  <a/>'), 'xml');
  assert.equal(detect('\uFEFF<?xml version="1.0"?><a/>'), 'xml');
  assert.equal(detect('{"a":1}'), 'json');
  assert.equal(detect('[1]'), 'json');
});

test('xml formatter', () => {
  const { xmlFormat: format } = logic('format');
  const xml = '<?xml version="1.0"?><!-- c --><root a = "1"  b="x y"><item id="1">Hello</item><empty/><e></e><note><![CDATA[a<b]]></note></root>';
  assert.equal(format(xml), [
    '<?xml version="1.0"?>', '<!-- c -->', '<root a="1" b="x y">', '  <item id="1">Hello</item>', '  <empty />',
    '  <e></e>', '  <note>', '    <![CDATA[a<b]]>', '  </note>', '</root>'
  ].join('\n'));
  assert.equal(format(format(xml), { minify: true }), '<?xml version="1.0"?><!-- c --><root a="1" b="x y"><item id="1">Hello</item><empty /><e></e><note><![CDATA[a<b]]></note></root>');
  assert.equal(format('<p>Mixed <b>bold</b> text</p>', { minify: true }), '<p>Mixed <b>bold</b> text</p>');
  assert.equal(format('<a><b>x</b></a>', { indent: 'tab' }), '<a>\n\t<b>x</b>\n</a>');
  assert.throws(() => format('<a>\n<b></a>'), /Expected <\/b> \(opened on line 2\) but found <\/a> \(line 2\)/);
  assert.throws(() => format('<a>'), /never closed/);
  assert.throws(() => format('</a>'), /without an opening tag/);
  assert.throws(() => format('<a></a><b'), /Broken tag "<b"/);
  assert.equal(format(' '), '');
});

test('line tools', () => {
  const { apply } = logic('lines');
  const text = ' b \n10\n\na\n2\nb\nA\n';
  assert.equal(apply(text, { trim: true, removeEmpty: true, unique: true }).text, 'b\n10\na\n2\nA');
  assert.equal(apply(text, { trim: true, removeEmpty: true, unique: true, sort: 'asc', numeric: true }).text, '2\n10\na\nA\nb');
  assert.equal(apply(text, { trim: true, removeEmpty: true, unique: true, ignoreCase: true, sort: 'desc' }).text, 'b\na\n2\n10');
  assert.equal(apply('x\ny\nx\nx', { count: true }).text, '3\tx\n1\ty');
  assert.equal(apply('c\nb\na', { reverse: true }).text, 'a\nb\nc');
  assert.equal(apply('', { unique: true }).text, '');
});

test('compare lists', () => {
  const { compareLists } = logic('compare');
  const r = compareLists('252\n264\n266\n264', ' 266\n268\n252');
  assert.deepEqual(r, { onlyA: ['264'], onlyB: ['268'], both: ['252', '266'] });
  assert.deepEqual(compareLists('Kiel', 'kiel', { ignoreCase: true }).both, ['Kiel']);
  assert.deepEqual(compareLists('Kiel', 'kiel').onlyA, ['Kiel']);
});

test('passphrase generator', () => {
  globalThis.ToolboxWordlists = { effLarge: require('../src/vendor/eff-wordlist/eff-large-wordlist.js') };
  const { passphrase: generate, passphraseBits: entropyBits, randomIndex } = logic('password');
  assert.equal(globalThis.ToolboxWordlists.effLarge.length, 7776);
  const phrase = generate({ words: 5, separator: 'dash', capitalize: true, number: false });
  const parts = phrase.split('-');
  assert.ok(parts.length >= 5, phrase);
  assert.ok(/^[A-Z]/.test(phrase));
  assert.match(generate({ words: 4, separator: 'none', capitalize: false, number: true }), /^[a-z-]*\d[a-z-]*$/);
  assert.equal(entropyBits({ words: 5 }), 65);
  /* Values above the unbiased limit are thrown away. */
  const values = [0xFFFFFFFF, 7];
  assert.equal(randomIndex(10, (arr) => { arr[0] = values.shift(); }), 7);
});

test('case converter shows every case at once', () => {
  const all = logic('case').convertAll('max retries');
  assert.equal(all.length, 8);
  assert.deepEqual(all.find((r) => r.value === 'kebab'), { value: 'kebab', label: 'kebab-case', text: 'max-retries' });
});

test('base64 decode shows files instead of text', () => {
  const { decodeBase64, dataUrl, base64Encode } = logic('encode');
  const png = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0]).toString('base64');
  assert.equal(decodeBase64(png).file.ext, 'png');
  assert.equal(decodeBase64('data:image/png;base64,' + png).file.ext, 'png');
  assert.equal(decodeBase64(Buffer.from('%PDF-1.7').toString('base64')).file.ext, 'pdf');
  assert.equal(decodeBase64(Buffer.from([0xC3, 0x28, 0xFF]).toString('base64')).file.ext, 'bin');
  assert.deepEqual(decodeBase64(base64Encode('Grüße')), { text: 'Grüße' });
  const svg = decodeBase64(base64Encode('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"></svg>'));
  assert.equal(svg.file.ext, 'svg');
  assert.ok(svg.text.startsWith('<?xml'));
  assert.equal(dataUrl('image/png', new Uint8Array([1, 2, 3])), 'data:image/png;base64,AQID');
});

test('password: rough time to guess', () => {
  const { crackTime } = logic('password');
  assert.equal(crackTime(20), 'less than a second');
  assert.equal(crackTime(40), '55 seconds');
  assert.match(crackTime(64), /years/);
  assert.equal(crackTime(140), 'longer than the universe is old');
});

test('uuid: anatomy marks time, version and variant', () => {
  const u = Toolbox.get('uuid').logic;
  const v7 = u.inspect('01890a5d-ac96-774b-bcce-b302099a8057');
  const runs = u.anatomy(v7);
  assert.equal(runs.map((r) => r[1]).join(''), v7.canonical);
  assert.deepEqual(runs.slice(0, 5), [['time', '01890a5d'], ['sep', '-'], ['time', 'ac96'], ['sep', '-'], ['version', '7']]);
  assert.ok(runs.some((r) => r[0] === 'variant' && r[1] === 'b'));
  const v4 = u.anatomy(u.inspect('f47ac10b-58cc-4372-a567-0e02b2c3d479'));
  assert.ok(!v4.some((r) => r[0] === 'time'));
  const v1 = u.anatomy(u.inspect('c232ab00-9414-11ec-b3c8-9f6bdeced846'));
  assert.deepEqual(v1[v1.length - 1], ['node', '9f6bdeced846']);
});

test('lines: changes marks empty, duplicate and trimmed lines', () => {
  const l = Toolbox.get('lines').logic;
  const opts = { trim: true, removeEmpty: true, unique: true };
  const c = l.changes('  banana\napple\n\napple\nApple', opts);
  assert.deepEqual(c.lines.map((x) => x.status), ['trimmed', 'kept', 'empty', 'duplicate', 'kept']);
  assert.equal(l.changeSummary(c), '2 removed, 1 trimmed');
  assert.equal(l.changes('a\nA', Object.assign({ ignoreCase: true }, opts)).removed.duplicate, 1);
  assert.equal(l.changeSummary(l.changes('a\nb', opts)), 'Nothing removed');
});
