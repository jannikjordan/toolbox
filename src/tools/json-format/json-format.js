/* JSON formatter: pretty print, minify to one line, sort keys, and point at the first error. */
(function (global) {
  'use strict';

  var INDENTS = { tab: '\t', '2': 2, '4': 4 };

  function sortKeys(value) {
    if (Array.isArray(value)) return value.map(sortKeys);
    if (value && typeof value === 'object') {
      var out = {};
      Object.keys(value).sort().forEach(function (key) { out[key] = sortKeys(value[key]); });
      return out;
    }
    return value;
  }

  /*
   * Browsers word JSON.parse errors differently and not all give a position,
   * so a small scanner finds the first bad character for a "line X, column Y" message.
   */
  function findError(text) {
    var i = 0;
    function fail(what) { var e = new Error(what); e.at = i; throw e; }
    function ws() { while (i < text.length && ' \t\n\r'.indexOf(text[i]) !== -1) i++; }
    function literal(word) {
      if (text.slice(i, i + word.length) !== word) fail('Unexpected ' + describe());
      i += word.length;
    }
    function describe() { return i >= text.length ? 'end of input' : 'character "' + text[i] + '"'; }
    function string() {
      i++;
      while (i < text.length && text[i] !== '"') {
        if (text[i] === '\\') {
          i++;
          if (text[i] === 'u') {
            if (!/^[0-9a-fA-F]{4}$/.test(text.slice(i + 1, i + 5))) fail('Bad \\u escape');
            i += 4;
          } else if ('"\\/bfnrt'.indexOf(text[i]) === -1) fail('Bad escape \\' + (text[i] || ''));
        } else if (text.charCodeAt(i) < 32) fail('Line break or control character inside a string');
        i++;
      }
      if (i >= text.length) fail('Unclosed string');
      i++;
    }
    function number() {
      var m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i));
      if (!m) fail('Unexpected ' + describe());
      i += m[0].length;
    }
    function value() {
      ws();
      var ch = text[i];
      if (ch === '{') return object();
      if (ch === '[') return array();
      if (ch === '"') return string();
      if (ch === 't') return literal('true');
      if (ch === 'f') return literal('false');
      if (ch === 'n') return literal('null');
      if (ch === '-' || (ch >= '0' && ch <= '9')) return number();
      if (ch === "'") fail('Single quotes are not allowed, use "');
      fail('Unexpected ' + describe());
    }
    function object() {
      i++; ws();
      if (text[i] === '}') { i++; return; }
      for (;;) {
        ws();
        if (text[i] !== '"') fail(text[i] === '}' ? 'Trailing comma before "}"' : 'Expected a "key" but found ' + describe());
        string(); ws();
        if (text[i] !== ':') fail('Expected ":" but found ' + describe());
        i++; value(); ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === '}') { i++; return; }
        fail('Expected "," or "}" but found ' + describe());
      }
    }
    function array() {
      i++; ws();
      if (text[i] === ']') { i++; return; }
      for (;;) {
        ws();
        if (text[i] === ']') fail('Trailing comma before "]"');
        value(); ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === ']') { i++; return; }
        fail('Expected "," or "]" but found ' + describe());
      }
    }
    try {
      value(); ws();
      if (i < text.length) fail('Unexpected ' + describe() + ' after the end of the JSON');
      return null;
    } catch (e) {
      var before = text.slice(0, e.at).split('\n');
      return { message: e.message, line: before.length, column: before[before.length - 1].length + 1 };
    }
  }

  function format(text, opts) {
    opts = opts || {};
    if (!text.trim()) return '';
    var data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      var err = findError(text);
      throw new Error(err ? err.message + ' (line ' + err.line + ', column ' + err.column + ')' : e.message);
    }
    if (opts.sortKeys) data = sortKeys(data);
    if (opts.minify) return JSON.stringify(data);
    var indent = INDENTS[opts.indent || '2'];
    return JSON.stringify(data, null, indent === undefined ? 2 : indent);
  }

  global.Toolbox.register({
    id: 'json-format',
    name: 'JSON formatter',
    title: 'Format and validate JSON',
    category: 'it',
    icon: 'braces',
    description: 'Pretty print or minify JSON to one line, sort keys, and see exactly where it is broken.',
    keywords: ['json', 'pretty', 'beautify', 'minify', 'one line', 'validate', 'lint', 'sort', 'format', 'formatieren'],
    logic: { format: format, findError: findError },
    render: function (container, ui) {
      var store = global.Toolbox.storage;
      var opts = store.read('json-format.opts', { minify: false, indent: '2', sortKeys: false });
      var io;
      function set(key, value) {
        opts[key] = value;
        store.write('json-format.opts', opts);
        io.update();
      }
      var mode = ui.segmented({
        label: 'Mode',
        options: [{ value: 'format', label: 'Format' }, { value: 'minify', label: 'One line' }],
        value: opts.minify ? 'minify' : 'format',
        onChange: function (value) { set('minify', value === 'minify'); }
      });
      var indent = ui.segmented({
        label: 'Indent',
        options: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }, { value: 'tab', label: 'Tab' }],
        value: opts.indent,
        onChange: function (value) { set('indent', value); }
      });
      var sort = ui.checkbox({ label: 'Sort keys', checked: opts.sortKeys, onChange: function (value) { set('sortKeys', value); } });
      io = ui.textIO(container, {
        placeholder: 'Paste JSON',
        example: '{"name":"Toolbox","tools":["json","sql","qr"],"offline":true,"version":{"major":1,"minor":4}}',
        noWrap: true,
        controls: [mode.el, indent.el, sort.el],
        transform: function (text) {
          try {
            return { ok: true, value: format(text, opts) };
          } catch (e) {
            return { ok: false, error: e.message };
          }
        }
      });
      io.input.focus();
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
