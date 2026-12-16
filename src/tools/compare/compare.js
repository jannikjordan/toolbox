/*
 * Compare two texts or two lists.
 * Texts: line by line (jsdiff) with changed words marked, side by side or unified, and a unified patch.
 * Lists: what is only in A, only in B, and in both; order of first appearance is kept.
 */
(function (global) {
  'use strict';

  var CONTEXT = 3;

  function lib() {
    if (!global.Diff) throw new Error('jsdiff (src/vendor/diff) is not loaded');
    return global.Diff;
  }

  function splitLines(text) {
    var lines = String(text).replace(/\r\n?/g, '\n').split('\n');
    if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop(); // a final newline is not an extra line
    return text === '' ? [] : lines;
  }

  function normalizer(opts) {
    return function (line) {
      var out = line;
      if (opts.ignoreWhitespace) out = out.trim().replace(/\s+/g, ' ');
      if (opts.ignoreCase) out = out.toLowerCase();
      return out;
    };
  }

  /* Word level parts for one changed line pair: [{ text, kind: 'same'|'del'|'add' }]. */
  function wordParts(a, b, opts) {
    var left = [];
    var right = [];
    lib().diffWordsWithSpace(a, b, { ignoreCase: !!opts.ignoreCase }).forEach(function (part) {
      if (part.removed) left.push({ text: part.value, kind: 'del' });
      else if (part.added) right.push({ text: part.value, kind: 'add' });
      else {
        left.push({ text: part.value, kind: 'same' });
        right.push({ text: part.value, kind: 'same' });
      }
    });
    return { left: left, right: right };
  }

  /* Share of words two lines have in common, 0 to 1. */
  function similarity(x, y) {
    var wx = x.split(/\s+/).filter(Boolean);
    var wy = y.split(/\s+/).filter(Boolean);
    if (!wx.length && !wy.length) return 1;
    var pool = {};
    wy.forEach(function (w) { pool[w] = (pool[w] || 0) + 1; });
    var shared = 0;
    wx.forEach(function (w) { if (pool[w]) { pool[w]--; shared++; } });
    return 2 * shared / (wx.length + wy.length);
  }

  /*
   * Pair removed with added lines so similar lines line up as changes and the rest stay
   * plain removals or additions. Small dynamic program; big blocks fall back to pairing in order.
   */
  function align(removed, added, norm) {
    var n = removed.length;
    var m = added.length;
    var ops = [];
    if (n * m > 40000) {
      for (var q = 0; q < Math.max(n, m); q++) ops.push(q < n && q < m ? 'change' : (q < n ? 'del' : 'add'));
      return ops;
    }
    var best = [];
    for (var x = 0; x <= n; x++) { best.push([]); for (var y = 0; y <= m; y++) best[x].push(0); }
    for (x = n - 1; x >= 0; x--) {
      for (y = m - 1; y >= 0; y--) {
        var sim = similarity(norm(removed[x]), norm(added[y]));
        var pair = sim >= 0.3 ? sim + best[x + 1][y + 1] : -1;
        best[x][y] = Math.max(pair, best[x + 1][y], best[x][y + 1]);
      }
    }
    x = 0;
    y = 0;
    while (x < n || y < m) {
      if (x < n && y < m) {
        var s = similarity(norm(removed[x]), norm(added[y]));
        if (s >= 0.3 && best[x][y] === s + best[x + 1][y + 1]) { ops.push('change'); x++; y++; continue; }
        if (best[x][y] === best[x + 1][y]) { ops.push('del'); x++; continue; }
        ops.push('add');
        y++;
      } else if (x < n) {
        ops.push('del');
        x++;
      } else {
        ops.push('add');
        y++;
      }
    }
    return ops;
  }

  /*
   * Rows for display: { type: 'same'|'change'|'del'|'add', left: { n, text, parts }, right: {...} }.
   * Removed lines followed by added lines are paired up as changes when they look alike.
   */
  function compare(oldText, newText, opts) {
    opts = opts || {};
    var a = splitLines(oldText);
    var b = splitLines(newText);
    var norm = normalizer(opts);
    var chunks = lib().diffArrays(a, b, { comparator: function (x, y) { return norm(x) === norm(y); } });
    var rows = [];
    var i = 0;
    var j = 0;
    for (var c = 0; c < chunks.length; c++) {
      var chunk = chunks[c];
      if (!chunk.added && !chunk.removed) {
        for (var k = 0; k < chunk.count; k++) {
          rows.push({ type: 'same', left: { n: i + 1, text: a[i] }, right: { n: j + 1, text: b[j] } });
          i++;
          j++;
        }
      } else if (chunk.removed && chunks[c + 1] && chunks[c + 1].added) {
        align(a.slice(i, i + chunk.count), b.slice(j, j + chunks[c + 1].count), norm).forEach(function (op) {
          if (op === 'change') {
            var parts = wordParts(a[i], b[j], opts);
            rows.push({ type: 'change', left: { n: i + 1, text: a[i], parts: parts.left }, right: { n: j + 1, text: b[j], parts: parts.right } });
            i++;
            j++;
          } else if (op === 'del') {
            rows.push({ type: 'del', left: { n: i + 1, text: a[i] }, right: null });
            i++;
          } else {
            rows.push({ type: 'add', left: null, right: { n: j + 1, text: b[j] } });
            j++;
          }
        });
        c++;
      } else if (chunk.removed) {
        for (var r = 0; r < chunk.count; r++) { rows.push({ type: 'del', left: { n: i + 1, text: a[i] }, right: null }); i++; }
      } else {
        for (var s = 0; s < chunk.count; s++) { rows.push({ type: 'add', left: null, right: { n: j + 1, text: b[j] } }); j++; }
      }
    }
    return rows;
  }

  function stats(rows) {
    var out = { added: 0, removed: 0, changed: 0, same: 0 };
    rows.forEach(function (row) {
      if (row.type === 'add') out.added++;
      else if (row.type === 'del') out.removed++;
      else if (row.type === 'change') out.changed++;
      else out.same++;
    });
    return out;
  }

  /* Keep CONTEXT unchanged lines around changes; longer runs become one { type: 'skip', count } row. */
  function onlyChanges(rows, context) {
    var keep = rows.map(function () { return false; });
    var ctx = context === undefined ? CONTEXT : context;
    rows.forEach(function (row, idx) {
      if (row.type === 'same') return;
      for (var k = Math.max(0, idx - ctx); k <= Math.min(rows.length - 1, idx + ctx); k++) keep[k] = true;
    });
    var out = [];
    var skipped = 0;
    rows.forEach(function (row, idx) {
      if (keep[idx]) {
        if (skipped) out.push({ type: 'skip', count: skipped });
        skipped = 0;
        out.push(row);
      } else {
        skipped++;
      }
    });
    if (skipped) out.push({ type: 'skip', count: skipped });
    return out;
  }

  function patch(oldText, newText) {
    return lib().createTwoFilesPatch('original', 'changed', String(oldText), String(newText), '', '', { context: CONTEXT });
  }

  function toList(text, o) {
    var seen = {};
    var out = [];
    text.split(/\r\n|\r|\n/).forEach(function (line) {
      var value = o.trim ? line.trim() : line;
      if (value === '') return;
      var key = o.ignoreCase ? value.toLowerCase() : value;
      if (seen[key]) return;
      seen[key] = true;
      out.push({ key: key, value: value });
    });
    return out;
  }

  function compareLists(a, b, opts) {
    var o = { trim: !(opts && opts.trim === false), ignoreCase: !!(opts && opts.ignoreCase) };
    var listA = toList(a, o);
    var listB = toList(b, o);
    var inA = {};
    var inB = {};
    listA.forEach(function (e) { inA[e.key] = true; });
    listB.forEach(function (e) { inB[e.key] = true; });
    var values = function (list) { return list.map(function (e) { return e.value; }); };
    return {
      onlyA: values(listA.filter(function (e) { return !inB[e.key]; })),
      onlyB: values(listB.filter(function (e) { return !inA[e.key]; })),
      both: values(listA.filter(function (e) { return inB[e.key]; }))
    };
  }

  function renderTexts(container, ui) {
      var h = ui.h;
      var store = global.Toolbox.storage;
      var opts = store.read('text-diff.options', { view: 'split', ignoreWhitespace: false, ignoreCase: false, onlyChanges: false });
      var timer = null;
      var left = ui.textarea({ small: true, noWrap: true, ariaLabel: 'Original text', placeholder: 'Original text', onInput: schedule });
      var right = ui.textarea({ small: true, noWrap: true, ariaLabel: 'Changed text', placeholder: 'Changed text', onInput: schedule });
      var output = h('div', { class: 'diff' });
      var resultPanel = ui.panel({
        title: 'Differences', body: output,
        actions: ui.copyButton(function () { return patch(left.value, right.value); }, { label: 'Copy patch', variant: 'ghost' })
      });

      var example = ui.exampleButton(function () {
        left.value = 'Dear team,\nthe meeting is on Monday at 10:00.\nPlease bring your laptop.\nThanks, Anna';
        right.value = 'Dear team,\nthe meeting moved to Tuesday at 10:00.\nPlease bring your laptop and charger.\nSee you there.\nThanks, Anna';
        run();
      });

      function schedule() {
        clearTimeout(timer);
        timer = setTimeout(run, 150);
      }

      function cell(side, kind) {
        if (!side) return [h('span', { class: 'diff__num' }), h('span', { class: 'diff__text diff__text--empty' })];
        var text = h('span', { class: 'diff__text' });
        if (side.parts) {
          side.parts.forEach(function (part) {
            text.appendChild(part.kind === 'same' ? document.createTextNode(part.text) : h('mark', { class: 'diff__word diff__word--' + part.kind }, part.text));
          });
        } else {
          text.textContent = side.text;
        }
        return [h('span', { class: 'diff__num' }, String(side.n)), text];
      }

      function line(type, side, sign) {
        return h('div', { class: 'diff__row diff__row--' + type }, [h('span', { class: 'diff__sign' }, sign)].concat(cell(side)));
      }

      function draw(rows) {
        output.textContent = '';
        output.className = 'diff diff--' + opts.view;
        rows.forEach(function (row) {
          if (row.type === 'skip') {
            output.appendChild(h('div', { class: 'diff__skip' }, row.count + ' unchanged lines'));
            return;
          }
          if (opts.view === 'split') {
            var leftType = row.type === 'add' ? 'none' : (row.type === 'same' ? 'same' : 'del');
            var rightType = row.type === 'del' ? 'none' : (row.type === 'same' ? 'same' : 'add');
            output.appendChild(h('div', { class: 'diff__pair' }, [
              line(leftType, row.left, row.type === 'same' || !row.left ? '' : '-'),
              line(rightType, row.right, row.type === 'same' || !row.right ? '' : '+')
            ]));
          } else if (row.type === 'same') {
            output.appendChild(line('same', row.right, ''));
          } else {
            if (row.left) output.appendChild(line('del', row.left, '-'));
            if (row.right) output.appendChild(line('add', row.right, '+'));
          }
        });
      }

      function run() {
        var rows = compare(left.value, right.value, opts);
        var s = stats(rows);
        example.hidden = !!(left.value || right.value);
        if (!left.value && !right.value) {
          output.textContent = '';
          output.appendChild(h('p', { class: 'muted diff__empty' }, 'Paste two texts above to compare them.'));
          resultPanel.setMeta('');
          return;
        }
        resultPanel.setMeta(s.added || s.removed || s.changed
          ? s.changed + ' changed, ' + s.added + ' added, ' + s.removed + ' removed'
          : 'No differences');
        draw(opts.onlyChanges ? onlyChanges(rows) : rows);
      }

      function setOpt(key) {
        return function (value) { opts[key] = value; store.write('text-diff.options', opts); run(); };
      }

      var view = ui.segmented({
        label: 'View', options: [{ value: 'split', label: 'Side by side' }, { value: 'unified', label: 'Unified' }],
        value: opts.view, onChange: setOpt('view')
      });

      container.appendChild(h('div', { class: 'grid-2' }, [
        ui.panel({
          title: 'Original', fill: true, body: left,
          actions: [example, ui.button({ label: 'Swap', icon: 'arrow-left-right', variant: 'ghost', size: 'sm', onClick: function () {
            var tmp = left.value; left.value = right.value; right.value = tmp; run();
          } })]
        }).el,
        ui.panel({ title: 'Changed', fill: true, body: right }).el
      ]));
      container.appendChild(ui.toolbar([
        view.el,
        ui.checkbox({ label: 'Ignore whitespace', checked: opts.ignoreWhitespace, onChange: setOpt('ignoreWhitespace') }).el,
        ui.checkbox({ label: 'Ignore case', checked: opts.ignoreCase, onChange: setOpt('ignoreCase') }).el,
        ui.checkbox({ label: 'Only changes', checked: opts.onlyChanges, onChange: setOpt('onlyChanges') }).el
      ]));
      container.appendChild(resultPanel.el);
      run();
      return function () { clearTimeout(timer); };
  }

  function renderLists(container, ui) {
      var store = global.Toolbox.storage;
      var opts = store.read('list-compare.opts', { trim: true, ignoreCase: false });
      var inputA = ui.textarea({ id: 'list-a', placeholder: 'List A, one item per line', noWrap: true, onInput: update });
      var inputB = ui.textarea({ id: 'list-b', placeholder: 'List B, one item per line', noWrap: true, onInput: update });
      var example = ui.exampleButton(function () {
        inputA.value = 'anna@example.com\nben@example.com\nclara@example.com\ndavid@example.com';
        inputB.value = 'ben@example.com\ndavid@example.com\nemma@example.com';
        update();
      });
      var panelA = ui.panel({ title: 'List A', labelFor: 'list-a', fill: true, body: inputA, actions: example });
      var panelB = ui.panel({ title: 'List B', labelFor: 'list-b', fill: true, body: inputB });
      var outputs = [
        { key: 'onlyA', title: 'Only in A' }, { key: 'onlyB', title: 'Only in B' }, { key: 'both', title: 'In both' }
      ].map(function (spec) {
        var area = ui.textarea({ readonly: true, noWrap: true, small: true, ariaLabel: spec.title });
        var panel = ui.panel({ title: spec.title, fill: true, body: area, actions: ui.copyButton(function () { return area.value; }) });
        return { key: spec.key, area: area, panel: panel };
      });

      function update() {
        var result = compareLists(inputA.value, inputB.value, opts);
        example.hidden = !!(inputA.value || inputB.value);
        outputs.forEach(function (out) {
          out.area.value = result[out.key].join('\n');
          var n = result[out.key].length;
          out.panel.setMeta(n + (n === 1 ? ' item' : ' items'));
        });
      }
      function check(key, label) {
        return ui.checkbox({ label: label, checked: opts[key], onChange: function (value) {
          opts[key] = value;
          store.write('list-compare.opts', opts);
          update();
        } }).el;
      }

      container.appendChild(ui.stack([
        ui.toolbar([check('trim', 'Trim spaces'), check('ignoreCase', 'Ignore case')]),
        ui.grid([panelA.el, panelB.el]),
        ui.grid(outputs.map(function (out) { return out.panel.el; }))
      ]));
      update();
      inputA.focus();
  }

  global.Toolbox.register({
    id: 'compare',
    name: 'Compare texts or lists',
    title: 'Compare two texts or lists',
    category: 'text',
    icon: 'git-compare',
    description: 'Compare two texts (changed lines and words, plus a patch) or two lists (only in A, only in B, in both).',
    keywords: ['compare', 'diff', 'text diff', 'compare lists', 'difference', 'changes', 'patch', 'merge', 'text', 'versions', 'lists', 'missing', 'intersection', 'except', 'lines', 'ids', 'vergleichen', 'listen', 'unterschied', 'änderungen'],
    logic: { compare: compare, stats: stats, onlyChanges: onlyChanges, patch: patch, splitLines: splitLines, compareLists: compareLists },
    render: function (container, ui) {
      var store = global.Toolbox.storage;
      var kind = store.read('compare.kind', 'texts');
      var body = ui.h('div', { class: 'page-body' });
      var cleanup = null;

      function show() {
        if (cleanup) cleanup();
        body.textContent = '';
        var result = (kind === 'lists' ? renderLists : renderTexts)(body, ui);
        cleanup = typeof result === 'function' ? result : null;
      }

      var picker = ui.segmented({
        label: 'Compare',
        options: [{ value: 'texts', label: 'Two texts' }, { value: 'lists', label: 'Two lists' }],
        value: kind,
        onChange: function (value) { kind = value; store.write('compare.kind', value); show(); }
      });
      container.appendChild(ui.toolbar([picker.el]));
      container.appendChild(body);
      show();
      return function () { if (cleanup) cleanup(); };
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
