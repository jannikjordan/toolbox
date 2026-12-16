/*
 * Passphrase generator: random words from the EFF large wordlist (7776 words, about 12.9 bits each),
 * picked with crypto.getRandomValues and rejection sampling, so every word is equally likely.
 */
(function (global) {
  'use strict';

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

  global.Toolbox.register({
    id: 'passphrase',
    name: 'Passphrase generator',
    title: 'Passphrase generator',
    category: 'generators',
    icon: 'key-round',
    description: 'Easy to type, hard to guess passwords made of random words from the EFF wordlist.',
    keywords: ['password', 'passphrase', 'diceware', 'eff', 'words', 'generator', 'random', 'passwort', 'kennwort', 'generate', 'create'],
    logic: { generate: generate, entropyBits: entropyBits, randomIndex: randomIndex },
    render: function (container, ui) {
      var h = ui.h;
      var store = global.Toolbox.storage;
      var opts = store.read('passphrase.options', { words: 6, separator: 'dash', capitalize: true, number: true, count: 1 });
      var results = h('div', { class: 'stack' });
      var info = h('span', { class: 'muted' });
      var badgeSlot = h('span', { class: 'toolbar__spacer' });
      var strength = global.Toolbox.get('random-string') ? global.Toolbox.get('random-string').logic.strength : null;

      function run() {
        results.textContent = '';
        for (var i = 0; i < opts.count; i++) {
          var value = generate(opts);
          results.appendChild(h('div', { class: 'result-row' }, [
            h('code', { class: 'result-row__value' }, value),
            ui.copyButton((function (v) { return function () { return v; }; })(value), { variant: 'secondary' })
          ]));
        }
        var bits = entropyBits(opts);
        info.textContent = opts.words + ' words from 7,776, about ' + bits + ' bits of entropy';
        badgeSlot.textContent = '';
        if (strength) {
          var s = strength(bits);
          badgeSlot.appendChild(ui.badge(s.label, s.tone));
        }
      }

      function onChange(key) {
        return function (value) { opts[key] = value; store.write('passphrase.options', opts); run(); };
      }

      var words = ui.slider({ label: 'Words', min: 3, max: 12, value: opts.words, onInput: onChange('words') });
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
        body: ui.grid([ui.stack([words.el, count.el]), ui.stack([separator.el].concat(checks))])
      }).el);
      container.appendChild(h('p', { class: 'muted' }, 'Wordlist: EFF large wordlist, CC BY 3.0 US, Electronic Frontier Foundation.'));
      run();
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
