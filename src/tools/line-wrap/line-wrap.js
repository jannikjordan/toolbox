/*
 * Line wrapper: put text before and after every line, with its own rules for the
 * first and last line, a separator between lines, and an option to join all into one line.
 * Typical use: a column of IDs into a SQL IN list.
 */
(function (global) {
  'use strict';

  var DEFAULTS = {
    prefix: '', suffix: '', separator: '',
    firstOn: false, firstPrefix: '', firstSuffix: '',
    lastOn: false, lastPrefix: '', lastSuffix: '',
    join: false, trim: true, skipEmpty: true
  };

  var PRESETS = {
    'sql-in': { prefix: "'", suffix: "'", separator: ', ', firstOn: true, firstPrefix: "('", firstSuffix: "'", lastOn: true, lastPrefix: "'", lastSuffix: "')", join: true },
    'sql-num': { prefix: '', suffix: '', separator: ', ', firstOn: true, firstPrefix: '(', firstSuffix: '', lastOn: true, lastPrefix: '', lastSuffix: ')', join: true },
    'json': { prefix: '"', suffix: '"', separator: ', ', firstOn: true, firstPrefix: '["', firstSuffix: '"', lastOn: true, lastPrefix: '"', lastSuffix: '"]', join: true },
    'quoted': { prefix: "'", suffix: "'", separator: ',', firstOn: false, lastOn: false, join: false }
  };

  function withDefaults(opts) {
    var out = {};
    Object.keys(DEFAULTS).forEach(function (key) {
      out[key] = opts && key in opts ? opts[key] : DEFAULTS[key];
    });
    return out;
  }

  function preset(name) {
    return withDefaults(PRESETS[name]);
  }

  /* A single line counts as first and last: the outer parts win (prefix of first, suffix of last). */
  function wrapLine(line, index, count, o) {
    var isFirst = index === 0;
    var isLast = index === count - 1;
    var before = isFirst && o.firstOn ? o.firstPrefix : isLast && o.lastOn ? o.lastPrefix : o.prefix;
    var after = isLast && o.lastOn ? o.lastSuffix : isFirst && o.firstOn ? o.firstSuffix : o.suffix;
    return before + line + after;
  }

  function wrap(text, opts) {
    var o = withDefaults(opts);
    var lines = text.split(/\r\n|\r|\n/);
    if (o.trim) lines = lines.map(function (line) { return line.trim(); });
    if (o.skipEmpty) lines = lines.filter(function (line) { return line !== ''; });
    if (!lines.length) return '';
    var wrapped = lines.map(function (line, i) { return wrapLine(line, i, lines.length, o); });
    return wrapped.join(o.separator + (o.join ? '' : '\n'));
  }

  global.Toolbox.register({
    id: 'line-wrap',
    name: 'Wrap every line',
    title: 'Wrap lines with prefix and suffix',
    category: 'text',
    icon: 'text-wrap',
    description: 'Add text before and after every line, handle the first and last line, keep lines or join them into one. For SQL IN lists and more.',
    keywords: ['line wrapper', 'prefix', 'suffix', 'sql', 'in', 'quote', 'join', 'lines', 'list', 'comma', 'wrap', 'zeilen', 'komma', 'anführungszeichen'],
    logic: { wrap: wrap, preset: preset },
    render: function (container, ui) {
      var h = ui.h;
      var store = global.Toolbox.storage;
      var opts = withDefaults(store.read('line-wrap.opts', PRESETS['sql-in']));
      var inputs = {};
      var checks = {};
      var io;

      function changed() {
        store.write('line-wrap.opts', opts);
        firstFields.hidden = !opts.firstOn;
        lastFields.hidden = !opts.lastOn;
        io.update();
      }

      function text(key, label) {
        var field = ui.textField({
          label: label,
          value: opts[key],
          onInput: function (value) { opts[key] = value; changed(); }
        });
        inputs[key] = field;
        return field.el;
      }

      function check(key, label) {
        var box = ui.checkbox({ label: label, checked: opts[key], onChange: function (value) { opts[key] = value; changed(); } });
        checks[key] = box;
        return box.el;
      }

      /* Presets fill the fields; editing any field afterwards is a custom setup. */
      function applyPreset(name) {
        opts = preset(name);
        Object.keys(inputs).forEach(function (key) { inputs[key].set(opts[key]); });
        Object.keys(checks).forEach(function (key) { checks[key].input.checked = opts[key]; });
        changed();
      }

      var presets = ui.toolbar([
        h('span', { class: 'field__label' }, 'Presets'),
        ui.button({ label: "SQL IN ('a', 'b')", variant: 'secondary', size: 'sm', onClick: function () { applyPreset('sql-in'); } }),
        ui.button({ label: 'SQL IN (1, 2)', variant: 'secondary', size: 'sm', onClick: function () { applyPreset('sql-num'); } }),
        ui.button({ label: 'JSON array', variant: 'secondary', size: 'sm', onClick: function () { applyPreset('json'); } }),
        ui.button({ label: "'quoted',", variant: 'secondary', size: 'sm', onClick: function () { applyPreset('quoted'); } })
      ]);

      var allFields = ui.fieldGrid([text('prefix', 'Before each line'), text('suffix', 'After each line'), text('separator', 'Between lines')]);
      var firstFields = ui.fieldGrid([text('firstPrefix', 'Before first line'), text('firstSuffix', 'After first line')]);
      var lastFields = ui.fieldGrid([text('lastPrefix', 'Before last line'), text('lastSuffix', 'After last line')]);

      container.appendChild(ui.stack([
        presets,
        allFields,
        ui.toolbar([check('firstOn', 'Different first line'), check('lastOn', 'Different last line')]),
        firstFields,
        lastFields,
        ui.toolbar([check('join', 'Join into one line'), check('trim', 'Trim spaces'), check('skipEmpty', 'Skip empty lines')])
      ]));

      io = ui.textIO(container, {
        placeholder: 'One value per line',
        example: 'alpha\nbeta\ngamma',
        transform: function (value) { return { ok: true, value: wrap(value, opts) }; }
      });
      firstFields.hidden = !opts.firstOn;
      lastFields.hidden = !opts.lastOn;
      io.input.focus();
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
