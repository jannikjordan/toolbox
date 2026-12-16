/* URL encode and decode (percent-encoding). */
(function (global) {
  'use strict';

  /* component: encodes everything except A-Z a-z 0-9 - _ . ! ~ * ' ( ). full: keeps URL syntax like / ? & =. */
  function encode(text, scope) {
    return scope === 'full' ? encodeURI(text) : encodeURIComponent(text);
  }

  /* "+" is a space in form-encoded query strings, so treat it as one when asked. */
  function decode(text, plusAsSpace) {
    var input = plusAsSpace ? text.replace(/\+/g, ' ') : text;
    return decodeURIComponent(input);
  }

  global.Toolbox.register({
    id: 'url',
    name: 'URL encode',
    title: 'URL encode and decode',
    category: 'it',
    icon: 'link',
    description: 'Percent-encode text for URLs or decode it back.',
    keywords: ['percent', 'uri', 'query', 'escape', 'url', 'link', 'web address', 'kodieren'],
    logic: { encode: encode, decode: decode },
    render: function (container, ui) {
      var mode = 'encode';
      var io;
      var picker = ui.segmented({
        label: 'Mode',
        options: [{ value: 'encode', label: 'Encode' }, { value: 'decode', label: 'Decode' }],
        value: mode,
        onChange: function (value) {
          if (!io.output.classList.contains('is-error')) io.input.value = io.output.value;
          mode = value;
          io.update();
        }
      });
      var full = ui.checkbox({ label: 'Keep URL characters (/ ? & = :)', onChange: function () { io.update(); } });
      var plus = ui.checkbox({ label: 'Decode + as space', checked: true, onChange: function () { io.update(); } });
      io = ui.textIO(container, {
        placeholder: 'https://example.com/search?q=hello world',
        example: function () { return mode === 'decode' ? 'Gr%C3%BC%C3%9Fe%20aus%20Kiel%20%26%20Hamburg' : 'Grüße aus Kiel & Hamburg'; },
        controls: [picker.el],
        footer: [full.el, plus.el],
        transform: function (text) {
          try {
            return { ok: true, value: mode === 'encode' ? encode(text, full.value() ? 'full' : 'component') : decode(text, plus.value()) };
          } catch (e) {
            return { ok: false, error: 'Malformed percent-encoding, for example a lone % sign.' };
          }
        }
      });
      io.input.focus();
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
