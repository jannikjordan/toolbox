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
    description: 'Convert text to UPPER, lower, Title, camelCase, snake_case and more.',
    keywords: ['case converter', 'upper', 'lower', 'uppercase', 'lowercase', 'camel', 'snake', 'kebab', 'capital letters', 'small letters', 'großbuchstaben', 'kleinbuchstaben', 'schreibweise'],
    logic: { convert: convert, words: words },
    render: function (container, ui) {
      var mode = global.Toolbox.storage ? global.Toolbox.storage.read('case.mode', 'upper') : 'upper';
      var io;
      var picker = ui.segmented({
        label: 'Target case',
        options: OPTIONS,
        value: mode,
        onChange: function (value) {
          mode = value;
          global.Toolbox.storage.write('case.mode', value);
          io.update();
        }
      });
      io = ui.textIO(container, {
        placeholder: 'Type or paste text',
        example: 'the quick brown fox jumps over the lazy dog',
        controls: [picker.el],
        transform: function (text) { return { ok: true, value: convert(text, mode) }; }
      });
      io.input.focus();
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
