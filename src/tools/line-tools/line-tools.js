/* Line tools: trim, drop empty lines, remove duplicates, sort, reverse or count duplicates, in one pass. */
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

  global.Toolbox.register({
    id: 'line-tools',
    name: 'Clean up lines',
    title: 'Sort, dedupe and clean lines',
    category: 'text',
    icon: 'list-filter',
    description: 'Trim lines, remove empty lines and duplicates, sort, reverse, or count how often each line appears.',
    keywords: ['line tools', 'sort', 'unique', 'dedupe', 'duplicates', 'distinct', 'empty lines', 'trim', 'reverse', 'count', 'lines', 'remove duplicates', 'doppelte', 'sortieren', 'zeilen', 'leerzeilen'],
    logic: { apply: apply },
    render: function (container, ui) {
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
      io = ui.textIO(container, {
        placeholder: 'One item per line',
        example: '  banana\napple\n\ncherry\napple\nbanana  \ndate',
        noWrap: true,
        transform: function (text) {
          var result = apply(text, opts);
          return { ok: true, value: result.text };
        }
      });
      io.input.focus();
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
