/* Case converter: UPPER, lower, Title, Sentence, camelCase, snake_case, kebab-case, CONSTANT_CASE. */
(function (global) {
  'use strict';

  /* Splits "helloWorld foo_bar-baz" into ["hello", "World", "foo", "bar", "baz"]. */
  function words(text) {
    return text
      .replace(/([\p{Ll}\d])(\p{Lu})/gu, '$1 $2')
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean);
  }

  function capitalize(word) {
    return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
  }

  var MODES = {
    upper: function (line) { return line.toUpperCase(); },
    lower: function (line) { return line.toLowerCase(); },
    title: function (line) { return line.toLowerCase().replace(/(^|\s)(\S)/g, function (m, space, ch) { return space + ch.toUpperCase(); }); },
    sentence: function (line) { var l = line.toLowerCase(); return l.replace(/^(\s*)(\S)/, function (m, space, ch) { return space + ch.toUpperCase(); }); },
    camel: function (line) { return words(line).map(function (w, i) { return i ? capitalize(w) : w.toLowerCase(); }).join(''); },
    snake: function (line) { return words(line).map(function (w) { return w.toLowerCase(); }).join('_'); },
    kebab: function (line) { return words(line).map(function (w) { return w.toLowerCase(); }).join('-'); },
    constant: function (line) { return words(line).map(function (w) { return w.toUpperCase(); }).join('_'); }
  };

  /* Converts line by line so multi-line input keeps its lines. */
  function convert(text, mode) {
    var fn = MODES[mode];
    if (!fn) throw new Error('Unknown mode: ' + mode);
    return text.split('\n').map(fn).join('\n');
  }

  /* Every case for text, in the order the tool lists them: [{ value, label, text }]. */
  function convertAll(text) {
    return OPTIONS.map(function (o) { return { value: o.value, label: o.label, text: convert(text, o.value) }; });
  }

  var OPTIONS = [
    { value: 'upper', label: 'UPPER' },
    { value: 'lower', label: 'lower' },
    { value: 'title', label: 'Title Case' },
    { value: 'sentence', label: 'Sentence case' },
    { value: 'camel', label: 'camelCase' },
    { value: 'snake', label: 'snake_case' },
    { value: 'kebab', label: 'kebab-case' },
    { value: 'constant', label: 'CONSTANT_CASE' }
  ];

  global.Toolbox.register({
    id: 'case',
    name: 'Change text case',
    category: 'text',
    icon: 'case-sensitive',
    description: 'Change text to UPPER, lower, Title case and more.',
    keywords: ['case converter', 'upper', 'lower', 'uppercase', 'lowercase', 'camel', 'snake', 'kebab', 'capital letters', 'small letters', 'großbuchstaben', 'kleinbuchstaben', 'schreibweise'],
    logic: { convert: convert, convertAll: convertAll, words: words },
    render: function (container, ui) {
      var h = ui.h;
      var EXAMPLE = 'the quick brown fox jumps over the lazy dog';
      var inputId = 'case-input';
      var input = ui.textarea({ id: inputId, placeholder: 'Type or paste text', onInput: update });
      var example = ui.exampleButton(function () { input.value = EXAMPLE; update(); input.focus(); });
      var list = h('div', { class: 'stack' });
      var inPanel = ui.panel({
        title: 'Input', labelFor: inputId, fill: true, body: input,
        actions: [example, ui.button({ label: 'Clear', variant: 'ghost', size: 'sm', onClick: function () { input.value = ''; update(); input.focus(); } })]
      });
      var outPanel = ui.panel({ title: 'Every case', body: list });

      /* All cases at once, so nobody has to pick a mode first. Empty input shows the example, dimmed. */
      function update() {
        var text = input.value;
        var sample = !text;
        list.textContent = '';
        var kv = ui.keyValue(convertAll(sample ? EXAMPLE : text).map(function (r) { return { label: r.label, value: r.text }; }), { pre: true });
        kv.classList.toggle('is-sample', sample);
        list.appendChild(kv);
        example.hidden = !sample;
        inPanel.setMeta(text.length + ' chars');
        outPanel.setMeta(sample ? 'Example, type on the left' : '');
      }

      container.appendChild(h('div', { class: 'grid-2 grid-2--wide-right' }, [inPanel.el, outPanel.el]));
      update();
      input.focus();
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
