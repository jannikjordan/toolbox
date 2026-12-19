/*
 * JSON, YAML and XML side by side: edit any one and the other two follow.
 * XML mapping (the common convention): attributes become "@name", text next to
 * attributes or children becomes "#text", repeated elements become arrays.
 * XML values stay strings, so nothing like "007" or "1.10" gets changed on the way.
 */
(function (global) {
  'use strict';

  var ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

  function yaml() {
    if (!global.jsyaml) throw new Error('js-yaml (src/vendor/js-yaml) is not loaded');
    return global.jsyaml;
  }

  function xmlTools() {
    var tool = global.Toolbox.get('format');
    if (!tool) throw new Error('XML formatter is not loaded');
    return { format: tool.logic.xmlFormat, tokenize: tool.logic.tokenize, check: tool.logic.check };
  }

  function decodeEntities(text) {
    return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, function (all, code) {
      if (code[0] === '#') {
        var n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
      }
      return Object.prototype.hasOwnProperty.call(ENTITIES, code) ? ENTITIES[code] : all;
    });
  }

  function escapeXml(text, inAttribute) {
    var out = String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return inAttribute ? out.replace(/"/g, '&quot;') : out;
  }

  function parseAttributes(raw) {
    var attrs = [];
    var re = /([^\s=<>\/]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
    var inner = raw.replace(/^<[^\s\/>]+/, '');
    var m;
    while ((m = re.exec(inner))) attrs.push([m[1], decodeEntities(m[3] !== undefined ? m[3] : m[4])]);
    return attrs;
  }

  /* Collapse a parsed element into its JSON value. Names that appear more than once become arrays. */
  function elementValue(el) {
    var text = el.text.trim();
    if (!el.attrs.length && !el.children.length) return text === '' ? '' : el.text;
    var out = {};
    var counts = {};
    el.attrs.forEach(function (a) { out['@' + a[0]] = a[1]; });
    el.children.forEach(function (child) { counts[child.name] = (counts[child.name] || 0) + 1; });
    el.children.forEach(function (child) {
      var value = elementValue(child);
      if (counts[child.name] > 1) (out[child.name] = out[child.name] || []).push(value);
      else out[child.name] = value;
    });
    if (text !== '') out['#text'] = text;
    return out;
  }

  function xmlToValue(xml) {
    var tools = xmlTools();
    var tokens = tools.tokenize(xml);
    tools.check(tokens, xml);
    var root = { children: [], text: '', attrs: [] };
    var stack = [root];
    tokens.forEach(function (tok) {
      var top = stack[stack.length - 1];
      if (tok.type === 'open' || tok.type === 'empty') {
        var el = { name: tok.name, attrs: parseAttributes(tok.raw), children: [], text: '' };
        top.children.push(el);
        if (tok.type === 'open') stack.push(el);
      } else if (tok.type === 'close') {
        stack.pop();
      } else if (tok.type === 'text') {
        top.text += decodeEntities(tok.raw);
      } else if (tok.type === 'cdata') {
        top.text += tok.raw.slice(9, -3);
      }
    });
    if (root.text.trim() !== '') throw new Error('Text outside the root element');
    if (root.children.length !== 1) throw new Error(root.children.length ? 'XML needs exactly one root element' : 'No XML element found');
    var out = {};
    out[root.children[0].name] = elementValue(root.children[0]);
    return out;
  }

  /* Turn any JSON key into a valid XML element name. */
  function xmlName(key) {
    var name = String(key).replace(/[^A-Za-z0-9_.\-:À-￿]/g, '_');
    if (!/^[A-Za-z_À-￿]/.test(name)) name = '_' + name;
    return name;
  }

  function scalarText(value) {
    return value === null || value === undefined ? '' : String(value);
  }

  function element(name, value, pad, step, lines) {
    var tag = xmlName(name);
    if (Array.isArray(value)) {
      value.forEach(function (item) { element(name, item, pad, step, lines); });
      return;
    }
    if (value === null || typeof value !== 'object') {
      var text = scalarText(value);
      lines.push(pad + (text === '' ? '<' + tag + ' />' : '<' + tag + '>' + escapeXml(text) + '</' + tag + '>'));
      return;
    }
    var attrs = '';
    var text2 = '';
    var children = [];
    Object.keys(value).forEach(function (key) {
      if (key[0] === '@' && key.length > 1 && (value[key] === null || typeof value[key] !== 'object')) {
        attrs += ' ' + xmlName(key.slice(1)) + '="' + escapeXml(scalarText(value[key]), true) + '"';
      } else if (key === '#text') {
        text2 = scalarText(value[key]);
      } else {
        children.push(key);
      }
    });
    if (!children.length) {
      lines.push(pad + (text2 === '' ? '<' + tag + attrs + ' />' : '<' + tag + attrs + '>' + escapeXml(text2) + '</' + tag + '>'));
      return;
    }
    lines.push(pad + '<' + tag + attrs + '>');
    if (text2 !== '') lines.push(pad + step + escapeXml(text2));
    children.forEach(function (key) { element(key, value[key], pad + step, step, lines); });
    lines.push(pad + '</' + tag + '>');
  }

  /* One key at the top becomes the root element; anything else is wrapped in <root>. */
  function valueToXml(value, indent) {
    var step = indent || '  ';
    var lines = ['<?xml version="1.0" encoding="UTF-8"?>'];
    var keys = value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value) : [];
    if (keys.length === 1 && keys[0][0] !== '@' && keys[0] !== '#text' && !Array.isArray(value[keys[0]])) {
      element(keys[0], value[keys[0]], '', step, lines);
    } else if (Array.isArray(value)) {
      element('root', { item: value }, '', step, lines);
    } else {
      element('root', value, '', step, lines);
    }
    return lines.join('\n') + '\n';
  }

  /* JSON.parse messages differ per browser; the JSON formatter scanner gives line and column everywhere. */
  function jsonError(text, err) {
    var json = global.Toolbox.get('format');
    var found = json ? json.logic.findError(text) : null;
    return found ? found.message + ' (line ' + found.line + ', column ' + found.column + ')' : err.message;
  }

  /* Parse text in one format to a plain value. Throws an Error with a readable message. */
  function parse(format, text) {
    if (!text.trim()) throw new Error('Nothing to convert yet.');
    if (format === 'json') {
      try { return JSON.parse(text); } catch (e) { throw new Error(jsonError(text, e)); }
    }
    if (format === 'yaml') {
      try { return yaml().load(text); } catch (e) { throw new Error(String(e.message).split('\n')[0]); }
    }
    return xmlToValue(text);
  }

  /* opts: indent (number of spaces). */
  function stringify(format, value, opts) {
    var spaces = (opts && opts.indent) || 2;
    if (format === 'json') return JSON.stringify(value, null, spaces) + '\n';
    if (format === 'yaml') return yaml().dump(value, { indent: spaces, lineWidth: -1, noRefs: true });
    return valueToXml(value, new Array(spaces + 1).join(' '));
  }

  /* From one format to all three. Returns { json, yaml, xml } or throws. */
  function convert(from, text, opts) {
    var value = parse(from, text);
    return { json: stringify('json', value, opts), yaml: stringify('yaml', value, opts), xml: stringify('xml', value, opts) };
  }

  var SAMPLE = '{\n  "order": {\n    "@id": "1001",\n    "customer": "Kiel GmbH",\n    "items": {\n      "item": [\n' +
    '        { "@sku": "A-1", "name": "Cable", "qty": "2" },\n        { "@sku": "B-7", "name": "Switch", "qty": "1" }\n' +
    '      ]\n    }\n  }\n}\n';

  global.Toolbox.register({
    id: 'data-convert',
    name: 'JSON / YAML / XML',
    title: 'JSON, YAML and XML converter',
    category: 'data',
    icon: 'arrow-left-right',
    description: 'Convert between JSON, YAML and XML as you type.',
    keywords: ['json', 'yaml', 'yml', 'xml', 'convert', 'converter', 'transform', 'config', 'umwandeln'],
    logic: { parse: parse, stringify: stringify, convert: convert, xmlToValue: xmlToValue, valueToXml: valueToXml, xmlName: xmlName },
    render: function (container, ui) {
      var h = ui.h;
      var store = global.Toolbox.storage;
      var opts = store.read('data-convert.options', { indent: 2 });
      var formats = [{ id: 'json', title: 'JSON' }, { id: 'yaml', title: 'YAML' }, { id: 'xml', title: 'XML' }];
      var boxes = {};
      var panels = {};
      var source = 'json';
      var timer = null;
      var status = h('p', { class: 'muted' });
      var example = ui.exampleButton(function () { source = 'json'; boxes.json.value = SAMPLE; run(); });

      /* The example only helps on an empty page, so hide it as soon as any box has text. */
      function syncExample() {
        example.hidden = formats.some(function (f) { return boxes[f.id].value; });
      }

      function run() {
        syncExample();
        var text = boxes[source].value;
        formats.forEach(function (f) { panels[f.id].setMeta(''); });
        try {
          var out = convert(source, text, opts);
          formats.forEach(function (f) { if (f.id !== source) boxes[f.id].value = out[f.id]; });
          panels[source].setMeta('source');
          status.textContent = 'Converted from ' + source.toUpperCase() + '.';
          status.className = 'muted';
        } catch (err) {
          panels[source].setMeta('error');
          status.textContent = source.toUpperCase() + ': ' + err.message;
          status.className = 'muted is-error';
        }
      }

      var columns = formats.map(function (f) {
        var box = ui.textarea({
          noWrap: true, ariaLabel: f.title,
          placeholder: 'Paste ' + f.title + ' here',
          onInput: function () { source = f.id; syncExample(); clearTimeout(timer); timer = setTimeout(run, 200); }
        });
        boxes[f.id] = box;
        var panel = ui.panel({
          title: f.title, fill: true, body: box,
          actions: ui.toolbar([
            ui.button({ label: 'Clear', variant: 'ghost', size: 'sm', onClick: function () { box.value = ''; syncExample(); box.focus(); } }),
            ui.copyButton(function () { return box.value; }, { variant: 'ghost' })
          ])
        });
        panels[f.id] = panel;
        return panel.el;
      });

      var indent = ui.segmented({
        label: 'Indent',
        options: [{ value: 2, label: '2 spaces' }, { value: 4, label: '4 spaces' }],
        value: opts.indent,
        onChange: function (v) { opts.indent = v; store.write('data-convert.options', opts); run(); }
      });

      container.appendChild(ui.toolbar([indent.el, ui.wrapToggle(formats.map(function (f) { return boxes[f.id]; })), example, status]));
      container.appendChild(h('div', { class: 'grid-3' }, columns));
      container.appendChild(h('p', { class: 'muted' },
        'XML: attributes become "@name", text next to attributes or children becomes "#text", repeated elements become a list. Values from XML stay text.'));
      boxes.json.value = SAMPLE;
      run();
      return function () { clearTimeout(timer); };
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
