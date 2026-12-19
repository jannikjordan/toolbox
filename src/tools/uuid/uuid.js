/*
 * UUID generator and inspector. v4 is random, v7 starts with the Unix time in ms so values
 * sort by creation time (good for database keys). Randomness from crypto.getRandomValues.
 */
(function (global) {
  'use strict';

  var PATTERN = /^[{(]?([0-9a-f]{8})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{12})[})]?$/i;

  function randomBytes(n, fill) {
    var bytes = new Uint8Array(n);
    (fill || function (arr) { return global.crypto.getRandomValues(arr); })(bytes);
    return bytes;
  }

  function hex(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i++) out += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
    return out.slice(0, 8) + '-' + out.slice(8, 12) + '-' + out.slice(12, 16) + '-' + out.slice(16, 20) + '-' + out.slice(20);
  }

  /* RFC 9562: set version nibble and the 10xx variant bits. */
  function stamp(bytes, version) {
    bytes[6] = (bytes[6] & 0x0f) | (version << 4);
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    return bytes;
  }

  function v4(fill) {
    return hex(stamp(randomBytes(16, fill), 4));
  }

  /* 48 bit big endian Unix ms, then random. now and fill are injectable for tests. */
  function v7(now, fill) {
    var bytes = randomBytes(16, fill);
    var ms = now === undefined ? Date.now() : now;
    for (var i = 5; i >= 0; i--) {
      bytes[i] = ms % 256;
      ms = Math.floor(ms / 256);
    }
    return hex(stamp(bytes, 7));
  }

  /* opts: upper, hyphens, braces */
  function style(uuid, opts) {
    var out = opts.hyphens === false ? uuid.replace(/-/g, '') : uuid;
    if (opts.upper) out = out.toUpperCase();
    return opts.braces ? '{' + out + '}' : out;
  }

  /* Read a UUID: version, variant and, for v1/v6/v7, the time inside. Returns null if it is not one. */
  function inspect(text) {
    var m = PATTERN.exec(String(text).trim());
    if (!m) return null;
    var h = (m[1] + m[2] + m[3] + m[4] + m[5]).toLowerCase();
    var canonical = h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
    var version = parseInt(h[12], 16);
    var v = parseInt(h[16], 16);
    var variant = v < 8 ? 'NCS (old)' : v < 12 ? 'RFC 9562' : v < 14 ? 'Microsoft (old)' : 'reserved';
    var info = { canonical: canonical, version: version, variant: variant, time: null };
    if (h === '00000000000000000000000000000000') info.special = 'nil';
    else if (h === 'ffffffffffffffffffffffffffffffff') info.special = 'max';
    else if (variant === 'RFC 9562' && version === 7) info.time = new Date(parseInt(h.slice(0, 12), 16));
    else if (variant === 'RFC 9562' && (version === 1 || version === 6)) {
      /* 60 bit count of 100 ns since 1582-10-15. */
      var ticks = version === 1 ? h.slice(13, 16) + h.slice(8, 12) + h.slice(0, 8) : h.slice(0, 12) + h.slice(13, 16);
      info.time = new Date(parseInt(ticks, 16) / 10000 - 12219292800000);
    }
    return info;
  }

  /*
   * Split a canonical UUID into runs of [part, text] so each part can be coloured.
   * Parts: time, version, variant, node (v1 MAC), random, sep (hyphen). Joined, the texts give the input back.
   */
  function anatomy(info) {
    var c = info.canonical;
    var timed = !info.special && info.variant === 'RFC 9562' && (info.version === 1 || info.version === 6 || info.version === 7);
    function partAt(i) {
      if (c[i] === '-') return 'sep';
      if (info.special) return 'random';
      if (i === 14) return 'version';
      if (i === 19) return 'variant';
      if (timed && (i < 13 || (info.version !== 7 && i < 18))) return 'time';
      if (info.version === 1 && i >= 24) return 'node';
      return 'random';
    }
    var runs = [];
    for (var i = 0; i < c.length; i++) {
      var part = partAt(i);
      var last = runs[runs.length - 1];
      if (last && last[0] === part) last[1] += c[i];
      else runs.push([part, c[i]]);
    }
    return runs;
  }

  var PART_NAMES = { time: 'Time', version: 'Version', variant: 'Variant', node: 'Device (MAC)', random: 'Random' };

  var VERSION_NAMES = { 1: 'time and MAC', 3: 'MD5 name', 4: 'random', 5: 'SHA-1 name', 6: 'reordered time', 7: 'Unix time and random', 8: 'custom' };

  global.Toolbox.register({
    id: 'uuid',
    name: 'UUID generator',
    title: 'UUID generator',
    category: 'generators',
    icon: 'fingerprint-pattern',
    description: 'Create unique IDs (UUID or GUID), or check one.',
    keywords: ['uuid', 'guid', 'v4', 'v7', 'unique id', 'identifier', 'random', 'generator', 'newid', 'eindeutige id'],
    logic: { v4: v4, v7: v7, style: style, inspect: inspect, anatomy: anatomy },
    render: function (container, ui) {
      var h = ui.h;
      var store = global.Toolbox.storage;
      var opts = store.read('uuid.options', { version: 'v4', count: 1, upper: false, hyphens: true, braces: false });
      var results = h('div', { class: 'stack' });
      var values = [];

      function run() {
        values = [];
        results.textContent = '';
        for (var i = 0; i < opts.count; i++) values.push(style(opts.version === 'v7' ? v7() : v4(), opts));
        values.forEach(function (value) {
          results.appendChild(h('div', { class: 'result-row' }, [
            h('code', { class: 'result-row__value' }, value),
            ui.copyButton(function () { return value; }, { variant: 'secondary' })
          ]));
        });
        if (checkPanel) inspectInput(check.value());
      }

      function onChange(key) {
        return function (value) { opts[key] = value; store.write('uuid.options', opts); run(); };
      }

      var version = ui.segmented({
        label: 'Version', value: opts.version, onChange: onChange('version'),
        options: [{ value: 'v4', label: 'v4 random' }, { value: 'v7', label: 'v7 time ordered' }]
      });
      var count = ui.slider({ label: 'How many', min: 1, max: 50, value: opts.count, onInput: onChange('count') });

      var check = ui.textField({ label: 'Check a UUID', placeholder: 'Paste any UUID or GUID', onInput: inspectInput });
      var checkOut = h('div', { class: 'stack' });

      /* An empty Check field explains the first generated UUID, so the breakdown is visible right away. */
      function inspectInput(text) {
        checkOut.textContent = '';
        var own = text.trim() !== '';
        checkPanel.setMeta(own ? '' : 'Showing the first UUID above');
        var info = inspect(own ? text : values[0] || '');
        if (!info && !own) return;
        if (!info) {
          checkOut.appendChild(h('p', { class: 'muted is-error' }, 'Not a UUID: expected 32 hex digits, optionally with hyphens or braces.'));
          return;
        }
        var rows = [
          { label: 'Version', value: info.special ? info.special + ' UUID' : info.version + (VERSION_NAMES[info.version] ? ' (' + VERSION_NAMES[info.version] + ')' : '') },
          { label: 'Variant', value: info.variant }
        ];
        if (info.time) rows.push({ label: 'Created', value: info.time.toISOString() });
        var runs = anatomy(info);
        var used = {};
        checkOut.appendChild(h('code', { class: 'uuid-parts', 'aria-label': 'Parts of the UUID' }, runs.map(function (r) {
          used[r[0]] = true;
          return h('span', { class: 'uuid-part uuid-part--' + r[0] }, r[1]);
        })));
        checkOut.appendChild(h('div', { class: 'uuid-legend' }, Object.keys(PART_NAMES).filter(function (k) { return used[k]; }).map(function (k) {
          return h('span', { class: 'uuid-legend__item uuid-part--' + k }, PART_NAMES[k]);
        })));
        checkOut.appendChild(ui.keyValue(rows));
      }

      container.appendChild(ui.panel({
        padded: true,
        body: [results, ui.toolbar([
          ui.button({ label: 'Generate', variant: 'accent', onClick: run }),
          ui.copyButton(function () { return values.join('\n'); }, { label: 'Copy all', variant: 'secondary' })
        ])]
      }).el);
      var optionsPanel = ui.panel({
        title: 'Options', padded: true,
        body: [
          h('div', { class: 'field' }, [h('span', { class: 'field__label' }, 'Version'), version.el]),
          count.el,
          ui.checkbox({ label: 'Uppercase', checked: opts.upper, onChange: onChange('upper') }).el,
          ui.checkbox({ label: 'Hyphens', checked: opts.hyphens, onChange: onChange('hyphens') }).el,
          ui.checkbox({ label: 'Braces { } (Windows, SQL Server style)', checked: opts.braces, onChange: onChange('braces') }).el
        ]
      });
      var checkPanel = ui.panel({ title: 'Check', padded: true, body: [check.el, checkOut] });
      container.appendChild(h('div', { class: 'grid-2 grid-2--wide-right' }, [optionsPanel.el, checkPanel.el]));
      run();
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
