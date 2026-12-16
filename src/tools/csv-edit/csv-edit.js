/*
 * CSV editor: CSV text on the left, the same data as an editable table on the right, kept in sync both ways.
 * Edit either side, or build a CSV from scratch by adding rows and columns, then save it as CSV.
 * Parsing and writing use the vendored Papa Parse (quotes, line breaks in cells, delimiter detection).
 */
(function (global) {
  'use strict';

  var DELIMITERS = { auto: '', comma: ',', semicolon: ';', tab: '\t' };
  var NAMES = { ',': 'comma', ';': 'semicolon', '\t': 'tab' };
  var MAX_RENDER_ROWS = 1000;

  function papa() {
    if (!global.Papa) throw new Error('Papa Parse (src/vendor/papaparse) is not loaded');
    return global.Papa;
  }

  /* Every row gets the same number of cells, so columns line up and can be deleted or sorted. */
  function normalize(rows) {
    var cols = rows.reduce(function (n, row) { return Math.max(n, row.length); }, 0);
    return rows.map(function (row) {
      var out = row.map(function (cell) { return cell === null || cell === undefined ? '' : String(cell); });
      while (out.length < cols) out.push('');
      return out;
    });
  }

  function parse(text, delimiter) {
    var result = papa().parse(text.replace(/^﻿/, ''), { delimiter: DELIMITERS[delimiter || 'auto'] || '', skipEmptyLines: 'greedy' });
    var bad = result.errors.filter(function (e) { return e.type === 'Quotes'; })[0];
    if (bad) throw new Error('Unclosed quote in row ' + (bad.row + 1));
    return { rows: normalize(result.data), delimiter: result.meta.delimiter || ',' };
  }

  /* CRLF and an optional BOM, because Excel on Windows expects both to read umlauts. */
  function toCsv(rows, delimiter, bom) {
    var text = papa().unparse(rows, { delimiter: delimiter || ',', newline: '\r\n' });
    return (bom ? '﻿' : '') + text;
  }

  /*
   * Numbers sort as numbers, text in natural order; the header row stays on top.
   * "12.000" is ambiguous, so a column with any "1,5"-style value is read as German (dot = thousands).
   */
  function sortRows(rows, col, dir, header) {
    var head = header ? rows.slice(0, 1) : [];
    var body = header ? rows.slice(1) : rows.slice();
    var sign = dir === 'desc' ? -1 : 1;
    var german = body.some(function (row) { return /\d,\d+$/.test((row[col] || '').trim()); });
    body.sort(function (a, b) {
      var x = a[col] || '';
      var y = b[col] || '';
      var nx = toNumber(x, german);
      var ny = toNumber(y, german);
      if (nx !== null && ny !== null) return (nx - ny) * sign;
      return x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' }) * sign;
    });
    return head.concat(body);
  }

  function toNumber(text, german) {
    var t = text.trim();
    if (german) {
      if (/^-?(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/.test(t)) return parseFloat(t.replace(/\./g, '').replace(',', '.'));
      return null;
    }
    if (/^-?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/.test(t)) return parseFloat(t.replace(/,/g, ''));
    return null;
  }

  global.Toolbox.register({
    id: 'csv-edit',
    name: 'CSV editor',
    title: 'Edit CSV as text and table',
    category: 'data',
    icon: 'sheet',
    description: 'Edit CSV as text or as a table, both stay in sync. Add, delete and sort rows and columns, or build a CSV from scratch.',
    keywords: ['csv', 'table', 'excel', 'spreadsheet', 'semicolon', 'edit', 'tsv', 'tabelle', 'bearbeiten'],
    logic: { parse: parse, toCsv: toCsv, sortRows: sortRows, normalize: normalize },
    render: function (container, ui) {
      var h = ui.h;
      var store = global.Toolbox.storage;
      var prefs = store.read('csv-edit.prefs', { delimiter: 'auto', header: true, bom: true });
      var state = { rows: [], delimiter: ',', fileName: 'table.csv', sortCol: -1, sortDir: 'asc' };
      var timers = { source: null, table: null };
      var message = h('p', { class: 'muted', role: 'status' });
      var source = ui.textarea({ placeholder: 'Paste or type CSV, or open a file', noWrap: true, ariaLabel: 'CSV source', onInput: function () {
        clearTimeout(timers.source);
        timers.source = setTimeout(readSource, 150);
      } });
      var grid = ui.editGrid({
        rows: state.rows,
        header: prefs.header,
        maxRows: MAX_RENDER_ROWS,
        flush: true,
        onChange: function () {
          updateMeta();
          clearTimeout(timers.table);
          timers.table = setTimeout(writeSource, 150);
        },
        onAddRow: function () { addRow(false); },
        onSort: function (col) {
          state.sortDir = state.sortCol === col && state.sortDir === 'asc' ? 'desc' : 'asc';
          state.sortCol = col;
          setRows(sortRows(state.rows, col, state.sortDir, prefs.header));
        },
        onDeleteRow: function (r) { state.rows.splice(r, 1); setRows(state.rows); },
        onDeleteCol: function (c) {
          var rows = state.rows.map(function (row) { row.splice(c, 1); return row; });
          setRows(rows[0] && rows[0].length ? rows : []);
        }
      });
      var empty = ui.emptyState({
        text: 'No table yet. Paste CSV on the left, or start an empty table and add rows and columns.',
        actions: [
          ui.button({ label: 'Start a table', icon: 'table-2', variant: 'primary', size: 'sm', onClick: startTable }),
          ui.exampleButton(function () {
            source.value = 'name;city;start date;team\nAnna Berg;Kiel;2024-03-01;Support\nBen Hoff;Hamburg;2023-11-15;Sales\nClara Lind;Berlin;2025-01-20;Support';
            readSource();
          })
        ]
      });

      function savePrefs() { store.write('csv-edit.prefs', prefs); }

      /*
       * The grid holds a reference to state.rows, so replace its contents rather than the array.
       * fromSource: the change came from the text, so leave the text alone (rewriting it would move the cursor).
       */
      function setRows(rows, fromSource) {
        var copy = rows.slice();
        state.rows.length = 0;
        Array.prototype.push.apply(state.rows, copy);
        grid.render();
        empty.hidden = state.rows.length > 0;
        grid.el.hidden = !state.rows.length;
        if (!fromSource) writeSource();
        updateMeta();
      }

      function writeSource() {
        clearTimeout(timers.table);
        source.value = state.rows.length ? toCsv(state.rows, state.delimiter, false) : '';
      }

      /* Bad CSV while typing (an open quote) keeps the last good table and says what is wrong. */
      function readSource() {
        clearTimeout(timers.source);
        if (!source.value.trim()) { setRows([], true); return; }
        try {
          var result = parse(source.value, prefs.delimiter);
          state.delimiter = result.delimiter;
          state.sortCol = -1;
          setRows(result.rows, true);
        } catch (e) {
          message.textContent = e.message;
          message.classList.add('is-error');
        }
      }

      function updateMeta() {
        var dataRows = Math.max(0, state.rows.length - (prefs.header && state.rows.length ? 1 : 0));
        var cols = state.rows.length ? state.rows[0].length : 0;
        var note = dataRows + ' rows, ' + cols + ' columns, ' + NAMES[state.delimiter] + ' separated';
        if (state.rows.length > MAX_RENDER_ROWS) note += '. Showing the first ' + MAX_RENDER_ROWS + ' rows; saving keeps all of them';
        message.textContent = state.rows.length ? note : 'No data yet.';
        message.classList.remove('is-error');
      }

      function columnCount() { return state.rows.length ? state.rows[0].length : 0; }

      function startTable() {
        setRows(prefs.header ? [['Column 1', 'Column 2', 'Column 3'], ['', '', '']] : [['', '', '']]);
        grid.focusCell(prefs.header ? 1 : 0, 0);
      }

      function addRow(focus) {
        if (!state.rows.length) { startTable(); return; }
        state.rows.push(new Array(columnCount()).fill(''));
        setRows(state.rows);
        if (focus) grid.focusCell(state.rows.length - 1, 0);
      }

      function addColumn() {
        if (!state.rows.length) { startTable(); return; }
        var name = prefs.header ? 'Column ' + (columnCount() + 1) : '';
        setRows(state.rows.map(function (row, r) { row.push(r === 0 ? name : ''); return row; }));
        grid.focusCell(0, columnCount() - 1);
      }

      function csv() { return toCsv(state.rows, state.delimiter, false); }

      var delimiter = ui.segmented({
        label: 'Separator',
        options: [
          { value: 'auto', label: 'Auto' }, { value: 'comma', label: ',' },
          { value: 'semicolon', label: ';' }, { value: 'tab', label: 'Tab' }
        ],
        value: prefs.delimiter,
        onChange: function (value) {
          prefs.delimiter = value;
          savePrefs();
          if (value === 'auto') { readSource(); return; }
          // A table built by hand has no text to re-read, so a fixed separator rewrites the text instead.
          state.delimiter = DELIMITERS[value];
          writeSource();
          updateMeta();
        }
      });
      var header = ui.checkbox({ label: 'First row is header', checked: prefs.header, onChange: function (value) {
        prefs.header = value;
        savePrefs();
        grid.render();
        updateMeta();
      } });
      var bom = ui.checkbox({ label: 'Excel friendly (BOM)', checked: prefs.bom, onChange: function (value) { prefs.bom = value; savePrefs(); } });

      var sourcePanel = ui.panel({
        title: 'CSV source',
        fill: true,
        actions: ui.toolbar([
          ui.fileButton({ label: 'Open file', accept: '.csv,.tsv,.txt,text/csv', size: 'sm', onText: function (text, file) {
            state.fileName = file.name.replace(/\.(tsv|txt)$/i, '.csv');
            source.value = text;
            readSource();
          } }),
          ui.button({ label: 'Clear', variant: 'ghost', size: 'sm', onClick: function () { source.value = ''; readSource(); source.focus(); } })
        ]),
        body: source
      });
      var tablePanel = ui.panel({
        title: 'Table',
        fill: true,
        actions: ui.toolbar([
          ui.button({ label: 'Add row', icon: 'list-plus', size: 'sm', onClick: function () { addRow(true); } }),
          ui.button({ label: 'Add column', icon: 'columns-3', size: 'sm', onClick: addColumn })
        ]),
        body: [empty, grid.el]
      });

      container.appendChild(ui.stack([
        ui.toolbar([
          delimiter.el, header.el, message,
          h('span', { class: 'toolbar__spacer' }),
          bom.el,
          ui.copyButton(csv, { label: 'Copy CSV', variant: 'secondary' }),
          ui.button({ label: 'Save CSV', icon: 'download', variant: 'primary', size: 'sm', onClick: function () {
            ui.download(state.fileName, toCsv(state.rows, state.delimiter, prefs.bom), 'text/csv;charset=utf-8');
          } })
        ]),
        h('div', { class: 'grid-2 grid-2--wide-right' }, [sourcePanel.el, tablePanel.el])
      ]));
      setRows([], true);
      return function () { clearTimeout(timers.source); clearTimeout(timers.table); };
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
