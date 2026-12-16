/*
 * CSV or Excel paste to SQL (T-SQL): INSERT statements, one INSERT with many VALUES,
 * a VALUES table, or UNION ALL selects, optionally with a matching CREATE TABLE.
 */
(function (global) {
  'use strict';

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

  global.Toolbox.register({
    id: 'csv-sql',
    name: 'CSV to SQL',
    title: 'CSV or Excel to SQL',
    category: 'data',
    icon: 'database-zap',
    description: 'Paste rows from Excel or a CSV file and get INSERT statements, a VALUES table or UNION ALL selects for SQL Server.',
    keywords: ['csv', 'excel', 'sql', 'insert', 'values', 'import', 'tsql', 'temp table', 'union', 'tabelle'],
    logic: { toSql: toSql, columnKind: columnKind },
    render: function (container, ui) {
      var store = global.Toolbox.storage;
      var opts = store.read('csv-sql.opts', {
        mode: 'multi', table: '#Import', header: true, delimiter: 'auto',
        detectNumbers: true, emptyNull: true, unicode: true, createTable: false
      });
      var io;
      function set(key, value) {
        opts[key] = value;
        store.write('csv-sql.opts', opts);
        io.update();
      }
      function check(key, label) {
        return ui.checkbox({ label: label, checked: opts[key], onChange: function (value) { set(key, value); } }).el;
      }
      var mode = ui.segmented({
        label: 'Output',
        options: [
          { value: 'multi', label: 'INSERT VALUES' }, { value: 'insert', label: 'INSERT per row' },
          { value: 'values', label: 'VALUES table' }, { value: 'union', label: 'UNION ALL' }
        ],
        value: opts.mode,
        onChange: function (value) { set('mode', value); }
      });
      var delimiter = ui.segmented({
        label: 'Separator',
        options: [{ value: 'auto', label: 'Auto' }, { value: 'comma', label: ',' }, { value: 'semicolon', label: ';' }, { value: 'tab', label: 'Tab' }],
        value: opts.delimiter,
        onChange: function (value) { set('delimiter', value); }
      });
      var table = ui.textField({ label: 'Table', value: opts.table, placeholder: '#Import', onInput: function (value) { set('table', value); } });
      container.appendChild(ui.stack([
        ui.toolbar([mode.el, delimiter.el]),
        ui.toolbar([
          table.el, check('header', 'First row is header'), check('createTable', 'CREATE TABLE'),
          check('detectNumbers', 'Numbers without quotes'), check('emptyNull', 'Empty as NULL'), check('unicode', "N'...' strings")
        ])
      ]));
      io = ui.textIO(container, {
        placeholder: 'Paste rows from Excel or CSV',
        example: 'id;name;city\n1;Anna;Kiel\n2;Ben;Hamburg\n3;Clara;Berlin',
        noWrap: true,
        transform: function (text) {
          try {
            return { ok: true, value: toSql(text, opts) };
          } catch (e) {
            return { ok: false, error: e.message };
          }
        }
      });
      io.input.focus();
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
