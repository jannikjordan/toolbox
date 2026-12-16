/*
 * Cron explainer and planner: plain English description (cRonstrue), the next run times
 * in local time, and five fields plus presets to build an expression.
 * Next runs follow standard Unix cron (Vixie): when day of month and weekday are both
 * restricted, a day matches if either one does.
 */
(function (global) {
  'use strict';

  var FIELDS = [
    { key: 'minute', label: 'Minute', min: 0, max: 59 },
    { key: 'hour', label: 'Hour', min: 0, max: 23 },
    { key: 'day', label: 'Day of month', min: 1, max: 31 },
    { key: 'month', label: 'Month', min: 1, max: 12, names: ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'], offset: 1 },
    { key: 'weekday', label: 'Weekday', min: 0, max: 7, names: ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'], offset: 0 }
  ];
  var ALIASES = {
    '@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *', '@monthly': '0 0 1 * *',
    '@weekly': '0 0 * * 0', '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@hourly': '0 * * * *'
  };
  var PRESETS = [
    { label: 'Every 5 minutes', expr: '*/5 * * * *' },
    { label: 'Hourly', expr: '0 * * * *' },
    { label: 'Daily 02:00', expr: '0 2 * * *' },
    { label: 'Weekdays 08:00', expr: '0 8 * * 1-5' },
    { label: 'Sundays 03:30', expr: '30 3 * * 0' },
    { label: 'Monthly, 1st 00:00', expr: '0 0 1 * *' }
  ];
  var DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  function fieldValue(text, field) {
    var upper = text.toUpperCase();
    if (field.names) {
      var at = field.names.indexOf(upper);
      if (at >= 0) return at + field.offset;
    }
    if (!/^\d+$/.test(text)) throw new Error(field.label + ': "' + text + '" is not a number');
    var n = Number(text);
    if (n < field.min || n > field.max) throw new Error(field.label + ' must be ' + field.min + ' to ' + field.max + ', not ' + n);
    return n;
  }

  /* One field to a Set of allowed values, plus whether it was "*". */
  function parseField(text, field) {
    var values = {};
    var any = false;
    text.split(',').forEach(function (part) {
      if (part === '') throw new Error(field.label + ': empty list entry');
      var stepAt = part.indexOf('/');
      var range = stepAt >= 0 ? part.slice(0, stepAt) : part;
      var step = stepAt >= 0 ? Number(part.slice(stepAt + 1)) : 1;
      if (!(step >= 1) || Math.floor(step) !== step) throw new Error(field.label + ': bad step in "' + part + '"');
      var from;
      var to;
      if (range === '*') {
        from = field.min;
        to = field.key === 'weekday' ? 6 : field.max;
        if (stepAt < 0) any = true;
      } else if (range.indexOf('-') > 0) {
        from = fieldValue(range.split('-')[0], field);
        to = fieldValue(range.split('-')[1], field);
        if (from > to) throw new Error(field.label + ': range "' + range + '" goes backwards');
      } else {
        from = fieldValue(range, field);
        to = stepAt >= 0 ? (field.key === 'weekday' ? 6 : field.max) : from;
      }
      for (var v = from; v <= to; v += step) values[field.key === 'weekday' && v === 7 ? 0 : v] = true;
    });
    return { values: values, any: any };
  }

  function normalize(expr) {
    var text = String(expr).trim().replace(/\s+/g, ' ');
    return ALIASES[text.toLowerCase()] || text;
  }

  /* Parse a 5 field cron expression. Throws with a readable message. */
  function parse(expr) {
    var text = normalize(expr);
    if (!text) throw new Error('Enter a cron expression, for example */5 * * * *');
    var parts = text.split(' ');
    if (parts.length !== 5) {
      throw new Error('Next runs need 5 fields (minute hour day month weekday); this has ' + parts.length + '.');
    }
    var out = {};
    FIELDS.forEach(function (field, i) { out[field.key] = parseField(parts[i], field); });
    return out;
  }

  function dayMatches(spec, date) {
    var dom = spec.day.values[date.getDate()];
    var dow = spec.weekday.values[date.getDay()];
    if (spec.day.any && spec.weekday.any) return true;
    if (spec.day.any) return !!dow;
    if (spec.weekday.any) return !!dom;
    return !!(dom || dow);
  }

  /* The next count run times after from (a Date), in the browser's local time. */
  function nextRuns(expr, from, count) {
    var spec = parse(expr);
    var d = new Date(from.getTime());
    d.setSeconds(0, 0);
    d.setMinutes(d.getMinutes() + 1);
    var runs = [];
    var limit = new Date(from.getTime());
    limit.setFullYear(limit.getFullYear() + 5);
    while (runs.length < count && d < limit) {
      if (!spec.month.values[d.getMonth() + 1]) {
        d.setMonth(d.getMonth() + 1, 1);
        d.setHours(0, 0, 0, 0);
      } else if (!dayMatches(spec, d)) {
        d.setDate(d.getDate() + 1);
        d.setHours(0, 0, 0, 0);
      } else if (!spec.hour.values[d.getHours()]) {
        d.setHours(d.getHours() + 1, 0, 0, 0);
      } else if (!spec.minute.values[d.getMinutes()]) {
        d.setMinutes(d.getMinutes() + 1, 0, 0);
      } else {
        runs.push(new Date(d.getTime()));
        d.setMinutes(d.getMinutes() + 1, 0, 0);
      }
    }
    return runs;
  }

  function describe(expr) {
    var lib = global.cronstrue;
    if (!lib) throw new Error('cronstrue (src/vendor/cronstrue) is not loaded');
    try {
      return lib.toString(String(expr).trim(), { use24HourTimeFormat: true, verbose: false });
    } catch (e) {
      throw new Error(String(e && e.message ? e.message : e).replace(/^Error: /, ''));
    }
  }

  function pad(n) { return n < 10 ? '0' + n : String(n); }

  function formatRun(date) {
    return DAY_NAMES[date.getDay()] + ' ' + date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
      ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
  }

  function split(expr) {
    var parts = normalize(expr).split(' ');
    return parts.length === 5 ? parts : null;
  }

  global.Toolbox.register({
    id: 'cron',
    name: 'Cron explainer',
    title: 'Cron explainer and planner',
    category: 'code',
    icon: 'calendar',
    description: 'What a cron expression means in plain words, when it runs next, and a builder for new ones.',
    keywords: ['cron', 'crontab', 'schedule', 'job', 'timer', 'next run', 'quartz', 'planner', 'zeitplan', 'aufgabenplanung'],
    logic: { parse: parse, nextRuns: nextRuns, describe: describe, formatRun: formatRun, normalize: normalize },
    render: function (container, ui) {
      var h = ui.h;
      var store = global.Toolbox.storage;
      var expr = ui.textField({ label: 'Cron expression', value: store.read('cron.expr', '0 8 * * 1-5'), onInput: function () { fromExpr(); } });
      var summary = h('p', { class: 'cron-summary' });
      var error = h('p', { class: 'muted is-error', hidden: true });
      var runs = h('ol', { class: 'run-list' });
      var zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local time';
      var runsPanel = ui.panel({ title: 'Next 10 runs', meta: '', padded: true, body: runs });

      var fieldInputs = FIELDS.map(function (field) {
        var f = ui.textField({ label: field.label, onInput: fromFields });
        return f;
      });

      function show() {
        var value = expr.value();
        store.write('cron.expr', value);
        error.hidden = true;
        runs.textContent = '';
        runsPanel.setMeta('');
        try {
          summary.textContent = describe(value);
        } catch (err) {
          summary.textContent = '';
          error.textContent = err.message;
          error.hidden = false;
          return;
        }
        try {
          var list = nextRuns(value, new Date(), 10);
          list.forEach(function (d) { runs.appendChild(h('li', {}, h('code', {}, formatRun(d)))); });
          if (!list.length) runs.appendChild(h('li', { class: 'muted' }, 'No run in the next 5 years.'));
          runsPanel.setMeta(zone);
        } catch (err) {
          runs.appendChild(h('li', { class: 'muted' }, err.message));
        }
      }

      function fromExpr() {
        var parts = split(expr.value());
        fieldInputs.forEach(function (f, i) { f.set(parts ? parts[i] : ''); });
        show();
      }

      function fromFields() {
        expr.set(fieldInputs.map(function (f) { return f.value().trim() || '*'; }).join(' '));
        show();
      }

      var presets = ui.toolbar(PRESETS.map(function (p) {
        return ui.button({ label: p.label, size: 'sm', onClick: function () { expr.set(p.expr); fromExpr(); } });
      }));

      container.appendChild(ui.panel({
        padded: true,
        body: [expr.el, summary, error, ui.toolbar([ui.copyButton(function () { return expr.value(); }, { label: 'Copy expression', variant: 'secondary' })])]
      }).el);
      container.appendChild(h('div', { class: 'grid-2' }, [
        ui.panel({
          title: 'Build', padded: true,
          body: [h('div', { class: 'field-grid field-grid--5' }, fieldInputs.map(function (f) { return f.el; })), presets,
            h('p', { class: 'muted' }, 'Each field: * any, 5 one value, 1-5 range, 1,15 list, */10 every 10. Weekday 0 or 7 is Sunday; names like MON or JAN work too.')]
        }).el,
        runsPanel.el
      ]));
      fromExpr();
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
