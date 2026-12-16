/* Base64 encode and decode. UTF-8 safe, optional URL-safe alphabet. */
(function (global) {
  'use strict';

  function encode(text, urlSafe) {
    var bytes = new TextEncoder().encode(text);
    var binary = '';
    for (var i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    var out = btoa(binary);
    return urlSafe ? out.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : out;
  }

  /* Accepts standard and URL-safe input, with or without padding and whitespace. */
  function decode(text) {
    var clean = text.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) throw new Error('Not valid Base64');
    while (clean.length % 4) clean += '=';
    var binary = atob(clean);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  }

  global.Toolbox.register({
    id: 'base64',
    name: 'Base64',
    title: 'Base64 encode and decode',
    category: 'it',
    icon: 'binary',
    description: 'Encode text to Base64 or decode it back. UTF-8 safe.',
    keywords: ['encode', 'decode', 'b64', 'base 64', 'kodieren', 'dekodieren'],
    logic: { encode: encode, decode: decode },
    render: function (container, ui) {
      var mode = 'encode';
      var io;
      var picker = ui.segmented({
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
      var urlSafe = ui.checkbox({ label: 'URL-safe alphabet (- and _)', onChange: function () { io.update(); } });
      io = ui.textIO(container, {
        placeholder: 'Type or paste text',
        example: function () { return mode === 'decode' ? 'SGVsbG8sIHdvcmxkIQ==' : 'Hello, world!'; },
        controls: [picker.el],
        footer: [urlSafe.el],
        transform: function (text) {
          try {
            return { ok: true, value: mode === 'encode' ? encode(text, urlSafe.value()) : decode(text) };
          } catch (e) {
            return { ok: false, error: 'Not valid Base64 (or not UTF-8 text). Check for stray characters.' };
          }
        }
      });
      io.input.focus();
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
