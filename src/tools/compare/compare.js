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

  /*
   * Two steps, like dedicated diff tools: paste both texts, then the differences take the whole
   * area (one scroll, so both sides always line up). "Edit texts" or a double click on a line goes
   * back to the editors, at that line.
   */
  function renderTexts(container, ui) {
      var h = ui.h;
      var store = global.Toolbox.storage;
      var opts = store.read('text-diff.options', { view: 'split', ignoreWhitespace: false, ignoreCase: false, onlyChanges: false });
      var timer = null;
      var mode = 'edit';
      var changes = [];
      var current = -1;
      var left = ui.textarea({ small: true, noWrap: true, ariaLabel: 'Original text', placeholder: 'Paste the original text', onInput: schedule });
      var right = ui.textarea({ small: true, noWrap: true, ariaLabel: 'Changed text', placeholder: 'Paste the changed text', onInput: schedule });
      var output = h('div', { class: 'diff', tabindex: '0', 'aria-label': 'Differences' });
      var position = h('span', { class: 'muted' });

      var example = ui.exampleButton(function () {
        left.value = 'Dear team,\nthe meeting is on Monday at 10:00.\nPlease bring your laptop.\nThanks, Anna';
        right.value = 'Dear team,\nthe meeting moved to Tuesday at 10:00.\nPlease bring your laptop and charger.\nSee you there.\nThanks, Anna';
        setMode('diff');
      });
      var compareBtn = ui.button({ label: 'Show differences', icon: 'git-compare', variant: 'primary', size: 'sm', onClick: function () { setMode('diff'); } });
      var editBtn = ui.button({ label: 'Edit texts', icon: 'pencil', variant: 'secondary', size: 'sm', onClick: function () { setMode('edit'); } });
      var prevBtn = ui.iconButton({ label: 'Previous change (Alt+Up)', icon: 'arrow-up', size: 'sm', onClick: function () { jump(-1); } });
      var nextBtn = ui.iconButton({ label: 'Next change (Alt+Down)', icon: 'arrow-down', size: 'sm', onClick: function () { jump(1); } });
      var resultPanel = ui.panel({
        title: 'Differences', fill: true, body: output,
        actions: [position, prevBtn, nextBtn, ui.copyButton(function () { return patch(left.value, right.value); }, { label: 'Copy patch', variant: 'ghost' }), editBtn]
      });
      var leftPanel = ui.panel({
        title: 'Original', fill: true, body: left,
        actions: [example, ui.button({ label: 'Swap', icon: 'arrow-left-right', variant: 'ghost', size: 'sm', onClick: function () {
          var tmp = left.value; left.value = right.value; right.value = tmp; run();
        } })]
      });
      var rightPanel = ui.panel({ title: 'Changed', fill: true, body: right, actions: compareBtn });
      var editors = h('div', { class: 'grid-2' }, [leftPanel.el, rightPanel.el]);

      function schedule() {
        clearTimeout(timer);
        timer = setTimeout(run, 150);
      }

      function cell(side) {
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

      function line(type, side, sign, which) {
        var row = h('div', { class: 'diff__row diff__row--' + type }, [h('span', { class: 'diff__sign' }, sign)].concat(cell(side)));
        if (side) { row.setAttribute('data-side', which); row.setAttribute('data-line', String(side.n)); }
        return row;
      }

      function draw(rows) {
        output.textContent = '';
        output.className = 'diff diff--' + opts.view;
        changes = [];
        var inChange = false;
        rows.forEach(function (row) {
          var node;
          if (row.type === 'skip') {
            node = h('div', { class: 'diff__skip' }, row.count + ' unchanged lines');
          } else if (opts.view === 'split') {
            var leftType = row.type === 'add' ? 'none' : (row.type === 'same' ? 'same' : 'del');
            var rightType = row.type === 'del' ? 'none' : (row.type === 'same' ? 'same' : 'add');
            node = h('div', { class: 'diff__pair' }, [
              line(leftType, row.left, row.type === 'same' || !row.left ? '' : '-', 'left'),
              line(rightType, row.right, row.type === 'same' || !row.right ? '' : '+', 'right')
            ]);
          } else if (row.type === 'same') {
            node = line('same', row.right, '', 'right');
          } else {
            node = h('div', { class: 'diff__group' }, [
              row.left ? line('del', row.left, '-', 'left') : null,
              row.right ? line('add', row.right, '+', 'right') : null
            ]);
          }
          var changed = row.type !== 'same' && row.type !== 'skip';
          if (changed && !inChange) changes.push(node); // first row of each block of changes
          inChange = changed;
          output.appendChild(node);
        });
        current = -1;
        showPosition();
      }

      function showPosition() {
        position.textContent = changes.length ? (current < 0 ? changes.length + (changes.length === 1 ? ' change' : ' changes') : 'Change ' + (current + 1) + ' of ' + changes.length) : '';
        prevBtn.disabled = !changes.length;
        nextBtn.disabled = !changes.length;
      }

      function jump(step) {
        if (!changes.length) return;
        current = current < 0 ? (step > 0 ? 0 : changes.length - 1) : (current + step + changes.length) % changes.length;
        changes.forEach(function (node, idx) { node.classList.toggle('diff__current', idx === current); });
        var target = changes[current];
        output.scrollTop = Math.max(0, target.offsetTop - output.offsetTop - output.clientHeight / 3);
        showPosition();
      }

      function run() {
        var empty = !left.value && !right.value;
        example.hidden = !empty;
        compareBtn.disabled = empty;
        if (mode !== 'diff') return;
        var rows = compare(left.value, right.value, opts);
        var s = stats(rows);
        resultPanel.setMeta(s.added || s.removed || s.changed
          ? s.changed + ' changed, ' + s.added + ' added, ' + s.removed + ' removed'
          : 'No differences');
        draw(opts.onlyChanges ? onlyChanges(rows) : rows);
      }

      function setMode(next) {
        mode = next === 'diff' && (left.value || right.value) ? 'diff' : 'edit';
        editors.hidden = mode === 'diff';
        resultPanel.el.hidden = mode !== 'diff';
        diffOptions.hidden = mode !== 'diff';
        run();
        if (mode === 'diff') { output.scrollTop = 0; output.focus(); }
      }

      /* Back to the editors with the caret on the line that was double clicked. */
      function editAt(which, lineNo) {
        setMode('edit');
        var area = which === 'left' ? left : right;
        var lines = area.value.split('\n');
        var offset = 0;
        for (var k = 0; k < lineNo - 1 && k < lines.length; k++) offset += lines[k].length + 1;
        area.focus();
        area.setSelectionRange(offset, offset + (lines[lineNo - 1] || '').length);
        var lineHeight = parseFloat(global.getComputedStyle(area).lineHeight) || 20;
        area.scrollTop = Math.max(0, (lineNo - 4) * lineHeight);
      }

      output.addEventListener('dblclick', function (e) {
        var row = e.target.closest && e.target.closest('[data-line]');
        if (row) editAt(row.getAttribute('data-side'), Number(row.getAttribute('data-line')));
      });
      output.addEventListener('keydown', function (e) {
        if (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); jump(e.key === 'ArrowDown' ? 1 : -1); }
      });
      [left, right].forEach(function (area) {
        area.addEventListener('keydown', function (e) {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); setMode('diff'); }
        });
      });

      function setOpt(key) {
        return function (value) { opts[key] = value; store.write('text-diff.options', opts); run(); };
      }

      var view = ui.segmented({
        label: 'View', options: [{ value: 'split', label: 'Side by side' }, { value: 'unified', label: 'Unified' }],
        value: opts.view, onChange: setOpt('view')
      });
      var diffOptions = h('div', { class: 'toolbar' }, [
        view.el,
        ui.checkbox({ label: 'Ignore whitespace', checked: opts.ignoreWhitespace, onChange: setOpt('ignoreWhitespace') }).el,
        ui.checkbox({ label: 'Ignore case', checked: opts.ignoreCase, onChange: setOpt('ignoreCase') }).el,
        ui.checkbox({ label: 'Only changes', checked: opts.onlyChanges, onChange: setOpt('onlyChanges') }).el,
        h('span', { class: 'toolbar__spacer' }),
        h('span', { class: 'muted' }, 'Double click a line to edit it')
      ]);

      container.appendChild(diffOptions);
      container.appendChild(editors);
      container.appendChild(resultPanel.el);
      setMode('edit');
      left.focus();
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
