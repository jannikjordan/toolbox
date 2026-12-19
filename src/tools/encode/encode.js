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

  /* Accepts standard and URL-safe input, with or without padding and whitespace, and data: URLs. */
  function base64Bytes(text) {
    var clean = text.trim().replace(/^data:[^,]*;base64,/i, '').replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) throw new Error('Not valid Base64');
    while (clean.length % 4) clean += '=';
    var binary = atob(clean);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function base64Decode(text) {
    return new TextDecoder('utf-8', { fatal: true }).decode(base64Bytes(text));
  }

  /* File types worth showing instead of as text, by their first bytes. preview: how the page can show it. */
  var SIGNATURES = [
    { magic: [0x89, 0x50, 0x4E, 0x47], mime: 'image/png', ext: 'png', label: 'PNG image', preview: 'image' },
    { magic: [0xFF, 0xD8, 0xFF], mime: 'image/jpeg', ext: 'jpg', label: 'JPEG image', preview: 'image' },
    { magic: [0x47, 0x49, 0x46, 0x38], mime: 'image/gif', ext: 'gif', label: 'GIF image', preview: 'image' },
    { magic: [0x52, 0x49, 0x46, 0x46], at8: [0x57, 0x45, 0x42, 0x50], mime: 'image/webp', ext: 'webp', label: 'WebP image', preview: 'image' },
    { magic: [0x42, 0x4D], mime: 'image/bmp', ext: 'bmp', label: 'BMP image', preview: 'image' },
    { magic: [0x00, 0x00, 0x01, 0x00], mime: 'image/x-icon', ext: 'ico', label: 'Icon', preview: 'image' },
    { magic: [0x25, 0x50, 0x44, 0x46], mime: 'application/pdf', ext: 'pdf', label: 'PDF document', preview: 'pdf' },
    { magic: [0x50, 0x4B, 0x03, 0x04], mime: 'application/zip', ext: 'zip', label: 'ZIP archive (or docx, xlsx)' },
    { magic: [0x1F, 0x8B], mime: 'application/gzip', ext: 'gz', label: 'Gzip archive' }
  ];
  var BINARY = { mime: 'application/octet-stream', ext: 'bin', label: 'Binary data' };
  var SVG = { mime: 'image/svg+xml', ext: 'svg', label: 'SVG image', preview: 'image' };

  function startsWith(bytes, magic, offset) {
    for (var i = 0; i < magic.length; i++) if (bytes[(offset || 0) + i] !== magic[i]) return false;
    return true;
  }

  function sniff(bytes) {
    for (var i = 0; i < SIGNATURES.length; i++) {
      var s = SIGNATURES[i];
      if (startsWith(bytes, s.magic) && (!s.at8 || startsWith(bytes, s.at8, 8))) return s;
    }
    return null;
  }

  /*
   * Decoded Base64 as { text } when it is UTF-8 text, or { file, bytes } for a known file type or
   * other binary data. SVG is text and an image, so it gets both.
   */
  function decodeBase64(input) {
    var bytes = base64Bytes(input);
    var file = sniff(bytes);
    if (file) return { file: file, bytes: bytes };
    var text;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (e) {
      return { file: BINARY, bytes: bytes };
    }
    if (/^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(text)) return { text: text, file: SVG, bytes: bytes };
    return { text: text };
  }

  function dataUrl(mime, bytes) {
    var binary = '';
    for (var i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return 'data:' + mime + ';base64,' + btoa(binary);
  }

  function formatSize(n) {
    if (n < 1024) return n + ' bytes';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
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
    description: 'Encode or decode Base64 and URL text.',
    keywords: ['base64', 'base 64', 'b64', 'url', 'url encode', 'percent', 'uri', 'query', 'escape', 'link', 'web address', 'encode', 'decode', 'kodieren', 'dekodieren'],
    logic: { base64Encode: base64Encode, base64Decode: base64Decode, decodeBase64: decodeBase64, sniff: sniff, dataUrl: dataUrl, urlEncode: urlEncode, urlDecode: urlDecode },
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

      var h = ui.h;
      var preview = h('div', { class: 'file-preview' });
      preview.hidden = true;
      var previewUrl = null;
      var previewRun = 0;

      function hidePreview() {
        previewRun++;
        preview.hidden = true;
        preview.textContent = '';
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        previewUrl = null;
        if (io) io.output.hidden = false;
      }

      /* Decoded files are shown, not printed: an image or the first PDF page, with a download. */
      function showFile(file, bytes, hasText) {
        hidePreview();
        var run = previewRun;
        var blob = new Blob([bytes], { type: file.mime });
        previewUrl = URL.createObjectURL(blob);
        var media = h('div', { class: 'file-preview__media' });
        var caption = h('span', { class: 'muted' }, file.label + ', ' + formatSize(bytes.length));
        if (file.preview === 'image') {
          var img = h('img', { src: previewUrl, alt: 'Decoded ' + file.label });
          img.addEventListener('load', function () { caption.textContent = file.label + ', ' + img.naturalWidth + ' × ' + img.naturalHeight + ' px, ' + formatSize(bytes.length); });
          media.appendChild(img);
        } else if (file.preview === 'pdf') {
          media.appendChild(h('span', { class: 'muted' }, 'Rendering ...'));
          ui.renderPdfPage(bytes, 1, 800).then(function (r) {
            if (run !== previewRun) return;
            media.textContent = '';
            media.appendChild(r.canvas);
            caption.textContent = file.label + ', ' + r.pages + (r.pages === 1 ? ' page, ' : ' pages, first shown, ') + formatSize(bytes.length);
          }).catch(function () { media.textContent = 'No preview for this PDF.'; });
        } else {
          media.appendChild(ui.icon('file', 'file-preview__icon'));
        }
        preview.appendChild(media);
        preview.appendChild(ui.toolbar([caption, ui.button({ label: 'Download .' + file.ext, icon: 'download', size: 'sm', onClick: function () {
          ui.download('decoded.' + file.ext, blob);
        } })]));
        preview.hidden = false;
        io.output.hidden = !hasText;
      }

      function run(text) {
        if (format === 'base64' && mode === 'decode') {
          var decoded = decodeBase64(text);
          if (decoded.file && text.trim()) showFile(decoded.file, decoded.bytes, decoded.text !== undefined);
          else hidePreview();
          // A file has no text to show; Copy then gives a data: URL, ready to paste into HTML or CSS.
          return decoded.text !== undefined ? decoded.text : dataUrl(decoded.file.mime, decoded.bytes);
        }
        hidePreview();
        if (format === 'base64') return base64Encode(text, urlSafe.value());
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
            hidePreview();
            return { ok: false, error: ERRORS[format] };
          }
        }
      });
      io.output.parentNode.appendChild(preview);
      showOptions();
      io.input.focus();
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
