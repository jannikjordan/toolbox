/*
 * Line tools, two modes on text with one item per line.
 * Clean up: trim, drop empty lines, remove duplicates, sort, reverse or count duplicates, in one pass.
 * Wrap: put text before and after every line, with its own rules for the first and last line,
 * a separator between lines, and an option to join all into one line (for example a SQL IN list).
 */
(function (global) {
  'use strict';

  function splitLines(text) {
    return text.split(/\r\n|\r|\n/);
  }

  function compare(a, b, o) {
    return a.localeCompare(b, undefined, { numeric: !!o.numeric, sensitivity: o.ignoreCase ? 'base' : 'variant' });
  }

  /*
   * opts: trim, removeEmpty, unique, sort ('none' | 'asc' | 'desc'), reverse, count, ignoreCase, numeric.
   * Order is fixed: trim, drop empty, count or unique, sort, reverse.
   */
  function apply(text, opts) {
    var o = opts || {};
    var lines = splitLines(text);
    if (text === '') return { text: '', count: 0 };
    if (o.trim) lines = lines.map(function (l) { return l.trim(); });
    if (o.removeEmpty) lines = lines.filter(function (l) { return l.trim() !== ''; });
    var key = function (l) { return o.ignoreCase ? l.toLowerCase() : l; };
    if (o.count) {
      var counts = {};
      var order = [];
      lines.forEach(function (l) {
        var k = key(l);
        if (!(k in counts)) { counts[k] = { line: l, n: 0 }; order.push(k); }
        counts[k].n++;
      });
      var entries = order.map(function (k) { return counts[k]; });
      if (o.sort === 'asc' || o.sort === 'desc') {
        var sign = o.sort === 'desc' ? -1 : 1;
        entries.sort(function (a, b) { return compare(a.line, b.line, o) * sign; });
      } else {
        entries.sort(function (a, b) { return b.n - a.n; });
      }
      if (o.reverse) entries.reverse();
      return { text: entries.map(function (e) { return e.n + '\t' + e.line; }).join('\n'), count: entries.length };
    }
    if (o.unique) {
      var seen = {};
      lines = lines.filter(function (l) {
        var k = key(l);
        if (seen[k]) return false;
        seen[k] = true;
        return true;
      });
    }
    if (o.sort === 'asc') lines.sort(function (a, b) { return compare(a, b, o); });
    if (o.sort === 'desc') lines.sort(function (a, b) { return compare(b, a, o); });
    if (o.reverse) lines.reverse();
    return { text: lines.join('\n'), count: lines.length };
  }

  /*
   * What Clean up does to each input line, in input order: kept, trimmed (kept, spaces removed),
   * empty or duplicate (both removed). Sorting and reversing do not drop lines, so they are left out.
   */
  function changes(text, opts) {
    var o = opts || {};
    if (text === '') return { lines: [], removed: { empty: 0, duplicate: 0 }, trimmed: 0 };
    var key = function (l) { return o.ignoreCase ? l.toLowerCase() : l; };
    var seen = {};
    var out = { lines: [], removed: { empty: 0, duplicate: 0 }, trimmed: 0 };
    splitLines(text).forEach(function (raw) {
      var line = o.trim ? raw.trim() : raw;
      var status = line !== raw ? 'trimmed' : 'kept';
      if (o.removeEmpty && line.trim() === '') status = 'empty';
      else if (o.unique || o.count) {
        var k = key(line);
        if (seen[k]) status = 'duplicate';
        seen[k] = true;
      }
      if (status === 'empty' || status === 'duplicate') out.removed[status]++;
      if (status === 'trimmed') out.trimmed++;
      out.lines.push({ line: raw, status: status });
    });
    return out;
  }

  /* Short note for the panel header, like "3 removed, 1 trimmed". */
  function changeSummary(c) {
    var removed = c.removed.duplicate + c.removed.empty;
    var text = removed ? removed + ' removed' : 'Nothing removed';
    if (c.trimmed) text += ', ' + c.trimmed + ' trimmed';
    return text;
  }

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

  function renderClean(container, ui) {
      var store = global.Toolbox.storage;
      var opts = store.read('line-tools.opts', {
        trim: true, removeEmpty: true, unique: true, sort: 'none', reverse: false, count: false, ignoreCase: false, numeric: true
      });
      var io;
      function set(key, value) {
        opts[key] = value;
        store.write('line-tools.opts', opts);
        io.update();
      }
      function check(key, label) {
        return ui.checkbox({ label: label, checked: opts[key], onChange: function (value) { set(key, value); } }).el;
      }
      var sort = ui.segmented({
        label: 'Sort',
        options: [{ value: 'none', label: 'Keep order' }, { value: 'asc', label: 'A to Z' }, { value: 'desc', label: 'Z to A' }],
        value: opts.sort,
        onChange: function (value) { set('sort', value); }
      });
      container.appendChild(ui.stack([
        ui.toolbar([sort.el, check('numeric', 'Numbers as numbers (2 before 10)'), check('ignoreCase', 'Ignore case')]),
        ui.toolbar([
          check('trim', 'Trim spaces'), check('removeEmpty', 'Remove empty lines'), check('unique', 'Remove duplicates'),
          check('reverse', 'Reverse'), check('count', 'Count duplicates')
        ])
      ]));
      var changeView = ui.codeView({ ariaLabel: 'What changed', placeholder: 'Removed and trimmed lines are marked here' });
      var changePanel = ui.panel({ title: 'Changes', fill: true, body: changeView });
      var MARK = { kept: null, trimmed: 'line-trim', empty: 'line-del', duplicate: 'line-del' };
      function showChanges(text) {
        var c = changes(text, opts);
        changePanel.setMeta(text ? changeSummary(c) : '');
        if (!text) { changeView.value = ''; return; }
        var tokens = [];
        c.lines.forEach(function (l, i) {
          if (i) tokens.push([null, '\n']);
          tokens.push([MARK[l.status], l.status === 'empty' && l.line.trim() === '' ? '(empty line)' : l.line]);
        });
        changeView.setTokens(tokens);
      }
      io = ui.textIO(container, {
        between: changePanel.el,
        placeholder: 'One item per line',
        example: '  banana\napple\n\ncherry\napple\nbanana  \ndate',
        noWrap: true,
        transform: function (text) {
          showChanges(text);
          var result = apply(text, opts);
          return { ok: true, value: result.text };
        }
      });
      io.input.focus();
  }

  function renderWrap(container, ui) {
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

  global.Toolbox.register({
    id: 'lines',
    name: 'Line tools',
    title: 'Clean up or wrap lines',
    category: 'text',
    icon: 'list-filter',
    description: 'Sort lines, remove duplicates, or add text around each line.',
    keywords: ['line tools', 'line wrapper', 'clean up lines', 'wrap every line', 'sort', 'unique', 'dedupe', 'duplicates', 'distinct', 'empty lines', 'trim', 'reverse', 'count', 'lines', 'prefix', 'suffix', 'sql', 'in', 'quote', 'join', 'list', 'comma', 'wrap', 'remove duplicates', 'doppelte', 'sortieren', 'zeilen', 'leerzeilen', 'komma', 'anführungszeichen'],
    logic: { apply: apply, changes: changes, changeSummary: changeSummary, wrap: wrap, preset: preset },
    render: function (container, ui) {
      var store = global.Toolbox.storage;
      var kind = store.read('lines.kind', 'clean');
      var body = ui.h('div', { class: 'page-body' });

      function show() {
        body.textContent = '';
        (kind === 'wrap' ? renderWrap : renderClean)(body, ui);
      }

      var picker = ui.segmented({
        label: 'Mode',
        options: [{ value: 'clean', label: 'Clean up' }, { value: 'wrap', label: 'Wrap every line' }],
        value: kind,
        onChange: function (value) { kind = value; store.write('lines.kind', value); show(); }
      });
      container.appendChild(ui.toolbar([picker.el]));
      container.appendChild(body);
      show();
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
