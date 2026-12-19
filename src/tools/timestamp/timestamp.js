/*
 * Timestamp converter: paste a Unix time (s, ms, µs), an ISO date, a date as text or an
 * Excel serial date and see it in every common format, in local time and one other zone.
 */
(function (global) {
  'use strict';

  var EXCEL_EPOCH = Date.UTC(1899, 11, 30); // Excel day 0 (includes the 1900 leap year bug offset)
  var DAY = 86400000;
  var ZONES = ['UTC', 'Europe/Berlin', 'Europe/London', 'America/New_York', 'America/Los_Angeles', 'Asia/Tokyo', 'Asia/Kolkata', 'Australia/Sydney'];

  function pad(n, size) {
    var s = String(Math.abs(n));
    while (s.length < (size || 2)) s = '0' + s;
    return s;
  }

  /*
   * mode: auto, s, ms, us, excel. Auto picks the unit of a plain number by its size:
   * up to 11 digits seconds, up to 14 ms, longer µs; a number with a fraction below 100000 is Excel.
   */
  function parse(input, mode) {
    var text = String(input).trim();
    if (!text) throw new Error('Enter a timestamp or a date.');
    var num = /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : null;
    var kind;
    var ms;
    if (num !== null) {
      kind = mode && mode !== 'auto' ? mode : guessUnit(text, num);
      if (kind === 's') ms = num * 1000;
      else if (kind === 'ms') ms = num;
      else if (kind === 'us') ms = num / 1000;
      else if (kind === 'excel') ms = excelToLocal(num);
      else throw new Error('Unknown unit');
    } else {
      if (mode && mode !== 'auto') throw new Error('This is not a number. Use Auto for dates written as text.');
      kind = 'text';
      ms = parseText(text);
    }
    var date = new Date(ms);
    if (isNaN(date.getTime()) || Math.abs(ms) > 8.64e15) throw new Error('This does not look like a date or timestamp.');
    return { date: date, kind: kind };
  }

  /* Excel serials are wall clock time without a zone; read them as local time. */
  function excelToLocal(serial) {
    var u = new Date(EXCEL_EPOCH + Math.round(serial * DAY));
    return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate(), u.getUTCHours(), u.getUTCMinutes(), u.getUTCSeconds(), u.getUTCMilliseconds()).getTime();
  }

  function guessUnit(text, num) {
    var digits = text.replace(/^-/, '').split('.')[0].length;
    if (text.indexOf('.') >= 0 && num > 0 && num < 100000) return 'excel';
    if (digits <= 11) return 's';
    if (digits <= 14) return 'ms';
    return 'us';
  }

  /* ISO 8601 and "YYYY-MM-DD HH:MM[:SS]" (read as local time), German "DD.MM.YYYY [HH:MM]", or whatever Date.parse knows. */
  function parseText(text) {
    var de = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(text);
    if (de) return new Date(+de[3], +de[2] - 1, +de[1], +(de[4] || 0), +(de[5] || 0), +(de[6] || 0)).getTime();
    var sql = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(text);
    if (sql) return new Date(+sql[1], +sql[2] - 1, +sql[3], +sql[4], +sql[5], +(sql[6] || 0), +((sql[7] || '0') + '00').slice(0, 3)).getTime();
    var day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (day) return new Date(+day[1], +day[2] - 1, +day[3]).getTime();
    return Date.parse(text);
  }

  function offsetText(minutes) {
    var sign = minutes <= 0 ? '+' : '-'; // getTimezoneOffset is inverted
    var abs = Math.abs(minutes);
    return sign + pad(Math.floor(abs / 60)) + ':' + pad(abs % 60);
  }

  function localIso(date) {
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + 'T' +
      pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds()) + offsetText(date.getTimezoneOffset());
  }

  /* ISO 8601 week number and week year (weeks start Monday, week 1 holds the first Thursday). */
  function isoWeek(date) {
    var d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    var weekday = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - weekday);
    var yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
    return { year: d.getUTCFullYear(), week: Math.ceil(((d - yearStart) / DAY + 1) / 7) };
  }

  function dayOfYear(date) {
    return Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(date.getFullYear(), 0, 1)) / DAY) + 1;
  }

  function relative(date, now) {
    var diff = (date.getTime() - now.getTime()) / 1000;
    var units = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60], ['second', 1]];
    for (var i = 0; i < units.length; i++) {
      if (Math.abs(diff) >= units[i][1] || units[i][0] === 'second') {
        var value = Math.round(diff / units[i][1]);
        if (global.Intl && Intl.RelativeTimeFormat) return new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(value, units[i][0]);
        return value + ' ' + units[i][0] + 's';
      }
    }
    return '';
  }

  /* Weeks of a month (Monday first), padded with null, for the calendar. month is 0-11. */
  function monthWeeks(year, month) {
    var first = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7;
    var days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    var cells = [];
    var i;
    for (i = 0; i < first; i++) cells.push(null);
    for (i = 1; i <= days; i++) cells.push(i);
    while (cells.length % 7) cells.push(null);
    var weeks = [];
    for (i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
    return weeks;
  }

  function inZone(date, zone) {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: zone, weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZoneName: 'short'
    }).format(date);
  }

  /* All output rows for a date. now and zone are passed in so tests are stable. */
  function formats(date, opts) {
    var now = (opts && opts.now) || new Date();
    var zone = (opts && opts.zone) || 'UTC';
    var week = isoWeek(date);
    var ms = date.getTime();
    var excel = (ms - EXCEL_EPOCH - date.getTimezoneOffset() * 60000) / DAY; // Excel stores local wall time
    var localZone = (global.Intl && Intl.DateTimeFormat().resolvedOptions().timeZone) || 'local';
    return [
      { label: 'Local (' + localZone + ')', value: inZone(date, localZone === 'local' ? undefined : localZone) },
      { label: zone, value: inZone(date, zone) },
      { label: 'ISO 8601 UTC', value: date.toISOString() },
      { label: 'ISO 8601 local', value: localIso(date) },
      { label: 'Unix seconds', value: String(Math.floor(ms / 1000)) },
      { label: 'Unix milliseconds', value: String(ms) },
      { label: 'RFC 2822 / HTTP', value: date.toUTCString() },
      { label: 'SQL datetime (local)', value: localIso(date).slice(0, 19).replace('T', ' ') },
      { label: 'Excel serial (local)', value: String(Math.round(excel * 100000) / 100000) },
      { label: 'Relative', value: relative(date, now) },
      { label: 'ISO week, day of year', value: week.year + '-W' + pad(week.week) + ', day ' + dayOfYear(date) }
    ];
  }

  function zoneList() {
    var all = global.Intl && Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone') : [];
    return ZONES.concat(all.filter(function (z) { return ZONES.indexOf(z) < 0; }));
  }

  var KIND_LABEL = { s: 'Unix seconds', ms: 'Unix milliseconds', us: 'Unix microseconds', excel: 'Excel serial date', text: 'date text' };

  global.Toolbox.register({
    id: 'timestamp',
    name: 'Timestamp converter',
    title: 'Timestamp converter',
    category: 'it',
    icon: 'clock',
    description: 'Turn Unix time and other date formats into readable dates.',
    keywords: ['timestamp', 'unix', 'epoch', 'time', 'date', 'iso 8601', 'utc', 'timezone', 'excel', 'convert', 'datum', 'zeit', 'uhrzeit', 'zeitstempel', 'zeitzone'],
    logic: { parse: parse, formats: formats, isoWeek: isoWeek, relative: relative, monthWeeks: monthWeeks },
    render: function (container, ui) {
      var h = ui.h;
      var store = global.Toolbox.storage;
      var opts = store.read('timestamp.options', { mode: 'auto', zone: 'UTC' });
      var nowValue = h('code', {});
      var result = h('div', { class: 'stack' });
      var when = h('div', { class: 'when-row' });
      var shown = null;
      var relText = h('p', { class: 'when__relative' });
      var info = h('p', { class: 'muted' });
      var input = ui.textField({ label: 'Timestamp or date', placeholder: '1765915200, 2026-12-16T20:00:00Z, 16.12.2026 21:00', onInput: run });
      var ticker = setInterval(tick, 1000);

      function tick() {
        nowValue.textContent = String(Math.floor(Date.now() / 1000));
        if (shown) relText.textContent = relative(shown, new Date());
      }

      /* The date in words, how far away it is, and where it sits in its month. Local time. */
      function showWhen(date) {
        shown = date;
        when.textContent = '';
        relText.textContent = relative(date, new Date());
        var weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'long' }).format(date);
        var long = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
        var clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(date);
        var title = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(date);
        when.appendChild(h('div', { class: 'when' }, [
          h('p', { class: 'when__date' }, [weekday, h('br'), long]),
          h('p', { class: 'when__time' }, clock),
          relText
        ]));
        when.appendChild(ui.monthCalendar({ title: title, weeks: monthWeeks(date.getFullYear(), date.getMonth()), mark: date.getDate() }));
      }

      function run() {
        result.textContent = '';
        when.textContent = '';
        shown = null;
        try {
          var parsed = parse(input.value(), opts.mode);
          info.textContent = '';
          info.hidden = true;
          whenPanel.setMeta('Read as ' + KIND_LABEL[parsed.kind]);
          result.appendChild(ui.keyValue(formats(parsed.date, { zone: opts.zone })));
          showWhen(parsed.date);
        } catch (err) {
          info.hidden = false;
          whenPanel.setMeta('');
          info.textContent = err.message;
          info.className = 'muted' + (input.value().trim() ? ' is-error' : '');
        }
      }

      var mode = ui.segmented({
        label: 'Read numbers as',
        options: [{ value: 'auto', label: 'Auto' }, { value: 's', label: 'Seconds' }, { value: 'ms', label: 'Milliseconds' }, { value: 'us', label: 'Microseconds' }, { value: 'excel', label: 'Excel' }],
        value: opts.mode,
        onChange: function (v) { opts.mode = v; store.write('timestamp.options', opts); run(); }
      });
      var zone = ui.select({
        label: 'Other time zone',
        options: zoneList().map(function (z) { return { value: z, label: z }; }),
        value: opts.zone,
        onChange: function (v) { opts.zone = v; store.write('timestamp.options', opts); run(); }
      });

      container.appendChild(ui.panel({
        padded: true,
        body: [
          ui.fieldGrid([input.el, zone.el]),
          ui.toolbar([
            h('div', { class: 'field' }, [h('span', { class: 'field__label' }, 'Read numbers as'), mode.el]),
            ui.button({ label: 'Now', icon: 'clock', size: 'sm', onClick: function () { input.set(String(Math.floor(Date.now() / 1000))); run(); } }),
            h('span', { class: 'toolbar__spacer' }),
            h('span', { class: 'muted' }, ['Now: ', nowValue]),
            ui.copyButton(function () { return nowValue.textContent; }, { variant: 'ghost' })
          ])
        ]
      }).el);
      var whenPanel = ui.panel({ title: 'When', padded: true, body: [info, when] });
      container.appendChild(h('div', { class: 'grid-2 grid-2--wide-right' }, [
        whenPanel.el,
        ui.panel({ title: 'Formats', body: [result] }).el
      ]));
      tick();
      input.set(String(Math.floor(Date.now() / 1000)));
      run();
      return function () { clearInterval(ticker); };
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
