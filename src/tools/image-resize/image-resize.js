/*
 * Image resize and convert on a local canvas. Drop, pick or paste an image, set the size
 * (fields, percent buttons or by dragging the picture), pick PNG, JPEG or WebP, download. Nothing is uploaded.
 */
(function (global) {
  'use strict';

  var MAX_SIDE = 16384; // canvas limit in current browsers
  var FORMATS = {
    png: { mime: 'image/png', ext: 'png', label: 'PNG', lossy: false },
    jpeg: { mime: 'image/jpeg', ext: 'jpg', label: 'JPEG', lossy: true },
    webp: { mime: 'image/webp', ext: 'webp', label: 'WebP', lossy: true }
  };

  function clampSide(n) {
    return Math.min(MAX_SIDE, Math.max(1, Math.round(n)));
  }

  /* Parse a size field. Returns a positive whole number or null. */
  function parseSide(text) {
    var n = Number(String(text).trim());
    return isFinite(n) && n >= 1 ? clampSide(n) : null;
  }

  /* New size after one side changed. keep: keep the aspect ratio of the original. */
  function resizeTo(original, side, value, current, keep) {
    var next = { width: current.width, height: current.height };
    next[side] = clampSide(value);
    if (keep) {
      if (side === 'width') next.height = clampSide(value * original.height / original.width);
      else next.width = clampSide(value * original.width / original.height);
    }
    return next;
  }

  /*
   * New size from a drag handle. handle: 'e' (right edge), 's' (bottom edge) or 'se' (corner);
   * point: pointer in image pixels. With keep, the corner follows whichever side moved further.
   */
  function dragSize(original, handle, point, current, keep) {
    var width = handle === 's' ? current.width : point.x;
    var height = handle === 'e' ? current.height : point.y;
    if (!keep) return { width: clampSide(width), height: clampSide(height) };
    var byWidth = handle === 'e' || (handle === 'se' && width / original.width >= height / original.height);
    return byWidth ? resizeTo(original, 'width', width, current, true) : resizeTo(original, 'height', height, current, true);
  }

  function percentOf(original, percent) {
    return { width: clampSide(original.width * percent / 100), height: clampSide(original.height * percent / 100) };
  }

  /* Default output format: keep PNG and WebP, everything else becomes JPEG. */
  function defaultFormat(mime) {
    if (mime === 'image/png' || mime === 'image/gif' || mime === 'image/svg+xml') return 'png';
    if (mime === 'image/webp') return 'webp';
    return 'jpeg';
  }

  function outputName(name, format, size) {
    var base = String(name || 'image').replace(/\.[^.\/\\]+$/, '') || 'image';
    return base + '-' + size.width + 'x' + size.height + '.' + FORMATS[format].ext;
  }

  function formatBytes(n) {
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  }

  /*
   * Halve the size step by step before the last resize: one big jump with
   * imageSmoothing looks jagged in some browsers.
   */
  function drawScaled(source, size, opaque) {
    var current = source;
    var w = source.width;
    var h = source.height;
    while (w / 2 >= size.width && h / 2 >= size.height) {
      w = Math.round(w / 2);
      h = Math.round(h / 2);
      var step = document.createElement('canvas');
      step.width = w;
      step.height = h;
      var sctx = step.getContext('2d');
      sctx.imageSmoothingQuality = 'high';
      sctx.drawImage(current, 0, 0, w, h);
      current = step;
    }
    var canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    var ctx = canvas.getContext('2d');
    if (opaque) {
      ctx.fillStyle = '#ffffff'; // JPEG has no transparency; white beats black
      ctx.fillRect(0, 0, size.width, size.height);
    }
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(current, 0, 0, size.width, size.height);
    return canvas;
  }

  global.Toolbox.register({
    id: 'image-resize',
    name: 'Resize an image',
    title: 'Resize and convert an image',
    category: 'files',
    icon: 'image-down',
    description: 'Make an image smaller or bigger, or save it as another format.',
    keywords: ['image resize', 'image', 'resize', 'scale', 'convert', 'png', 'jpg', 'jpeg', 'webp', 'compress', 'picture', 'photo', 'screenshot', 'smaller', 'bigger', 'shrink', 'size', 'bild', 'foto', 'verkleinern', 'vergrößern', 'größe ändern', 'umwandeln'],
    logic: { parseSide: parseSide, resizeTo: resizeTo, dragSize: dragSize, percentOf: percentOf, defaultFormat: defaultFormat, outputName: outputName, formatBytes: formatBytes },
    render: function (container, ui) {
      var h = ui.h;
      var store = global.Toolbox.storage;
      var prefs = store.read('image-resize.options', { keep: true, quality: 85 });
      var state = { file: null, bitmap: null, original: null, size: null, format: 'png', blob: null };
      var previewUrl = null;
      var sourceUrl = null;
      var timer = null;

      var msg = h('p', { class: 'muted' }, 'No image yet.');
      var widthField = ui.textField({ label: 'Width (px)', onInput: function (v) { onSide('width', v); } });
      var heightField = ui.textField({ label: 'Height (px)', onInput: function (v) { onSide('height', v); } });
      widthField.input.setAttribute('inputmode', 'numeric');
      heightField.input.setAttribute('inputmode', 'numeric');
      var keep = ui.checkbox({ label: 'Keep aspect ratio', checked: prefs.keep, onChange: function (v) {
        prefs.keep = v;
        store.write('image-resize.options', prefs);
        if (v && state.original) onSide('width', widthField.value());
      } });
      var percents = ui.toolbar([25, 50, 75, 100, 200].map(function (p) {
        return ui.button({ label: p + '%', size: 'sm', variant: 'ghost', onClick: function () {
          if (!state.original) return;
          setSize(percentOf(state.original, p));
        } });
      }));
      var format = ui.segmented({
        label: 'Format',
        options: Object.keys(FORMATS).map(function (k) { return { value: k, label: FORMATS[k].label }; }),
        value: state.format,
        onChange: function (v) { state.format = v; updateQuality(); schedule(); }
      });
      var quality = ui.slider({ label: 'Quality', min: 10, max: 100, value: prefs.quality, onInput: function (v) {
        prefs.quality = v;
        store.write('image-resize.options', prefs);
        schedule();
      } });

      var frame = ui.resizeFrame({
        label: 'Resized image. Drag the handles to change the size.',
        onDrag: function (handle, point) {
          if (state.original) setSize(dragSize(state.original, handle, point, state.size, keep.value()));
        },
        onKey: function (dx, dy) {
          if (!state.original) return;
          var keepIt = keep.value();
          if (keepIt && dx) setSize(resizeTo(state.original, 'width', state.size.width + dx, state.size, true));
          else if (keepIt) setSize(resizeTo(state.original, 'height', state.size.height + dy, state.size, true));
          else setSize({ width: clampSide(state.size.width + dx), height: clampSide(state.size.height + dy) });
        }
      });
      var downloadBtn = ui.button({ label: 'Download', variant: 'accent', onClick: function () {
        if (state.blob) ui.download(outputName(state.file.name, state.format, state.size), state.blob);
      } });
      var actions = ui.toolbar([downloadBtn]);
      actions.hidden = true;

      function show(text, isError) {
        msg.textContent = text;
        msg.className = 'muted' + (isError ? ' is-error' : '');
      }

      function updateQuality() {
        quality.el.hidden = !FORMATS[state.format].lossy;
      }

      function setSize(size) {
        state.size = size;
        widthField.set(String(size.width));
        heightField.set(String(size.height));
        showFrame(sourceUrl);
        schedule();
      }

      /* While the size changes, show the original stretched; once rendered, show the real result. */
      function showFrame(src) {
        frame.set(state.original, state.size, src);
      }

      function onSide(side, text) {
        if (!state.original) return;
        var value = parseSide(text);
        if (value === null) {
          show('Enter a whole number of pixels, 1 to ' + MAX_SIDE + '.', true);
          return;
        }
        state.size = resizeTo(state.original, side, value, state.size, keep.value());
        var other = side === 'width' ? heightField : widthField;
        other.set(String(state.size[side === 'width' ? 'height' : 'width']));
        showFrame(sourceUrl);
        schedule();
      }

      function schedule() {
        clearTimeout(timer);
        timer = setTimeout(renderOutput, 150);
      }

      function renderOutput() {
        if (!state.bitmap) return;
        var size = state.size;
        var spec = FORMATS[state.format];
        var canvas;
        try {
          canvas = drawScaled(state.bitmap, size, state.format === 'jpeg');
        } catch (err) {
          show('This size is too large for the browser. Try a smaller one.', true);
          return;
        }
        canvas.toBlob(function (blob) {
          if (!blob) {
            show('The browser could not create this image. Try a smaller size.', true);
            return;
          }
          state.blob = blob;
          if (previewUrl) URL.revokeObjectURL(previewUrl);
          previewUrl = URL.createObjectURL(blob);
          if (size === state.size) showFrame(previewUrl);
          actions.hidden = false;
          var note = blob.type !== spec.mime ? ' This browser cannot save ' + spec.label + ', so it saved PNG.' : '';
          if (note) state.format = 'png';
          show(state.original.width + ' × ' + state.original.height + ' (' + formatBytes(state.file.size) + ') → ' +
            state.size.width + ' × ' + state.size.height + ' (' + formatBytes(blob.size) + ')' + note, !!note);
        }, spec.mime, spec.lossy ? prefs.quality / 100 : undefined);
      }

      function open(file) {
        show('Opening ' + (file.name || 'pasted image') + ' ...');
        global.createImageBitmap(file).then(function (bitmap) {
          if (state.bitmap && state.bitmap.close) state.bitmap.close();
          state.file = file;
          state.bitmap = bitmap;
          if (sourceUrl) URL.revokeObjectURL(sourceUrl);
          sourceUrl = URL.createObjectURL(file);
          state.original = { width: bitmap.width, height: bitmap.height };
          state.format = defaultFormat(file.type);
          format.set(state.format, false);
          updateQuality();
          settings.hidden = false;
          setSize({ width: bitmap.width, height: bitmap.height });
          sourcePanel.setMeta((file.name || 'Pasted image') + ', ' + bitmap.width + ' × ' + bitmap.height);
        }).catch(function () {
          show('This file could not be opened as an image.', true);
        });
      }

      var zone = ui.dropZone({
        label: 'Drop an image here',
        hint: 'or paste one with Ctrl+V / Cmd+V, or click to pick a file',
        accept: 'image/*',
        onFile: open,
        onError: function (m) { show(m, true); }
      });

      var settings = ui.stack([
        ui.fieldGrid([widthField.el, heightField.el]),
        keep.el,
        percents,
        h('div', { class: 'field' }, [h('span', { class: 'field__label' }, 'Format'), format.el]),
        quality.el
      ]);
      settings.hidden = true;
      updateQuality();

      var sourcePanel = ui.panel({ title: 'Image', padded: true, body: [zone.el, settings] });
      var outPanel = ui.panel({ title: 'Result', padded: true, body: [frame.el, actions, msg] });
      container.appendChild(h('div', { class: 'grid-2' }, [sourcePanel.el, outPanel.el]));

      return function () {
        zone.destroy();
        clearTimeout(timer);
        frame.destroy();
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        if (sourceUrl) URL.revokeObjectURL(sourceUrl);
        if (state.bitmap && state.bitmap.close) state.bitmap.close();
      };
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
