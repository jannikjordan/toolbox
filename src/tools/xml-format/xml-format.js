/*
 * XML formatter: pretty print or minify, and report the first broken tag with its line.
 * Own small tokenizer instead of DOMParser so the same logic runs in Node tests
 * and keeps comments, CDATA and attribute order exactly as written.
 */
(function (global) {
  'use strict';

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

  global.Toolbox.register({
    id: 'xml-format',
    name: 'XML formatter',
    title: 'Format and validate XML',
    category: 'it',
    icon: 'file-code',
    description: 'Pretty print or minify XML to one line, and see which tag is broken.',
    keywords: ['xml', 'pretty', 'beautify', 'minify', 'one line', 'validate', 'soap', 'svg', 'format', 'formatieren'],
    logic: { format: format, tokenize: tokenize, check: check },
    render: function (container, ui) {
      var store = global.Toolbox.storage;
      var opts = store.read('xml-format.opts', { minify: false, indent: '2' });
      var io;
      function set(key, value) {
        opts[key] = value;
        store.write('xml-format.opts', opts);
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
      io = ui.textIO(container, {
        placeholder: 'Paste XML',
        example: '<order id="42"><customer>Anna</customer><items><item qty="2">Coffee</item><item qty="1">Cake</item></items></order>',
        noWrap: true,
        controls: [mode.el, indent.el],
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
