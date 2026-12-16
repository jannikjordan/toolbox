/*
 * QR code: create one from text (qrcode-generator) and read one from a dropped or pasted image (jsQR).
 * Both run on a local canvas; images never leave the browser.
 */
(function (global) {
  'use strict';

  var LEVELS = ['L', 'M', 'Q', 'H'];
  var MARGIN = 4; // quiet zone in modules, as the QR spec asks for

  function lib(name) {
    var found = global[name];
    if (!found) throw new Error(name + ' (src/vendor) is not loaded');
    return found;
  }

  /* Text to a square boolean matrix (true = dark). Encodes as UTF-8 bytes so umlauts and emoji survive. */
  function matrix(text, level) {
    var qrcode = lib('qrcode');
    qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
    var qr = qrcode(0, LEVELS.indexOf(level) >= 0 ? level : 'M');
    qr.addData(text, 'Byte');
    try {
      qr.make();
    } catch (e) {
      throw new Error('Text is too long for a QR code. Use less text or a lower error correction level.');
    }
    var n = qr.getModuleCount();
    var rows = [];
    for (var r = 0; r < n; r++) {
      var row = [];
      for (var c = 0; c < n; c++) row.push(qr.isDark(r, c));
      rows.push(row);
    }
    return rows;
  }

  /* QR version from the module count: 21 modules is version 1, each version adds 4. */
  function version(rows) {
    return (rows.length - 17) / 4;
  }

  function toSvg(rows) {
    var size = rows.length + MARGIN * 2;
    var path = [];
    rows.forEach(function (row, r) {
      row.forEach(function (dark, c) {
        if (dark) path.push('M' + (c + MARGIN) + ' ' + (r + MARGIN) + 'h1v1h-1z');
      });
    });
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + ' ' + size + '" shape-rendering="crispEdges">' +
      '<rect width="' + size + '" height="' + size + '" fill="#ffffff"/>' +
      '<path d="' + path.join('') + '" fill="#000000"/></svg>\n';
  }

  /* RGBA pixels (black on white) with scale pixels per module, ready for putImageData or a decoder. */
  function toPixels(rows, scale) {
    var modules = rows.length + MARGIN * 2;
    var width = modules * scale;
    var data = new Uint8ClampedArray(width * width * 4).fill(255);
    rows.forEach(function (row, r) {
      row.forEach(function (dark, c) {
        if (!dark) return;
        for (var y = (r + MARGIN) * scale; y < (r + MARGIN + 1) * scale; y++) {
          for (var x = (c + MARGIN) * scale; x < (c + MARGIN + 1) * scale; x++) {
            var i = (y * width + x) * 4;
            data[i] = data[i + 1] = data[i + 2] = 0;
          }
        }
      });
    });
    return { data: data, width: width, height: width };
  }

  /* pixels: { data (RGBA), width, height }. Returns the text, or null when no QR code is found. */
  function decode(pixels) {
    var found = lib('jsQR')(pixels.data, pixels.width, pixels.height, { inversionAttempts: 'attemptBoth' });
    return found ? found.data : null;
  }

  function isLink(text) {
    return /^https?:\/\/[^\s]+$/i.test(text.trim());
  }

  /* Scale an image so the decoder sees enough pixels per module but not a huge photo. */
  function decodeSize(width, height) {
    var longest = Math.max(width, height);
    var factor = 1;
    if (longest > 1600) factor = 1600 / longest;
    else if (longest < 400) factor = Math.ceil(400 / longest);
    return { width: Math.max(1, Math.round(width * factor)), height: Math.max(1, Math.round(height * factor)), smooth: factor < 1 };
  }

  function canvasBlob(canvas) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) { if (blob) resolve(blob); else reject(new Error('Could not create the PNG.')); }, 'image/png');
    });
  }

  global.Toolbox.register({
    id: 'qr-code',
    name: 'QR code',
    title: 'QR code: create and read',
    category: 'generators',
    icon: 'qr-code',
    description: 'Create a QR code from text, or read one by dropping or pasting a screenshot.',
    keywords: ['qr', 'qrcode', 'barcode', 'scan', 'read', 'decode', 'generate', 'link', 'wifi', 'image', 'paste'],
    logic: { matrix: matrix, version: version, toSvg: toSvg, toPixels: toPixels, decode: decode, isLink: isLink, decodeSize: decodeSize },
    render: function (container, ui) {
      var h = ui.h;
      var store = global.Toolbox.storage;
      var opts = store.read('qr-code.options', { level: 'M', scale: 8 });
      var current = null;

      /* Create */
      var text = ui.textarea({ small: true, placeholder: 'Text or link to put into the QR code', ariaLabel: 'QR code text', onInput: draw });
      var canvas = h('canvas', { width: '1', height: '1', 'aria-label': 'QR code preview', role: 'img' });
      var preview = h('div', { class: 'image-preview image-preview--pixel', hidden: true }, canvas);
      var createMsg = h('p', { class: 'muted' }, 'Type something to create a QR code.');
      var downloads = ui.toolbar([
        ui.button({ label: 'Download PNG', variant: 'accent', size: 'sm', onClick: function () {
          canvasBlob(canvas).then(function (blob) { ui.download('qr-code.png', blob); }, showCreateError);
        } }),
        ui.button({ label: 'Download SVG', size: 'sm', onClick: function () {
          ui.download('qr-code.svg', toSvg(current), 'image/svg+xml');
        } }),
        ui.button({ label: 'Copy image', size: 'sm', onClick: copyImage })
      ]);
      downloads.hidden = true;

      function showCreateError(err) {
        createMsg.textContent = err.message;
        createMsg.className = 'muted is-error';
      }

      function copyImage() {
        if (!navigator.clipboard || !global.ClipboardItem) {
          showCreateError(new Error('This browser cannot copy images. Use Download PNG.'));
          return;
        }
        navigator.clipboard.write([new global.ClipboardItem({ 'image/png': canvasBlob(canvas) })]).then(function () {
          createMsg.textContent = 'Image copied.';
          createMsg.className = 'muted';
        }, function () { showCreateError(new Error('Copy was blocked. Use Download PNG.')); });
      }

      function draw() {
        var value = text.value;
        current = null;
        preview.hidden = true;
        downloads.hidden = true;
        createPanel.setMeta('');
        if (!value) {
          createMsg.textContent = 'Type something to create a QR code.';
          createMsg.className = 'muted';
          return;
        }
        try {
          current = matrix(value, opts.level);
        } catch (err) {
          showCreateError(err);
          return;
        }
        var pixels = toPixels(current, opts.scale);
        canvas.width = pixels.width;
        canvas.height = pixels.height;
        canvas.getContext('2d').putImageData(new ImageData(pixels.data, pixels.width, pixels.height), 0, 0);
        preview.hidden = false;
        downloads.hidden = false;
        createMsg.textContent = pixels.width + ' × ' + pixels.height + ' px';
        createMsg.className = 'muted';
        createPanel.setMeta('Version ' + version(current) + ', ' + current.length + ' × ' + current.length + ' modules');
      }

      function onOption(key) {
        return function (value) { opts[key] = value; store.write('qr-code.options', opts); draw(); };
      }

      var level = ui.segmented({
        label: 'Error correction',
        options: [{ value: 'L', label: 'L 7%' }, { value: 'M', label: 'M 15%' }, { value: 'Q', label: 'Q 25%' }, { value: 'H', label: 'H 30%' }],
        value: opts.level,
        onChange: onOption('level')
      });
      var scale = ui.slider({ label: 'Pixels per module', min: 2, max: 20, value: opts.scale, onInput: onOption('scale') });

      var createPanel = ui.panel({
        title: 'Create', padded: true,
        body: [text, ui.grid([h('div', { class: 'field' }, [h('span', { class: 'field__label' }, 'Error correction'), level.el]), scale.el]), preview, downloads, createMsg]
      });

      /* Read */
      var readCanvas = h('canvas', { width: '1', height: '1', 'aria-label': 'Image that was read', role: 'img' });
      var readPreview = h('div', { class: 'image-preview image-preview--thumb', hidden: true }, readCanvas);
      var result = ui.textarea({ small: true, readonly: true, ariaLabel: 'Text in the QR code' });
      var link = h('a', { class: 'btn btn--secondary btn--sm', target: '_blank', rel: 'noopener noreferrer' }, 'Open link');
      var resultBar = ui.toolbar([ui.copyButton(function () { return result.value; }), link]);
      var readMsg = h('p', { class: 'muted' }, 'Nothing read yet.');
      result.hidden = true;
      resultBar.hidden = true;

      function showRead(message, isError) {
        readMsg.textContent = message;
        readMsg.className = 'muted' + (isError ? ' is-error' : '');
      }

      function readFile(file) {
        result.hidden = true;
        resultBar.hidden = true;
        showRead('Reading ' + (file.name || 'pasted image') + ' ...');
        if (!global.createImageBitmap) {
          showRead('This browser cannot read images here.', true);
          return;
        }
        global.createImageBitmap(file).then(function (bitmap) {
          var size = decodeSize(bitmap.width, bitmap.height);
          readCanvas.width = size.width;
          readCanvas.height = size.height;
          var ctx = readCanvas.getContext('2d');
          ctx.imageSmoothingEnabled = size.smooth;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, size.width, size.height);
          ctx.drawImage(bitmap, 0, 0, size.width, size.height);
          readPreview.hidden = false;
          var value = decode(ctx.getImageData(0, 0, size.width, size.height));
          if (value === null) {
            showRead('No QR code found. Try a sharper or larger screenshot with the whole code in view.', true);
            return;
          }
          result.value = value;
          result.hidden = false;
          resultBar.hidden = false;
          link.hidden = !isLink(value);
          if (isLink(value)) link.setAttribute('href', value.trim());
          showRead('Found ' + value.length + ' characters.');
        }).catch(function () {
          showRead('This file could not be opened as an image.', true);
        });
      }

      var zone = ui.dropZone({
        label: 'Drop a QR code image here',
        hint: 'or paste a screenshot with Ctrl+V / Cmd+V, or click to pick a file',
        accept: 'image/*',
        onFile: readFile,
        onError: function (message) { showRead(message, true); }
      });

      var readPanel = ui.panel({ title: 'Read', padded: true, body: [zone.el, readPreview, result, resultBar, readMsg] });

      container.appendChild(h('div', { class: 'grid-2 grid-2--top' }, [createPanel.el, readPanel.el]));
      container.appendChild(h('p', { class: 'muted' }, 'QR Code is a registered trademark of DENSO WAVE INCORPORATED.'));
      return zone.destroy;
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
