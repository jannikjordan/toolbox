/*
 * CSV editor: CSV text on the left, the same data as an editable table on the right, kept in sync both ways.
 * Edit either side, or build a CSV from scratch by adding rows and columns, then save it as CSV,
 * or switch the right side to SQL to get INSERT statements for SQL Server.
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

  /*
   * CSV to SQL (T-SQL): INSERT statements, one INSERT with many VALUES, a VALUES table,
   * or UNION ALL selects, optionally with a matching CREATE TABLE. Own scope, own names.
   */
  var sql = (function () {
    var DELIMITERS = { auto: '', comma: ',', semicolon: ';', tab: '\t' };
    var SQL_SERVER_VALUES_LIMIT = 1000;

    function parseRows(text, delimiter) {
      if (!global.Papa) throw new Error('Papa Parse (src/vendor/papaparse) is not loaded');
      var result = global.Papa.parse(text.replace(/^﻿/, ''), { delimiter: DELIMITERS[delimiter || 'auto'] || '', skipEmptyLines: 'greedy' });
      var bad = result.errors.filter(function (e) { return e.type === 'Quotes'; })[0];
      if (bad) throw new Error('Unclosed quote in row ' + (bad.row + 1));
      return result.data;
    }

    function quoteName(name) {
      return '[' + String(name).replace(/\]/g, ']]') + ']';
    }

    /* "#Import" and "dbo.Kunden" stay as typed; anything with spaces or odd characters gets brackets. */
    function tableName(name) {
      var n = (name || '').trim() || '#Import';
      if (/^[#@]?[A-Za-z_][\w$#@]*(\.[A-Za-z_][\w$#@]*)*$/.test(n) || /^\[.*\]$/.test(n)) return n;
      return quoteName(n);
    }

    /* Leading zeros (CardCode 0012) stay text. A column with any "1,5" value is read as German (dot = thousands). */
    function columnKind(values) {
      var filled = values.filter(function (v) { return v.trim() !== ''; });
      if (!filled.length) return { type: 'text', german: false };
      var german = filled.some(function (v) { return /\d,\d+$/.test(v.trim()); });
      var intRe = german ? /^-?(0|[1-9]\d{0,2}(\.\d{3})+|[1-9]\d*)$/ : /^-?(0|[1-9]\d*)$/;
      var decRe = german ? /^-?(0|[1-9]\d{0,2}(\.\d{3})+|[1-9]\d*),\d+$/ : /^-?(0|[1-9]\d*)\.\d+$/;
      var allInt = filled.every(function (v) { return intRe.test(v.trim()); });
      if (allInt) return { type: 'int', german: german };
      var allNum = filled.every(function (v) { var t = v.trim(); return intRe.test(t) || decRe.test(t); });
      return { type: allNum ? 'decimal' : 'text', german: german };
    }

    function literal(value, kind, o) {
      var t = value.trim();
      if (t === '' && o.emptyNull) return 'NULL';
      if (/^null$/i.test(t) && o.emptyNull) return 'NULL';
      if (o.detectNumbers && kind.type !== 'text' && t !== '') {
        return kind.german ? t.replace(/\./g, '').replace(',', '.') : t;
      }
      return (o.unicode ? 'N' : '') + "'" + value.replace(/'/g, "''") + "'";
    }

    function sqlType(kind, values) {
      if (kind.type === 'int') {
        var big = values.some(function (v) { return Math.abs(parseFloat(v.replace(/\./g, ''))) > 2147483647; });
        return big ? 'BIGINT' : 'INT';
      }
      if (kind.type === 'decimal') return 'DECIMAL(19, 6)';
      var max = values.reduce(function (n, v) { return Math.max(n, v.length); }, 1);
      return max > 4000 ? 'NVARCHAR(MAX)' : 'NVARCHAR(' + Math.max(50, Math.ceil(max / 50) * 50) + ')';
    }

    /*
     * opts: mode ('insert' | 'multi' | 'values' | 'union'), table, header, delimiter,
     * detectNumbers, emptyNull, unicode, createTable.
     */
    function toSql(text, opts) {
      var o = {
        mode: opts && opts.mode || 'multi', table: tableName(opts && opts.table), header: !(opts && opts.header === false),
        detectNumbers: !(opts && opts.detectNumbers === false), emptyNull: !(opts && opts.emptyNull === false),
        unicode: !(opts && opts.unicode === false), createTable: !!(opts && opts.createTable)
      };
      if (!text.trim()) return '';
      var rows = parseRows(text, opts && opts.delimiter);
      var cols = rows.reduce(function (n, row) { return Math.max(n, row.length); }, 0);
      rows = rows.map(function (row) { var r = row.slice(); while (r.length < cols) r.push(''); return r; });
      var names = o.header ? rows.shift().map(function (n, i) { return n.trim() || 'Col' + (i + 1); }) : range(cols).map(function (i) { return 'Col' + (i + 1); });
      if (!rows.length) throw new Error('No data rows' + (o.header ? ' below the header row' : ''));
      var columns = range(cols).map(function (c) { return rows.map(function (r) { return r[c]; }); });
      var kinds = columns.map(columnKind);
      var colList = names.map(quoteName).join(', ');
      var tuples = rows.map(function (row) {
        return '(' + row.map(function (v, c) { return literal(v, kinds[c], o); }).join(', ') + ')';
      });
      var out = [];
      if (o.createTable) {
        out.push('CREATE TABLE ' + o.table + ' (\n' + names.map(function (n, c) {
          return '\t' + quoteName(n) + ' ' + (o.detectNumbers ? sqlType(kinds[c], columns[c]) : sqlType({ type: 'text' }, columns[c])) + ' NULL';
        }).join(',\n') + '\n);\n');
      }
      if (o.mode === 'insert') {
        tuples.forEach(function (t) { out.push('INSERT INTO ' + o.table + ' (' + colList + ') VALUES ' + t + ';'); });
      } else if (o.mode === 'multi') {
        for (var i = 0; i < tuples.length; i += SQL_SERVER_VALUES_LIMIT) {
          out.push('INSERT INTO ' + o.table + ' (' + colList + ')\nVALUES\n\t' + tuples.slice(i, i + SQL_SERVER_VALUES_LIMIT).join(',\n\t') + ';');
        }
      } else if (o.mode === 'values') {
        out.push('SELECT\n\t*\nFROM (\n\tVALUES\n\t\t' + tuples.join(',\n\t\t') + '\n) AS t (' + colList + ')');
      } else {
        out.push(rows.map(function (row, r) {
          return 'SELECT ' + row.map(function (v, c) {
            return literal(v, kinds[c], o) + (r === 0 ? ' AS ' + quoteName(names[c]) : '');
          }).join(', ');
        }).join('\nUNION ALL\n'));
      }
      return out.join('\n');
    }

    function range(n) {
      var out = [];
      for (var i = 0; i < n; i++) out.push(i);
      return out;
    }

    return { toSql: toSql, columnKind: columnKind };
  })();

  global.Toolbox.register({
    id: 'csv-edit',
    name: 'CSV editor',
    title: 'Edit CSV as text and table',
    category: 'data',
    icon: 'sheet',
    description: 'Edit CSV as text or as a table, both stay in sync. Add, delete and sort rows and columns, build a CSV from scratch, or turn it into SQL INSERT statements.',
    keywords: ['csv', 'table', 'excel', 'spreadsheet', 'semicolon', 'edit', 'tsv', 'tabelle', 'bearbeiten', 'csv to sql', 'sql', 'insert', 'values', 'import', 'tsql', 'temp table', 'union'],
    logic: { parse: parse, toCsv: toCsv, sortRows: sortRows, normalize: normalize, toSql: sql.toSql, columnKind: sql.columnKind },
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
        empty.hidden = view === 'sql' || state.rows.length > 0;
        grid.el.hidden = view === 'sql' || !state.rows.length;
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
        updateSql();
      }

      /* The SQL view reads the same rows as the table, so it follows every edit on either side. */
      function updateSql() {
        if (view !== 'sql') return;
        sqlBox.classList.remove('is-error');
        if (!state.rows.length) { sqlBox.value = ''; return; }
        try {
          sqlBox.value = sql.toSql(toCsv(state.rows, state.delimiter, false), Object.assign({}, sqlOpts, {
            header: prefs.header, delimiter: NAMES[state.delimiter] || 'comma'
          }));
        } catch (e) {
          sqlBox.value = e.message;
          sqlBox.classList.add('is-error');
        }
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
      var view = 'table';
      var sqlOpts = store.read('csv-edit.sql', { mode: 'multi', table: '#Import', detectNumbers: true, emptyNull: true, unicode: true, createTable: false });
      var sqlBox = ui.textarea({ readonly: true, noWrap: true, ariaLabel: 'SQL', placeholder: 'SQL appears here once there is data' });
      function setSql(key, value) {
        sqlOpts[key] = value;
        store.write('csv-edit.sql', sqlOpts);
        updateSql();
      }
      function sqlCheck(key, label) {
        return ui.checkbox({ label: label, checked: sqlOpts[key], onChange: function (value) { setSql(key, value); } }).el;
      }
      var sqlMode = ui.segmented({
        label: 'SQL output',
        options: [
          { value: 'multi', label: 'INSERT VALUES' }, { value: 'insert', label: 'INSERT per row' },
          { value: 'values', label: 'VALUES table' }, { value: 'union', label: 'UNION ALL' }
        ],
        value: sqlOpts.mode,
        onChange: function (value) { setSql('mode', value); }
      });
      var sqlTable = ui.textField({ label: 'Table', value: sqlOpts.table, placeholder: '#Import', onInput: function (value) { setSql('table', value); } });
      var sqlOptions = ui.stack([
        ui.toolbar([sqlMode.el, sqlTable.el]),
        ui.toolbar([
          sqlCheck('createTable', 'CREATE TABLE'), sqlCheck('detectNumbers', 'Numbers without quotes'),
          sqlCheck('emptyNull', 'Empty as NULL'), sqlCheck('unicode', "N'...' strings")
        ])
      ]);
      var tableActions = [
        ui.button({ label: 'Add row', icon: 'list-plus', size: 'sm', onClick: function () { addRow(true); } }),
        ui.button({ label: 'Add column', icon: 'columns-3', size: 'sm', onClick: addColumn })
      ];
      var copySql = ui.copyButton(function () { return sqlBox.value; }, { label: 'Copy SQL', variant: 'secondary' });
      var viewPicker = ui.segmented({
        label: 'View',
        options: [{ value: 'table', label: 'Table' }, { value: 'sql', label: 'SQL' }],
        value: view,
        onChange: function (value) { view = value; showView(); }
      });

      /* Table view edits the data; SQL view shows it as INSERT statements with their options. */
      function showView() {
        var isSql = view === 'sql';
        tableActions.forEach(function (el) { el.hidden = isSql; });
        copySql.hidden = !isSql;
        sqlOptions.hidden = !isSql;
        sqlBox.hidden = !isSql;
        grid.el.hidden = isSql || !state.rows.length;
        empty.hidden = isSql ? true : state.rows.length > 0;
        updateSql();
      }

      var tablePanel = ui.panel({
        title: 'Result',
        fill: true,
        actions: ui.toolbar([viewPicker.el].concat(tableActions, [copySql])),
        body: [empty, grid.el, sqlBox]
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
        sqlOptions,
        h('div', { class: 'grid-2 grid-2--wide-right' }, [sourcePanel.el, tablePanel.el])
      ]));
      setRows([], true);
      showView();
      return function () { clearTimeout(timers.source); clearTimeout(timers.table); };
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
