/* Random string generator using crypto.getRandomValues (unbiased). */
(function (global) {
  'use strict';

  var SETS = {
    upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    lower: 'abcdefghijklmnopqrstuvwxyz',
    digits: '0123456789',
    symbols: '!@#$%^&*()-_=+[]{};:,.?'
  };
  var LOOK_ALIKES = /[O0Il1|]/g;

  function buildPool(options) {
    var pool = Object.keys(SETS).filter(function (key) { return options[key]; }).map(function (key) { return SETS[key]; }).join('');
    return options.noLookAlikes ? pool.replace(LOOK_ALIKES, '') : pool;
  }

  /* Rejection sampling avoids modulo bias. randomValues is injectable for tests. */
  function generate(pool, length, randomValues) {
    if (!pool) return '';
    var fill = randomValues || function (arr) { return global.crypto.getRandomValues(arr); };
    var limit = Math.floor(0x100000000 / pool.length) * pool.length;
    var out = [];
    var buf = new Uint32Array(Math.max(length, 16));
    while (out.length < length) {
      fill(buf);
      for (var i = 0; i < buf.length && out.length < length; i++) {
        if (buf[i] < limit) out.push(pool[buf[i] % pool.length]);
      }
    }
    return out.join('');
  }

  function entropyBits(poolSize, length) {
    return poolSize > 1 ? Math.round(length * Math.log2(poolSize)) : 0;
  }

  function strength(bits) {
    if (bits >= 128) return { label: 'Very strong', tone: 'success' };
    if (bits >= 80) return { label: 'Strong', tone: 'success' };
    if (bits >= 50) return { label: 'Fair', tone: 'warn' };
    return { label: 'Weak', tone: 'danger' };
  }

  global.Toolbox.register({
    id: 'random-string',
    name: 'Password generator',
    title: 'Password and token generator',
    category: 'generators',
    icon: 'dices',
    description: 'Passwords, tokens and IDs with your choice of length and characters.',
    keywords: ['random string', 'password', 'token', 'generator', 'random', 'password generator', 'passwort', 'kennwort', 'generate', 'create', 'strong'],
    logic: { buildPool: buildPool, generate: generate, entropyBits: entropyBits, strength: strength },
    render: function (container, ui) {
      var h = ui.h;
      var store = global.Toolbox.storage;
      var opts = store.read('random-string.options', { upper: true, lower: true, digits: true, symbols: false, noLookAlikes: true, length: 24, count: 1 });

      var results = h('div', { class: 'stack' });
      var info = h('span', { class: 'muted' });
      var badgeSlot = h('span', { class: 'toolbar__spacer' });

      function save() { store.write('random-string.options', opts); }

      function run() {
        var pool = buildPool(opts);
        var bits = entropyBits(pool.length, opts.length);
        var s = strength(bits);
        results.textContent = '';
        for (var i = 0; i < opts.count; i++) {
          var value = pool ? generate(pool, opts.length) : '';
          results.appendChild(h('div', { class: 'result-row' }, [
            h('code', { class: 'result-row__value' }, value || 'Pick at least one character set.'),
            value ? ui.copyButton((function (v) { return function () { return v; }; })(value), { variant: 'secondary' }) : null
          ]));
        }
        info.textContent = 'Pool: ' + pool.length + ' characters, about ' + bits + ' bits of entropy per string';
        badgeSlot.textContent = '';
        badgeSlot.appendChild(ui.badge(s.label, s.tone));
      }

      function onChange(key) {
        return function (value) { opts[key] = value; save(); run(); };
      }

      var length = ui.slider({ label: 'Length', min: 4, max: 128, value: opts.length, onInput: onChange('length') });
      var count = ui.slider({ label: 'How many', min: 1, max: 10, value: opts.count, onInput: onChange('count') });
      var sets = [
        ['upper', 'Uppercase', 'A-Z'], ['lower', 'Lowercase', 'a-z'], ['digits', 'Digits', '0-9'],
        ['symbols', 'Symbols', '!@#$%'], ['noLookAlikes', 'Exclude look-alikes', 'O 0 I l 1']
      ].map(function (s) {
        return ui.checkbox({ label: s[1], hint: s[2], checked: opts[s[0]], onChange: onChange(s[0]) }).el;
      });

      container.appendChild(ui.panel({
        padded: true,
        body: [results, ui.toolbar([ui.button({ label: 'Generate', variant: 'accent', onClick: run }), info, badgeSlot])]
      }).el);
      container.appendChild(ui.panel({
        padded: true,
        body: ui.grid([ui.stack([length.el, count.el]), ui.stack(sets)])
      }).el);
      run();
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
