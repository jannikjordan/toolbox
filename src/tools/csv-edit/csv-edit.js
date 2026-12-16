/*
 * CSV editor: open or paste CSV, edit it as a table (cells, rows, columns, sort), save it as CSV again.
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
    title: 'Edit CSV as a table',
    category: 'data',
    description: 'Open or paste a CSV file, edit cells, add, delete and sort rows and columns, then save it as CSV again.',
    keywords: ['csv', 'table', 'excel', 'spreadsheet', 'semicolon', 'edit', 'tsv'],
    logic: { parse: parse, toCsv: toCsv, sortRows: sortRows, normalize: normalize },
    render: function (container, ui) {
      var h = ui.h;
      var store = global.Toolbox.storage;
      var prefs = store.read('csv-edit.prefs', { delimiter: 'auto', header: true, bom: true });
      var state = { rows: [], delimiter: ',', fileName: 'table.csv', sortCol: -1, sortDir: 'asc' };
      var message = h('p', { class: 'muted', role: 'status' });
      var source = ui.textarea({ placeholder: 'Paste CSV here, or open a file', noWrap: true, small: true, ariaLabel: 'CSV text' });
      var grid = ui.editGrid({
        rows: state.rows,
        header: prefs.header,
        maxRows: MAX_RENDER_ROWS,
        onChange: updateMeta,
        onSort: function (col) {
          state.sortDir = state.sortCol === col && state.sortDir === 'asc' ? 'desc' : 'asc';
          state.sortCol = col;
          setRows(sortRows(state.rows, col, state.sortDir, prefs.header));
        },
        onDeleteRow: function (r) { state.rows.splice(r, 1); setRows(state.rows); },
        onDeleteCol: function (c) { setRows(state.rows.map(function (row) { row.splice(c, 1); return row; })); }
      });

      function savePrefs() { store.write('csv-edit.prefs', prefs); }

      /* The grid holds a reference to state.rows, so replace its contents rather than the array. */
      function setRows(rows) {
        var copy = rows.slice();
        state.rows.length = 0;
        Array.prototype.push.apply(state.rows, copy);
        grid.render();
        updateMeta();
      }

      function updateMeta() {
        var dataRows = Math.max(0, state.rows.length - (prefs.header && state.rows.length ? 1 : 0));
        var cols = state.rows.length ? state.rows[0].length : 0;
        var note = dataRows + ' rows, ' + cols + ' columns, ' + NAMES[state.delimiter] + ' separated';
        if (state.rows.length > MAX_RENDER_ROWS) note += '. Showing the first ' + MAX_RENDER_ROWS + ' rows; saving keeps all of them';
        message.textContent = state.rows.length ? note : 'No data yet.';
        message.classList.remove('is-error');
      }

      function load(text) {
        try {
          var result = parse(text, prefs.delimiter);
          state.delimiter = result.delimiter;
          state.sortCol = -1;
          setRows(result.rows);
        } catch (e) {
          message.textContent = e.message;
          message.classList.add('is-error');
        }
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
          if (value !== 'auto') state.delimiter = DELIMITERS[value];
          if (source.value.trim()) load(source.value);
          else updateMeta();
        }
      });
      var header = ui.checkbox({ label: 'First row is header', checked: prefs.header, onChange: function (value) {
        prefs.header = value;
        savePrefs();
        grid.render();
        updateMeta();
      } });
      var bom = ui.checkbox({ label: 'Excel friendly (BOM)', checked: prefs.bom, onChange: function (value) { prefs.bom = value; savePrefs(); } });

      var importPanel = ui.panel({
        title: 'Import',
        actions: ui.toolbar([
          ui.fileButton({ label: 'Open file', accept: '.csv,.tsv,.txt,text/csv', size: 'sm', onText: function (text, file) {
            state.fileName = file.name.replace(/\.(tsv|txt)$/i, '.csv');
            source.value = text;
            load(text);
          } }),
          ui.button({ label: 'Load into table', variant: 'primary', size: 'sm', onClick: function () { load(source.value); } })
        ]),
        body: source
      });

      container.appendChild(ui.stack([
        ui.toolbar([delimiter.el, header.el]),
        importPanel.el,
        ui.toolbar([
          ui.button({ label: 'Add row', size: 'sm', onClick: function () {
            var cols = state.rows.length ? state.rows[0].length : 1;
            state.rows.push(new Array(cols).fill(''));
            setRows(state.rows);
          } }),
          ui.button({ label: 'Add column', size: 'sm', onClick: function () {
            setRows(state.rows.length ? state.rows.map(function (row) { row.push(''); return row; }) : [['']]);
          } }),
          message,
          h('span', { class: 'toolbar__spacer' }),
          bom.el,
          ui.copyButton(csv, { label: 'Copy CSV', variant: 'secondary' }),
          ui.button({ label: 'Save CSV', variant: 'primary', size: 'sm', onClick: function () {
            ui.download(state.fileName, toCsv(state.rows, state.delimiter, prefs.bom), 'text/csv;charset=utf-8');
          } })
        ]),
        grid.el
      ]));
      updateMeta();
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
