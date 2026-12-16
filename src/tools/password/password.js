/*
 * Password generator: random characters (passwords, tokens, IDs) or random words (passphrases).
 * Both use crypto.getRandomValues without bias. Words come from the EFF large wordlist
 * (7776 words, about 12.9 bits each), picked with rejection sampling.
 */
(function (global) {
  'use strict';

  var chars = (function () {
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

    return { buildPool: buildPool, generate: generate, entropyBits: entropyBits, strength: strength };
  })();

  var words = (function () {
    var SEPARATORS = { dash: '-', space: ' ', dot: '.', none: '' };

    function wordlist() {
      var list = global.ToolboxWordlists && global.ToolboxWordlists.effLarge;
      if (!list) throw new Error('Wordlist (src/vendor/eff-wordlist) is not loaded');
      return list;
    }

    /* Unbiased integer in [0, n). randomValues is injectable for tests. */
    function randomIndex(n, randomValues) {
      var fill = randomValues || function (arr) { return global.crypto.getRandomValues(arr); };
      var limit = Math.floor(0x100000000 / n) * n;
      var buf = new Uint32Array(1);
      for (;;) {
        fill(buf);
        if (buf[0] < limit) return buf[0] % n;
      }
    }

    /* opts: words, separator, capitalize, number (append a digit to one random word). */
    function generate(opts, randomValues) {
      var list = wordlist();
      var words = [];
      for (var i = 0; i < opts.words; i++) {
        var word = list[randomIndex(list.length, randomValues)];
        words.push(opts.capitalize ? word.charAt(0).toUpperCase() + word.slice(1) : word);
      }
      if (opts.number && words.length) {
        var at = randomIndex(words.length, randomValues);
        words[at] += String(randomIndex(10, randomValues));
      }
      return words.join(SEPARATORS[opts.separator] === undefined ? '-' : SEPARATORS[opts.separator]);
    }

    function entropyBits(opts) {
      var bits = opts.words * Math.log2(wordlist().length);
      if (opts.number && opts.words) bits += Math.log2(10 * opts.words);
      return Math.round(bits);
    }

    return { generate: generate, entropyBits: entropyBits, randomIndex: randomIndex };
  })();

  function renderChars(container, ui) {
      var h = ui.h;
      var store = global.Toolbox.storage;
      var opts = store.read('random-string.options', { upper: true, lower: true, digits: true, symbols: false, noLookAlikes: true, length: 24, count: 1 });

      var results = h('div', { class: 'stack' });
      var info = h('span', { class: 'muted' });
      var badgeSlot = h('span', { class: 'toolbar__spacer' });

      function save() { store.write('random-string.options', opts); }

      function run() {
        var pool = chars.buildPool(opts);
        var bits = chars.entropyBits(pool.length, opts.length);
        var s = chars.strength(bits);
        results.textContent = '';
        for (var i = 0; i < opts.count; i++) {
          var value = pool ? chars.generate(pool, opts.length) : '';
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

  function renderWords(container, ui) {
      var h = ui.h;
      var store = global.Toolbox.storage;
      var opts = store.read('passphrase.options', { words: 6, separator: 'dash', capitalize: true, number: true, count: 1 });
      var results = h('div', { class: 'stack' });
      var info = h('span', { class: 'muted' });
      var badgeSlot = h('span', { class: 'toolbar__spacer' });

      function run() {
        results.textContent = '';
        for (var i = 0; i < opts.count; i++) {
          var value = words.generate(opts);
          results.appendChild(h('div', { class: 'result-row' }, [
            h('code', { class: 'result-row__value' }, value),
            ui.copyButton((function (v) { return function () { return v; }; })(value), { variant: 'secondary' })
          ]));
        }
        var bits = words.entropyBits(opts);
        info.textContent = opts.words + ' words from 7,776, about ' + bits + ' bits of entropy';
        badgeSlot.textContent = '';
        var s = chars.strength(bits);
        badgeSlot.appendChild(ui.badge(s.label, s.tone));
      }

      function onChange(key) {
        return function (value) { opts[key] = value; store.write('passphrase.options', opts); run(); };
      }

      var wordCount = ui.slider({ label: 'Words', min: 3, max: 12, value: opts.words, onInput: onChange('words') });
      var count = ui.slider({ label: 'How many', min: 1, max: 10, value: opts.count, onInput: onChange('count') });
      var separator = ui.segmented({
        label: 'Separator',
        options: [{ value: 'dash', label: '-' }, { value: 'space', label: 'Space' }, { value: 'dot', label: '.' }, { value: 'none', label: 'None' }],
        value: opts.separator,
        onChange: onChange('separator')
      });
      var checks = [
        ui.checkbox({ label: 'Capitalize words', checked: opts.capitalize, onChange: onChange('capitalize') }).el,
        ui.checkbox({ label: 'Add a digit', checked: opts.number, onChange: onChange('number') }).el
      ];

      container.appendChild(ui.panel({
        padded: true,
        body: [results, ui.toolbar([ui.button({ label: 'Generate', variant: 'accent', onClick: run }), info, badgeSlot])]
      }).el);
      container.appendChild(ui.panel({
        padded: true,
        body: ui.grid([ui.stack([wordCount.el, count.el]), ui.stack([separator.el].concat(checks))])
      }).el);
      container.appendChild(h('p', { class: 'muted' }, 'Wordlist: EFF large wordlist, CC BY 3.0 US, Electronic Frontier Foundation.'));
      run();
  }

  global.Toolbox.register({
    id: 'password',
    name: 'Password generator',
    title: 'Password and passphrase generator',
    category: 'generators',
    icon: 'key-round',
    description: 'Strong passwords, tokens and IDs from random characters, or easy to type passphrases from random words.',
    keywords: ['password', 'passphrase', 'password generator', 'random string', 'token', 'diceware', 'eff', 'words', 'generator', 'random', 'passwort', 'kennwort', 'generate', 'create', 'strong'],
    logic: {
      buildPool: chars.buildPool, generate: chars.generate, entropyBits: chars.entropyBits, strength: chars.strength,
      passphrase: words.generate, passphraseBits: words.entropyBits, randomIndex: words.randomIndex
    },
    render: function (container, ui) {
      var store = global.Toolbox.storage;
      var kind = store.read('password.kind', 'chars');
      var body = ui.h('div', { class: 'page-body' });

      function show() {
        body.textContent = '';
        (kind === 'words' ? renderWords : renderChars)(body, ui);
      }

      var picker = ui.segmented({
        label: 'Type',
        options: [{ value: 'chars', label: 'Random characters' }, { value: 'words', label: 'Words (passphrase)' }],
        value: kind,
        onChange: function (value) { kind = value; store.write('password.kind', value); show(); }
      });
      container.appendChild(ui.toolbar([picker.el]));
      container.appendChild(body);
      show();
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
