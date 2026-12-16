/* Encode and decode: Base64 (UTF-8 safe, optional URL-safe alphabet) and URL percent-encoding in one tool. */
(function (global) {
  'use strict';

  function base64Encode(text, urlSafe) {
    var bytes = new TextEncoder().encode(text);
    var binary = '';
    for (var i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    var out = btoa(binary);
    return urlSafe ? out.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : out;
  }

  /* Accepts standard and URL-safe input, with or without padding and whitespace. */
  function base64Decode(text) {
    var clean = text.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) throw new Error('Not valid Base64');
    while (clean.length % 4) clean += '=';
    var binary = atob(clean);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  }

  /* component: encodes everything except A-Z a-z 0-9 - _ . ! ~ * ' ( ). full: keeps URL syntax like / ? & =. */
  function urlEncode(text, scope) {
    return scope === 'full' ? encodeURI(text) : encodeURIComponent(text);
  }

  /* "+" is a space in form-encoded query strings, so treat it as one when asked. */
  function urlDecode(text, plusAsSpace) {
    var input = plusAsSpace ? text.replace(/\+/g, ' ') : text;
    return decodeURIComponent(input);
  }

  var EXAMPLES = {
    base64: { encode: 'Hello, world!', decode: 'SGVsbG8sIHdvcmxkIQ==' },
    url: { encode: 'Grüße aus Kiel & Hamburg', decode: 'Gr%C3%BC%C3%9Fe%20aus%20Kiel%20%26%20Hamburg' }
  };

  var ERRORS = {
    base64: 'Not valid Base64 (or not UTF-8 text). Check for stray characters.',
    url: 'Malformed percent-encoding, for example a lone % sign.'
  };

  global.Toolbox.register({
    id: 'encode',
    name: 'Encode and decode',
    title: 'Base64 and URL encode and decode',
    category: 'it',
    icon: 'binary',
    description: 'Encode text to Base64 or URL percent-encoding, or decode it back. UTF-8 safe.',
    keywords: ['base64', 'base 64', 'b64', 'url', 'url encode', 'percent', 'uri', 'query', 'escape', 'link', 'web address', 'encode', 'decode', 'kodieren', 'dekodieren'],
    logic: { base64Encode: base64Encode, base64Decode: base64Decode, urlEncode: urlEncode, urlDecode: urlDecode },
    render: function (container, ui) {
      var store = global.Toolbox.storage;
      var format = store.read('encode.format', 'base64');
      var mode = 'encode';
      var io;
      var urlSafe = ui.checkbox({ label: 'URL-safe alphabet (- and _)', onChange: function () { io.update(); } });
      var full = ui.checkbox({ label: 'Keep URL characters (/ ? & = :)', onChange: function () { io.update(); } });
      var plus = ui.checkbox({ label: 'Decode + as space', checked: true, onChange: function () { io.update(); } });

      /* Only the options of the chosen format make sense, so hide the others. */
      function showOptions() {
        urlSafe.el.hidden = format !== 'base64';
        full.el.hidden = format !== 'url';
        plus.el.hidden = format !== 'url';
      }

      function run(text) {
        if (format === 'base64') return mode === 'encode' ? base64Encode(text, urlSafe.value()) : base64Decode(text);
        return mode === 'encode' ? urlEncode(text, full.value() ? 'full' : 'component') : urlDecode(text, plus.value());
      }

      var formatPicker = ui.segmented({
        label: 'Format',
        options: [{ value: 'base64', label: 'Base64' }, { value: 'url', label: 'URL' }],
        value: format,
        onChange: function (value) {
          format = value;
          store.write('encode.format', value);
          showOptions();
          io.update();
        }
      });
      var modePicker = ui.segmented({
        label: 'Mode',
        options: [{ value: 'encode', label: 'Encode' }, { value: 'decode', label: 'Decode' }],
        value: mode,
        onChange: function (value) {
          /* Swap: the old output becomes the new input, like most converters. */
          if (!io.output.classList.contains('is-error')) io.input.value = io.output.value;
          mode = value;
          io.update();
        }
      });
      io = ui.textIO(container, {
        placeholder: 'Type or paste text',
        example: function () { return EXAMPLES[format][mode]; },
        controls: [formatPicker.el, modePicker.el],
        footer: [urlSafe.el, full.el, plus.el],
        transform: function (text) {
          try {
            return { ok: true, value: run(text) };
          } catch (e) {
            return { ok: false, error: ERRORS[format] };
          }
        }
      });
      showOptions();
      io.input.focus();
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
