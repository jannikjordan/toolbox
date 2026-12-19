/*
 * Format JSON or XML: pretty print or minify, sort JSON keys, and point at the first error.
 * Each format keeps its own small parser in its own scope. XML uses an own tokenizer instead of
 * DOMParser so the same logic runs in Node tests and keeps comments, CDATA and attribute order.
 */
(function (global) {
  'use strict';

  var json = (function () {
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

    return { format: format, findError: findError };
  })();

  var xml = (function () {
    var INDENTS = { tab: '\t', '2': '  ', '4': '    ' };
    var INLINE_TEXT_MAX = 80;

    function lineAt(text, index) {
      return text.slice(0, index).split('\n').length;
    }

    function tokenize(xml) {
      var tokens = [];
      var re = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<![^>]*>|<\/?[^>]*>|[^<]+/g;
      var m;
      var pos = 0;
      while ((m = re.exec(xml)) || pos < xml.length) {
        if (!m) throw new Error('Broken tag "' + xml.slice(pos, pos + 30) + '" (line ' + lineAt(xml, pos) + ')');
        var raw = m[0];
        var at = m.index;
        /* A "<" that starts no complete tag is skipped by the regex: catch it here. */
        if (at > pos) throw new Error('Broken tag "' + xml.slice(pos, pos + 30) + '" (line ' + lineAt(xml, pos) + ')');
        pos = at + raw.length;
        var tok = { raw: raw, at: at };
        if (raw[0] !== '<') tok.type = 'text';
        else if (raw.slice(0, 4) === '<!--') tok.type = raw.slice(-3) === '-->' ? 'comment' : 'bad';
        else if (raw.slice(0, 9) === '<![CDATA[') tok.type = 'cdata';
        else if (raw.slice(0, 2) === '<?') tok.type = 'pi';
        else if (raw.slice(0, 2) === '<!') tok.type = 'doctype';
        else if (raw.slice(-1) !== '>') tok.type = 'bad';
        else if (raw[1] === '/') { tok.type = 'close'; tok.name = raw.slice(2, -1).trim(); }
        else {
          var nm = /^<([^\s/>]+)/.exec(raw);
          if (!nm) { tok.type = 'bad'; } else {
            tok.name = nm[1];
            tok.type = /\/\s*>$/.test(raw) ? 'empty' : 'open';
            tok.raw = normalizeTag(raw, tok.type === 'empty');
          }
        }
        if (tok.type === 'bad') throw new Error('Broken tag "' + raw.slice(0, 30) + '" (line ' + lineAt(xml, at) + ')');
        tokens.push(tok);
      }
      return tokens;
    }

    /* One space between attributes, values untouched. */
    function normalizeTag(raw, selfClosing) {
      var inner = raw.slice(1, selfClosing ? raw.lastIndexOf('/') : -1);
      var parts = inner.match(/[^\s=]+\s*=\s*("[^"]*"|'[^']*'|[^\s"']+)|[^\s]+/g) || [];
      var text = parts.map(function (p) { return p.replace(/\s*=\s*/, '='); }).join(' ');
      return '<' + text + (selfClosing ? ' />' : '>');
    }

    function check(tokens, xml) {
      var stack = [];
      tokens.forEach(function (tok) {
        if (tok.type === 'open') stack.push(tok);
        if (tok.type === 'close') {
          var top = stack.pop();
          if (!top) throw new Error('Closing </' + tok.name + '> without an opening tag (line ' + lineAt(xml, tok.at) + ')');
          if (top.name !== tok.name) {
            throw new Error('Expected </' + top.name + '> (opened on line ' + lineAt(xml, top.at) + ') but found </' + tok.name + '> (line ' + lineAt(xml, tok.at) + ')');
          }
        }
      });
      if (stack.length) {
        var open = stack[stack.length - 1];
        throw new Error('<' + open.name + '> on line ' + lineAt(xml, open.at) + ' is never closed');
      }
    }

    function format(xml, opts) {
      opts = opts || {};
      if (!xml.trim()) return '';
      var tokens = tokenize(xml);
      check(tokens, xml);
      tokens = tokens.filter(function (t) { return t.type !== 'text' || t.raw.trim(); });
      if (opts.minify) {
        return tokens.map(function (t) { return t.type === 'text' ? t.raw.replace(/\s+/g, ' ') : t.raw; }).join('');
      }
      var unit = INDENTS[opts.indent || '2'] || '  ';
      var lines = [];
      var depth = 0;
      for (var i = 0; i < tokens.length; i++) {
        var t = tokens[i];
        var pad = new Array(depth + 1).join(unit);
        var next = tokens[i + 1];
        var after = tokens[i + 2];
        /* <name>short text</name> stays on one line. */
        if (t.type === 'open' && next && next.type === 'text' && after && after.type === 'close' && after.name === t.name) {
          var textLine = t.raw + next.raw.trim() + after.raw;
          if (textLine.length <= INLINE_TEXT_MAX && next.raw.indexOf('\n') === -1) {
            lines.push(pad + textLine);
            i += 2;
            continue;
          }
        }
        if (t.type === 'open' && next && next.type === 'close' && next.name === t.name) {
          lines.push(pad + t.raw + next.raw);
          i += 1;
          continue;
        }
        if (t.type === 'close') {
          depth--;
          pad = new Array(depth + 1).join(unit);
        }
        lines.push(pad + (t.type === 'text' ? t.raw.trim() : t.raw));
        if (t.type === 'open') depth++;
      }
      return lines.join('\n');
    }

    return { format: format, tokenize: tokenize, check: check };
  })();

  /* XML always starts with "<" (after a BOM or whitespace); JSON never does. */
  function detect(text) {
    return /^\uFEFF?\s*</.test(text) ? 'xml' : 'json';
  }

  var EXAMPLES = {
    json: '{"name":"Toolbox","tools":["json","sql","qr"],"offline":true,"version":{"major":1,"minor":4}}',
    xml: '<order id="42"><customer>Anna</customer><items><item qty="2">Coffee</item><item qty="1">Cake</item></items></order>'
  };

  global.Toolbox.register({
    id: 'format',
    name: 'Format JSON or XML',
    title: 'Format and validate JSON or XML',
    category: 'it',
    icon: 'braces',
    description: 'Make JSON or XML readable and find what is broken.',
    keywords: ['json', 'xml', 'json formatter', 'xml formatter', 'pretty', 'beautify', 'minify', 'one line', 'validate', 'lint', 'sort', 'soap', 'svg', 'format', 'formatieren'],
    logic: {
      detect: detect,
      jsonFormat: json.format, findError: json.findError,
      xmlFormat: xml.format, tokenize: xml.tokenize, check: xml.check
    },
    render: function (container, ui) {
      var h = ui.h;
      var store = global.Toolbox.storage;
      var opts = store.read('format.opts', { lang: 'auto', minify: false, indent: '2', sortKeys: false });
      var io;
      function set(key, value) {
        opts[key] = value;
        store.write('format.opts', opts);
        sort.el.hidden = opts.lang === 'xml';
        io.update();
      }
      var lang = ui.segmented({
        label: 'Format',
        options: [{ value: 'auto', label: 'Auto' }, { value: 'json', label: 'JSON' }, { value: 'xml', label: 'XML' }],
        value: opts.lang,
        onChange: function (value) { set('lang', value); }
      });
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
      var sort = ui.checkbox({ label: 'Sort JSON keys', checked: opts.sortKeys, onChange: function (value) { set('sortKeys', value); } });
      sort.el.hidden = opts.lang === 'xml';
      /* Tree view for JSON: the formatted output parsed again, shown in place of the code. */
      var view = store.read('format.view', 'code');
      var tree = null;
      var treeSlot = h('div', { class: 'json-tree-slot', hidden: true });
      var treeBar = ui.toolbar([
        ui.button({ label: 'Expand all', variant: 'ghost', size: 'sm', onClick: function () { if (tree) tree.expandAll(); } }),
        ui.button({ label: 'Collapse all', variant: 'ghost', size: 'sm', onClick: function () { if (tree) tree.collapseAll(); } })
      ]);
      var viewPicker = ui.segmented({
        label: 'View',
        options: [{ value: 'code', label: 'Code' }, { value: 'tree', label: 'Tree' }],
        value: view,
        onChange: function (value) { view = value; store.write('format.view', value); io.update(); }
      });

      function showTree(formatted, isJson) {
        viewPicker.el.hidden = !isJson;
        if (!io) return; // first run happens while textIO is being built; update() runs again below
        var useTree = isJson && view === 'tree' && formatted !== null;
        treeSlot.hidden = !useTree;
        io.output.hidden = useTree;
        if (!useTree) return;
        treeSlot.textContent = '';
        tree = ui.jsonTree(JSON.parse(formatted));
        treeSlot.appendChild(treeBar);
        treeSlot.appendChild(tree.el);
      }

      io = ui.textIO(container, {
        placeholder: 'Paste JSON or XML',
        example: function () { return EXAMPLES[opts.lang === 'xml' ? 'xml' : 'json']; },
        noWrap: true,
        controls: [lang.el, mode.el, indent.el, sort.el, viewPicker.el],
        highlight: function (value, text) {
          return global.Toolbox.highlight[(opts.lang === 'auto' ? detect(text) : opts.lang) === 'xml' ? 'xml' : 'json'](value);
        },
        transform: function (text) {
          var kind = opts.lang === 'auto' ? detect(text) : opts.lang;
          try {
            var value = kind === 'xml' ? xml.format(text, opts) : json.format(text, opts);
            showTree(text.trim() ? value : null, kind !== 'xml');
            return { ok: true, value: value };
          } catch (e) {
            showTree(null, kind !== 'xml');
            return { ok: false, error: (kind === 'xml' ? 'XML: ' : 'JSON: ') + e.message };
          }
        }
      });
      io.output.parentNode.appendChild(treeSlot);
      io.update();
      io.input.focus();
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
