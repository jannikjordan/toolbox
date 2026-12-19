/*
 * Central UI components. Tools build their UI only from these helpers and the
 * classes in components.css. No inline styles, no innerHTML with user data.
 */
(function (global) {
  'use strict';

  var uid = 0;
  function nextId(prefix) {
    uid += 1;
    return (prefix || 'ui') + '-' + uid;
  }

  /* h('div', { class: 'x', onClick: fn }, [children]) */
  function h(tag, attrs, children) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      var value = attrs[key];
      if (value === null || value === undefined || value === false) return;
      if (key.indexOf('on') === 0 && typeof value === 'function') {
        el.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (key === 'value' || key === 'checked') {
        el[key] = value;
      } else {
        el.setAttribute(key, value === true ? '' : value);
      }
    });
    append(el, children);
    return el;
  }

  function append(el, children) {
    if (children === null || children === undefined || children === false) return;
    if (Array.isArray(children)) {
      children.forEach(function (child) { append(el, child); });
    } else if (children instanceof Node) {
      el.appendChild(children);
    } else {
      el.appendChild(document.createTextNode(String(children)));
    }
  }

  var SVG_NS = 'http://www.w3.org/2000/svg';

  /*
   * Lucide icon as an inline <svg> (src/vendor/lucide/icons.js). Built with createElementNS, not
   * innerHTML, and decorative (aria-hidden): the text next to it carries the meaning.
   * An unknown name falls back to "wrench" so a typo never breaks a page.
   */
  function icon(name, extraClass) {
    var set = global.LucideIcons || {};
    var nodes = set[name] || set.wrench || [];
    var svg = document.createElementNS(SVG_NS, 'svg');
    var attrs = {
      class: 'icon' + (extraClass ? ' ' + extraClass : ''), viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
      'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false'
    };
    Object.keys(attrs).forEach(function (key) { svg.setAttribute(key, attrs[key]); });
    nodes.forEach(function (node) {
      var child = document.createElementNS(SVG_NS, node[0]);
      Object.keys(node[1]).forEach(function (key) { child.setAttribute(key, node[1][key]); });
      svg.appendChild(child);
    });
    return svg;
  }

  /* opts.icon puts a Lucide icon in front of the label. */
  function button(opts) {
    return h('button', {
      type: 'button',
      class: 'btn btn--' + (opts.variant || 'secondary') + (opts.size ? ' btn--' + opts.size : ''),
      onClick: opts.onClick,
      'aria-label': opts.ariaLabel || null
    }, [opts.icon ? icon(opts.icon) : null, opts.label]);
  }

  /*
   * Square button with only an icon (or a short glyph like "B" via text + textClass); label is read out
   * and shown as a tooltip. toggle: true adds aria-pressed so the button can show an on state.
   */
  function iconButton(opts) {
    return h('button', {
      type: 'button', class: 'icon-btn' + (opts.size ? ' icon-btn--' + opts.size : ''),
      'aria-label': opts.label, title: opts.title || opts.label, 'aria-pressed': opts.toggle ? 'false' : null, onClick: opts.onClick
    }, opts.text ? h('span', { class: 'icon-btn__text' + (opts.textClass ? ' ' + opts.textClass : '') }, opts.text) : icon(opts.icon));
  }

  /* Copies the result of getText() and flashes "Copied". */
  function copyButton(getText, opts) {
    var label = (opts && opts.label) || 'Copy';
    var btn = button({ label: label, variant: (opts && opts.variant) || 'primary', size: 'sm' });
    var timer = null;
    btn.addEventListener('click', function () {
      copyText(getText()).then(function (ok) {
        btn.textContent = ok ? 'Copied' : 'Copy failed';
        clearTimeout(timer);
        timer = setTimeout(function () { btn.textContent = label; }, 1200);
      });
    });
    return btn;
  }

  /* Clipboard API needs a secure context; file:// may not count, so fall back to execCommand. */
  function copyText(text) {
    if (global.navigator.clipboard && global.isSecureContext) {
      return global.navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; });
    }
    var area = h('textarea', { class: 'visually-hidden', readonly: true, value: text });
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    area.remove();
    return Promise.resolve(ok);
  }

  /* Segmented control. Returns { el, value(), set(v) }. */
  function segmented(opts) {
    var current = opts.value;
    var buttons = {};
    var el = h('div', { class: 'segmented', role: 'group', 'aria-label': opts.label });
    opts.options.forEach(function (option) {
      var btn = h('button', {
        type: 'button',
        class: 'segmented__item',
        onClick: function () { set(option.value, true); }
      }, option.label);
      buttons[option.value] = btn;
      el.appendChild(btn);
    });
    function set(value, notify) {
      current = value;
      Object.keys(buttons).forEach(function (key) {
        buttons[key].setAttribute('aria-pressed', String(key === value));
      });
      if (notify && opts.onChange) opts.onChange(value);
    }
    set(current, false);
    return { el: el, value: function () { return current; }, set: set };
  }

  function checkbox(opts) {
    var input = h('input', { type: 'checkbox', class: 'checkbox__input', checked: !!opts.checked, onChange: function () {
      if (opts.onChange) opts.onChange(input.checked);
    } });
    var el = h('label', { class: 'checkbox' }, [input, h('span', { class: 'checkbox__label' }, opts.label), opts.hint ? h('code', { class: 'checkbox__hint' }, opts.hint) : null]);
    return { el: el, input: input, value: function () { return input.checked; } };
  }

  function slider(opts) {
    var id = nextId('slider');
    var readout = h('span', { class: 'field__value' }, String(opts.value));
    var input = h('input', {
      id: id, type: 'range', class: 'slider', min: opts.min, max: opts.max, step: opts.step || 1, value: String(opts.value),
      onInput: function () {
        readout.textContent = input.value;
        if (opts.onInput) opts.onInput(Number(input.value));
      }
    });
    var el = h('div', { class: 'field' }, [
      h('div', { class: 'field__row' }, [h('label', { class: 'field__label', for: id }, opts.label), readout]),
      input
    ]);
    return { el: el, input: input, value: function () { return Number(input.value); } };
  }

  /* Single line text input with a label. Keeps leading and trailing spaces on purpose. */
  function textField(opts) {
    var id = nextId('field');
    var input = h('input', {
      id: id, type: opts.type || 'text', class: 'input', spellcheck: 'false', autocomplete: 'off',
      value: opts.value || '', placeholder: opts.placeholder || null,
      onInput: function () { if (opts.onInput) opts.onInput(input.value); }
    });
    var el = h('div', { class: 'field' }, [h('label', { class: 'field__label', for: id }, opts.label), input]);
    return { el: el, input: input, value: function () { return input.value; }, set: function (value) { input.value = value; } };
  }

  /* Native select with a label. options: [{ value, label }]. */
  function select(opts) {
    var id = nextId('select');
    var input = h('select', { id: id, class: 'input select', onChange: function () { if (opts.onChange) opts.onChange(input.value); } },
      opts.options.map(function (o) { return h('option', { value: o.value }, o.label); }));
    input.value = opts.value;
    var el = h('div', { class: 'field' }, [h('label', { class: 'field__label', for: id }, opts.label), input]);
    return { el: el, input: input, value: function () { return input.value; }, set: function (v) { input.value = v; } };
  }

  function fieldGrid(children) {
    return h('div', { class: 'field-grid' }, children);
  }

  /* Button that opens a file picker and hands the file's text to onText(text, file). FileReader works on file://. */
  function fileButton(opts) {
    var input = h('input', { type: 'file', class: 'visually-hidden', accept: opts.accept || null, tabindex: '-1', 'aria-hidden': 'true' });
    input.addEventListener('change', function () {
      var file = input.files && input.files[0];
      if (!file) return;
      readText(file, opts.onText);
      input.value = '';
    });
    var btn = button({ label: opts.label || 'Open file', variant: opts.variant || 'secondary', size: opts.size, onClick: function () { input.click(); } });
    return h('span', { class: 'file-button' }, [btn, input]);
  }

  /*
   * Load a big vendor script only when a tool needs it (a script tag works on file://, fetch does not).
   * src is relative to index.html. Each file loads once; later calls get the same promise.
   */
  var scripts = {};
  function loadScript(src) {
    if (!scripts[src]) {
      scripts[src] = new Promise(function (resolve, reject) {
        var el = h('script', { src: src });
        el.onload = resolve;
        el.onerror = function () {
          delete scripts[src];
          reject(new Error(src + ' could not be loaded'));
        };
        document.head.appendChild(el);
      });
    }
    return scripts[src];
  }

  /*
   * pdf.js (src/vendor/pdfjs), loaded on first use. The worker file goes first: with window.pdfjsWorker
   * set, pdf.js runs in the page instead of a web worker, which file:// would block.
   */
  function pdfjs() {
    return loadScript('src/vendor/pdfjs/pdf.worker.min.js').then(function () { return loadScript('src/vendor/pdfjs/pdf.min.js'); }).then(function () {
      if (!global.pdfjsLib) throw new Error('pdf.js did not load');
      return global.pdfjsLib;
    });
  }

  /*
   * Render page pageNumber (1-based) of a PDF (bytes) into a new canvas whose long side is box pixels.
   * Resolves with the canvas; the document is closed afterwards.
   */
  /*
   * Open a PDF (ArrayBuffer or Uint8Array) with pdf.js. pdf.js takes over the buffer it gets, so it
   * gets a copy. Resolves with the document; close it with doc.loadingTask.destroy().
   */
  function openPdf(bytes) {
    return pdfjs().then(function (lib) {
      return lib.getDocument({ data: new Uint8Array(bytes).slice(), isEvalSupported: false, verbosity: 0 }).promise;
    });
  }

  function renderPdfPage(bytes, pageNumber, box) {
    return openPdf(bytes).then(function (doc) {
      return doc.getPage(pageNumber).then(function (page) {
        var base = page.getViewport({ scale: 1 });
        var viewport = page.getViewport({ scale: box / Math.max(base.width, base.height) });
        var canvas = h('canvas', { width: Math.ceil(viewport.width), height: Math.ceil(viewport.height) });
        return page.render({ canvas: canvas, canvasContext: canvas.getContext('2d'), viewport: viewport }).promise.then(function () {
          var pages = doc.numPages;
          doc.loadingTask.destroy();
          return { canvas: canvas, pages: pages };
        });
      });
    });
  }

  /* Save text or a Blob as a file without a server: a Blob URL on a temporary link. */
  function download(filename, data, mime) {
    var blob = data instanceof Blob ? data : new Blob([data], { type: mime || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var link = h('a', { href: url, download: filename, class: 'visually-hidden' });
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  /*
   * Prints only a copy of node (for "Save as PDF" in the browser's print dialog). The copy sits in a
   * .print-root that print CSS shows alone; the page title becomes the suggested file name.
   */
  function printNode(node, title) {
    var root = h('div', { class: 'print-root' }, node.cloneNode(true));
    var oldTitle = document.title;
    document.body.appendChild(root);
    document.documentElement.classList.add('is-printing');
    if (title) document.title = title;
    var done = false;
    function cleanup() {
      if (done) return;
      done = true;
      root.remove();
      document.documentElement.classList.remove('is-printing');
      document.title = oldTitle;
      global.removeEventListener('afterprint', cleanup);
    }
    global.addEventListener('afterprint', cleanup);
    global.print();
    setTimeout(cleanup, 1000); // print() returns after the dialog in Chrome; afterprint covers Safari
  }

  /*
   * Area that takes a file by drop, click (file picker) or paste (Ctrl+V / Cmd+V anywhere on the page).
   * opts: label, hint, accept (for example 'image/*'), multiple, onFile(file), onError(message).
   * Returns { el, destroy }; call destroy() when the tool unmounts to drop the page-wide paste listener.
   */
  function dropZone(opts) {
    var accept = opts.accept || '';
    var input = h('input', { type: 'file', class: 'visually-hidden', accept: accept || null, multiple: !!opts.multiple, tabindex: '-1', 'aria-hidden': 'true' });
    var zone = h('div', {
      class: 'drop-zone', tabindex: '0', role: 'button',
      'aria-label': (opts.label || 'Drop a file') + '. Press Enter to pick a file, or paste with Ctrl+V.'
    }, [
      h('span', { class: 'drop-zone__label' }, opts.label || 'Drop a file here'),
      h('span', { class: 'drop-zone__hint' }, opts.hint || 'or paste with Ctrl+V / Cmd+V, or click to pick one'),
      input
    ]);

    function matches(file) {
      if (!accept) return true;
      return accept.split(',').some(function (rule) {
        rule = rule.trim();
        if (rule.slice(-2) === '/*') return file.type.indexOf(rule.slice(0, -1)) === 0;
        if (rule.charAt(0) === '.') return file.name.toLowerCase().slice(-rule.length) === rule.toLowerCase();
        return file.type === rule;
      });
    }

    /* multiple: every matching file goes to onFile in order; otherwise only the first. */
    function take(files) {
      var found = Array.prototype.filter.call(files || [], matches);
      if (!found.length) {
        if (opts.onError) opts.onError('That is not a supported file.');
        return;
      }
      (opts.multiple ? found : found.slice(0, 1)).forEach(function (file) { opts.onFile(file); });
    }

    function onPaste(e) {
      var files = e.clipboardData && e.clipboardData.files;
      var file = files && Array.prototype.filter.call(files, matches)[0];
      if (file) {
        e.preventDefault();
        opts.onFile(file);
      } else if (document.activeElement === zone && opts.onError) {
        opts.onError('The clipboard holds no supported file.');
      }
    }

    input.addEventListener('change', function () { take(input.files); input.value = ''; });
    zone.addEventListener('click', function () { input.click(); });
    zone.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); }
    });
    zone.addEventListener('dragover', function (e) { e.preventDefault(); zone.classList.add('is-dragover'); });
    zone.addEventListener('dragleave', function () { zone.classList.remove('is-dragover'); });
    zone.addEventListener('drop', function (e) {
      e.preventDefault();
      zone.classList.remove('is-dragover');
      take(e.dataTransfer && e.dataTransfer.files);
    });
    document.addEventListener('paste', onPaste);
    return { el: zone, destroy: function () { document.removeEventListener('paste', onPaste); } };
  }

  /*
   * Editable table. rows is an array of arrays of strings and is changed in place.
   * opts: header (first row is a header), maxRows (render limit), flush (no own border, for use inside a panel),
   * onChange(), onSort(col), onDeleteRow(r), onDeleteCol(c), onAddRow() (optional: Enter on the last row adds one).
   */
  function editGrid(opts) {
    var wrap = h('div', { class: 'grid-table-wrap' + (opts.flush ? ' grid-table-wrap--flush' : '') });

    function cellInput(r, c, value, label) {
      return h('input', {
        type: 'text', class: 'grid-table__input', value: value, spellcheck: 'false', 'aria-label': label,
        'data-row': String(r), 'data-col': String(c),
        onInput: function (e) {
          opts.rows[r][c] = e.target.value;
          if (opts.onChange) opts.onChange();
        },
        onKeydown: function (e) {
          if (e.key !== 'Enter' || e.isComposing) return;
          e.preventDefault();
          moveDown(r, c);
        }
      });
    }

    /* Enter goes to the same column one row down, like a spreadsheet; on the last row it adds one (if onAddRow is set). */
    function moveDown(r, c) {
      if (r + 1 >= opts.rows.length) {
        if (!opts.onAddRow) return;
        opts.onAddRow();
      }
      focusCell(r + 1, c);
    }

    function focusCell(r, c) {
      var input = wrap.querySelector('[data-row="' + r + '"][data-col="' + c + '"]');
      if (input) input.focus();
    }

    function iconButton(label, name, onClick) {
      return h('button', { type: 'button', class: 'grid-table__btn', 'aria-label': label, title: label, onClick: onClick }, icon(name));
    }

    function render() {
      var rows = opts.rows;
      var cols = rows.reduce(function (n, row) { return Math.max(n, row.length); }, 0);
      var limit = Math.min(rows.length, opts.maxRows || rows.length);
      var start = opts.header ? 1 : 0;
      var controls = h('tr', { class: 'grid-table__controls' }, [h('th', { class: 'grid-table__corner' })].concat(
        range(cols).map(function (c) {
          var tag = opts.columnTag ? opts.columnTag(c) : '';
          return h('th', {}, [
            iconButton('Sort by column ' + (c + 1), 'arrow-up-down', function () { opts.onSort(c); }),
            iconButton('Delete column ' + (c + 1), 'x', function () { opts.onDeleteCol(c); }),
            tag ? h('span', { class: 'grid-table__tag grid-table__tag--' + tag.replace(/\W/g, ''), title: 'Column type: ' + tag }, tag) : null
          ]);
        })
      ));
      var body = [];
      for (var r = 0; r < limit; r++) {
        var isHeader = opts.header && r === 0;
        var flag = opts.rowFlag ? opts.rowFlag(r) : '';
        body.push(h('tr', { class: (isHeader ? 'grid-table__head' : '') + (flag ? ' is-flagged' : '') || null }, [
          h('th', { class: 'grid-table__rownum', title: flag || null }, [
            isHeader ? h('span', { class: 'muted' }, 'Head') : h('span', {}, String(r - start + 1)),
            iconButton('Delete row ' + (r + 1), 'x', (function (row) { return function () { opts.onDeleteRow(row); }; })(r))
          ])
        ].concat(range(cols).map(function (c) {
          return h('td', {}, cellInput(r, c, rows[r][c] === undefined ? '' : rows[r][c], 'Row ' + (r + 1) + ', column ' + (c + 1)));
        }))));
      }
      wrap.textContent = '';
      wrap.appendChild(h('table', { class: 'grid-table' }, [h('thead', {}, controls), h('tbody', {}, body)]));
    }

    function range(n) {
      var out = [];
      for (var i = 0; i < n; i++) out.push(i);
      return out;
    }

    render();
    return { el: wrap, render: render, focusCell: focusCell };
  }

  /*
   * Masonry: whole boxes in equal-width columns, never split. Boxes are spread so the tallest column is
   * as short as it can easily be (biggest box first, each into the shortest column), then every column
   * keeps the boxes in their original order and the columns are ordered by their first box, so reading
   * order stays close to the given order.
   * items: [{ el, weight }], weight = rough height (for example the number of rows inside).
   * opts: minWidth (px, default 240), gap (px, default 16). Returns { el, layout() }; call layout() after
   * the element is in the page and whenever its width changes.
   */
  function masonry(items, opts) {
    opts = opts || {};
    var minWidth = opts.minWidth || 240;
    var gap = opts.gap || 16;
    var el = h('div', { class: 'masonry' });
    var lastCount = 0;

    function columnsFor(width) {
      return Math.max(1, Math.min(items.length, Math.floor((width + gap) / (minWidth + gap))));
    }

    function layout() {
      var count = columnsFor(el.clientWidth);
      if (count === lastCount) return;
      lastCount = count;
      var heights = [];
      var groups = [];
      for (var i = 0; i < count; i++) { heights.push(0); groups.push([]); }
      items.map(function (item, index) { return { item: item, index: index }; })
        .sort(function (a, b) { return b.item.weight - a.item.weight || a.index - b.index; })
        .forEach(function (entry) {
          var best = heights.indexOf(Math.min.apply(null, heights));
          groups[best].push(entry);
          heights[best] += entry.item.weight;
        });
      var cols = groups
        .map(function (group) { return group.sort(function (a, b) { return a.index - b.index; }); })
        .sort(function (a, b) { return (a.length ? a[0].index : Infinity) - (b.length ? b[0].index : Infinity); })
        .map(function (group) { return h('div', { class: 'masonry__col' }, group.map(function (entry) { return entry.item.el; })); });
      el.textContent = '';
      cols.forEach(function (col) { el.appendChild(col); });
    }

    return { el: el, layout: layout, columns: function () { return lastCount; } };
  }

  /*
   * Resizable picture: shows an image at a size on a fixed scale, with the original size as a dashed
   * outline, and handles on the right edge, bottom edge and corner to drag a new size.
   * Built as one SVG with a viewBox, so sizes are attributes, never inline styles.
   * opts: label (for screen readers), onDrag(handle, point) where handle is 'e', 's' or 'se' and point is
   * the pointer in image pixels; onKey(dx, dy) for arrow keys on the corner handle.
   * Returns { el, set(original, size, src), destroy }.
   */
  function resizeFrame(opts) {
    var svg = svgNode('svg', { class: 'resize-frame', preserveAspectRatio: 'xMinYMin meet', role: 'group', 'aria-label': opts.label || 'Resize' });
    var ghost = svgNode('rect', { class: 'resize-frame__original' });
    var image = svgNode('image', { class: 'resize-frame__image', preserveAspectRatio: 'none' });
    var outline = svgNode('rect', { class: 'resize-frame__outline' });
    var handles = {
      e: svgNode('rect', { class: 'resize-frame__handle resize-frame__handle--e' }),
      s: svgNode('rect', { class: 'resize-frame__handle resize-frame__handle--s' }),
      se: svgNode('rect', {
        class: 'resize-frame__handle resize-frame__handle--se', tabindex: '0', role: 'button',
        'aria-label': 'Drag or use the arrow keys to resize. Shift moves 10 pixels.'
      })
    };
    [image, ghost, outline, handles.e, handles.s, handles.se].forEach(function (node) { svg.appendChild(node); });
    svg.hidden = true;

    var view = { width: 1, height: 1 };
    var shown = null;
    var dragging = null;
    var observer = null;

    function svgNode(tag, attrs) {
      var node = document.createElementNS(SVG_NS, tag);
      Object.keys(attrs).forEach(function (key) { node.setAttribute(key, attrs[key]); });
      return node;
    }

    function box(node, x, y, w, hgt) {
      node.setAttribute('x', x);
      node.setAttribute('y', y);
      node.setAttribute('width', Math.max(0, w));
      node.setAttribute('height', Math.max(0, hgt));
    }

    /* Image pixels per screen pixel, so handles keep the same size on screen at any zoom. */
    function unit() {
      var ctm = svg.getScreenCTM && svg.getScreenCTM();
      return ctm && ctm.a ? 1 / ctm.a : 1;
    }

    function draw() {
      if (!shown) return;
      var w = shown.size.width;
      var hgt = shown.size.height;
      var u = unit();
      var grip = 14 * u;
      var thin = 6 * u;
      box(ghost, 0, 0, shown.original.width, shown.original.height);
      box(image, 0, 0, w, hgt);
      box(outline, 0, 0, w, hgt);
      box(handles.e, w - thin / 2, hgt / 2 - grip, thin, grip * 2);
      box(handles.s, w / 2 - grip, hgt - thin / 2, grip * 2, thin);
      box(handles.se, w - grip / 2, hgt - grip / 2, grip, grip);
    }

    /* Room around the bigger of original and new size, kept still while dragging so the scale does not jump. */
    function fitView() {
      if (dragging) return;
      var w = Math.max(shown.original.width, shown.size.width) * 1.25;
      var hgt = Math.max(shown.original.height, shown.size.height) * 1.25;
      if (w === view.width && hgt === view.height) return;
      view = { width: w, height: hgt };
      svg.setAttribute('viewBox', '0 0 ' + w + ' ' + hgt);
    }

    function pointFor(e) {
      var ctm = svg.getScreenCTM();
      if (!ctm) return null;
      var p = svg.createSVGPoint();
      p.x = e.clientX;
      p.y = e.clientY;
      p = p.matrixTransform(ctm.inverse());
      return { x: p.x, y: p.y };
    }

    Object.keys(handles).forEach(function (name) {
      var node = handles[name];
      node.addEventListener('pointerdown', function (e) {
        if (e.button !== 0) return;
        e.preventDefault();
        dragging = name;
        node.setPointerCapture(e.pointerId);
        if (node.hasAttribute('tabindex')) node.focus(); // preventDefault above skips the usual focus on click
        svg.classList.add('is-dragging');
      });
      node.addEventListener('pointermove', function (e) {
        if (dragging !== name) return;
        var point = pointFor(e);
        if (point) opts.onDrag(name, point);
      });
      function stop() {
        if (dragging !== name) return;
        dragging = null;
        svg.classList.remove('is-dragging');
        fitView();
        draw();
      }
      node.addEventListener('pointerup', stop);
      node.addEventListener('pointercancel', stop);
    });

    handles.se.addEventListener('keydown', function (e) {
      var step = e.shiftKey ? 10 : 1;
      var moves = { ArrowRight: [step, 0], ArrowLeft: [-step, 0], ArrowDown: [0, step], ArrowUp: [0, -step] };
      if (!moves[e.key] || !opts.onKey) return;
      e.preventDefault();
      opts.onKey(moves[e.key][0], moves[e.key][1]);
    });

    if (global.ResizeObserver) {
      observer = new global.ResizeObserver(draw);
      observer.observe(svg);
    }

    return {
      el: svg,
      set: function (original, size, src) {
        shown = { original: original, size: size };
        if (src && image.getAttribute('href') !== src) image.setAttribute('href', src);
        svg.hidden = false;
        fitView();
        draw();
      },
      destroy: function () { if (observer) observer.disconnect(); }
    };
  }

  /* Placeholder for an area with nothing in it yet: a short hint and optional actions. Returns the element. */
  function emptyState(opts) {
    return h('div', { class: 'empty-state' }, [h('p', { class: 'empty-state__text' }, opts.text), opts.actions || null]);
  }

  /* Label and value pairs, each value with its own Copy button. rows: [{ label, value }]. */
  /* Label, value and Copy per row. row.match highlights the row. opts.pre keeps line breaks in values (multi-line text). */
  function keyValue(rows, opts) {
    return h('dl', { class: 'kv' + (opts && opts.pre ? ' kv--pre' : '') }, rows.map(function (row) {
      return h('div', { class: 'kv__row' + (row.match ? ' is-match' : '') }, [
        h('dt', { class: 'kv__label' }, row.label),
        h('dd', { class: 'kv__value' }, [h('code', {}, row.value), copyButton(function () { return row.value; }, { variant: 'ghost' })])
      ]);
    }));
  }

  /* Files a text box can load: text types, or a known text extension when the browser gives no type. */
  var TEXT_EXT = /\.(txt|text|md|markdown|csv|tsv|json|jsonc|ya?ml|xml|sql|eml|log|ini|conf|cfg|toml|env|html?|css|js|ts|sh|ps1|py)$/i;
  function isTextFile(file) {
    return /^text\/|json|xml|yaml|csv|sql|rfc822|javascript/.test(file.type || '') || TEXT_EXT.test(file.name || '');
  }

  function readText(file, onText) {
    var reader = new FileReader();
    reader.onload = function () { onText(String(reader.result), file); };
    reader.readAsText(file);
  }

  function hasFiles(event) {
    var types = event.dataTransfer && event.dataTransfer.types;
    return !!types && Array.prototype.indexOf.call(types, 'Files') !== -1;
  }

  /*
   * A text file dropped on el is read and handed to onText(text, file), instead of the browser
   * leaving the page to open it. Other files are ignored.
   */
  function acceptTextDrop(el, onText) {
    el.addEventListener('dragover', function (event) {
      if (!hasFiles(event)) return;
      event.preventDefault();
      el.classList.add('is-dragover');
    });
    el.addEventListener('dragleave', function () { el.classList.remove('is-dragover'); });
    el.addEventListener('drop', function (event) {
      if (!hasFiles(event)) return;
      event.preventDefault();
      el.classList.remove('is-dragover');
      var file = event.dataTransfer.files[0];
      if (file && isTextFile(file)) readText(file, onText);
    });
  }

  /*
   * Editable boxes take dropped text files. Default: the text replaces the value and fires input,
   * so the tool updates as if it was typed. opts.onFileText overrides that, dropFiles: false turns it off.
   */
  function textarea(opts) {
    var el = textareaEl(opts);
    if (!opts.readonly && opts.dropFiles !== false) {
      acceptTextDrop(el, opts.onFileText || function (text) {
        el.value = text;
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }
    return el;
  }

  /*
   * Toggle soft wrap for code boxes that start unwrapped (noWrap). One choice for all tools,
   * remembered, because people want long lines either always visible or never broken.
   */
  function wrapToggle(areas) {
    var store = global.Toolbox.storage;
    var on = store ? !!store.read('ui.wrap', false) : false;
    var btn = iconButton({ label: 'Wrap long lines', icon: 'text-wrap', size: 'sm', toggle: true, onClick: function () {
      on = !on;
      if (store) store.write('ui.wrap', on);
      apply();
    } });
    function apply() {
      btn.setAttribute('aria-pressed', String(on));
      areas.forEach(function (area) {
        if (area.tagName !== 'TEXTAREA') area.classList.toggle('code-view--wrap', on);
        else if (on) area.removeAttribute('wrap');
        else area.setAttribute('wrap', 'off');
      });
    }
    apply();
    return btn;
  }

  function textareaEl(opts) {
    return h('textarea', {
      id: opts.id || nextId('text'),
      class: 'textarea' + (opts.readonly ? ' textarea--readonly' : '') + (opts.small ? ' textarea--sm' : ''),
      spellcheck: 'false',
      readonly: !!opts.readonly,
      placeholder: opts.placeholder || null,
      'aria-label': opts.ariaLabel || null,
      wrap: opts.noWrap ? 'off' : null,
      value: opts.value || '',
      onInput: opts.onInput
    });
  }

  /* Card with a header (title, meta text, actions) and a body. */
  function panel(opts) {
    var meta = h('span', { class: 'panel__meta' }, opts.meta || '');
    var el = h('section', { class: 'panel' + (opts.fill ? ' panel--fill' : '') }, [
      opts.title ? h('div', { class: 'panel__header' }, [
        h(opts.labelFor ? 'label' : 'span', { class: 'panel__title', for: opts.labelFor || null }, opts.title),
        meta,
        opts.actions || null
      ]) : null,
      h('div', { class: 'panel__body' + (opts.padded ? ' panel__body--padded' : '') }, opts.body)
    ]);
    return { el: el, setMeta: function (text) { meta.textContent = text; } };
  }

  /*
   * Month calendar. weeks is a list of 7-day rows (Monday first) with day numbers or null for padding.
   * mark is the day to highlight.
   */
  function monthCalendar(opts) {
    var head = h('tr', {}, ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(function (d) { return h('th', { scope: 'col' }, d); }));
    var rows = opts.weeks.map(function (week) {
      return h('tr', {}, week.map(function (day) {
        var cls = 'month-cal__day' + (day === null ? ' is-empty' : '') + (day === opts.mark ? ' is-mark' : '');
        return h('td', { class: cls, 'aria-current': day === opts.mark ? 'date' : null }, day === null ? '' : String(day));
      }));
    });
    return h('table', { class: 'month-cal' }, [h('caption', { class: 'month-cal__title' }, opts.title), h('thead', {}, head), h('tbody', {}, rows)]);
  }

  /*
   * Large view in a native modal dialog (Esc and the close button close it). show(title, body, nav)
   * replaces the content; nav is an optional list of extra header buttons.
   */
  function lightbox() {
    var title = h('span', { class: 'lightbox__title' });
    var tools = h('span', { class: 'lightbox__tools' });
    var body = h('div', { class: 'lightbox__body' });
    var dialog = h('dialog', { class: 'lightbox', 'aria-label': 'Large view' }, [
      h('div', { class: 'lightbox__header' }, [title, tools,
        iconButton({ label: 'Close', icon: 'x', onClick: function () { dialog.close(); } })]),
      body
    ]);
    /* A click on the dark backdrop lands on the dialog itself. */
    dialog.addEventListener('click', function (event) { if (event.target === dialog) dialog.close(); });
    document.body.appendChild(dialog);
    return {
      el: dialog,
      body: body,
      show: function (text, content, nav) {
        title.textContent = text;
        tools.textContent = '';
        (nav || []).forEach(function (b) { tools.appendChild(b); });
        body.textContent = '';
        body.appendChild(content);
        if (!dialog.open) dialog.showModal();
      },
      isOpen: function () { return dialog.open; },
      destroy: function () { if (dialog.open) dialog.close(); dialog.remove(); }
    };
  }

  function toolbar(children) {
    return h('div', { class: 'toolbar' }, children);
  }

  function grid(children) {
    return h('div', { class: 'grid-2' }, children);
  }

  function stack(children) {
    return h('div', { class: 'stack' }, children);
  }

  /*
   * Horizontal bar for a share from 0 to 1 (strength, progress). An SVG with width attributes,
   * so no inline styles. tone: success | warn | danger, or none for the accent colour.
   */
  function meter(share, tone, label) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'meter' + (tone ? ' meter--' + tone : ''));
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label || Math.round(share * 100) + '%');
    svg.setAttribute('preserveAspectRatio', 'none');
    [['meter__track', 1], ['meter__fill', Math.max(0, Math.min(1, share))]].forEach(function (part) {
      var rect = document.createElementNS(SVG_NS, 'rect');
      rect.setAttribute('class', part[0]);
      rect.setAttribute('width', part[1] * 100 + '%');
      rect.setAttribute('height', '100%');
      rect.setAttribute('rx', '3');
      svg.appendChild(rect);
    });
    return svg;
  }

  function badge(text, tone) {
    return h('span', { class: 'badge' + (tone ? ' badge--' + tone : '') }, text);
  }

  /* "Try an example" for an empty tool; the tool fills in sample input and hides it once there is text. */
  function exampleBtn(onClick) {
    return button({ label: 'Try an example', icon: 'sparkles', variant: 'ghost', size: 'sm', onClick: onClick });
  }

  /*
   * Standard "text in, text out" layout used by most text tools.
   * transform(text) returns { ok: true, value } or { ok: false, error }. noWrap: true for code (no soft wrap).
   * example: a sample input (or a function returning one) behind a "Try an example" button, shown while
   * the input is empty, so a first-time visitor sees what the tool does without knowing what to paste.
   * Returns { input, output, update } so tools can add controls that re-run it.
   */
  /*
   * Read-only code with syntax colours: tokens from Toolbox.highlight (src/ui/highlight.js).
   * Behaves like a read-only textarea for tools: .value reads and writes the text, and
   * setTokens(tokens) shows coloured text. Focusable, so keyboard users can scroll and select it.
   */
  function codeView(opts) {
    var el = h('pre', { class: 'code-view', tabindex: '0', role: 'textbox', 'aria-readonly': 'true', 'aria-multiline': 'true', 'aria-label': opts.ariaLabel || 'Output', 'data-placeholder': opts.placeholder || null });
    function setTokens(tokens) {
      el.textContent = '';
      tokens.forEach(function (t) {
        el.appendChild(t[0] ? h('span', { class: 'tok-' + t[0] }, t[1]) : document.createTextNode(t[1]));
      });
    }
    Object.defineProperty(el, 'value', {
      get: function () { return el.textContent; },
      set: function (text) { el.textContent = text; }
    });
    el.setTokens = setTokens;
    return el;
  }

  /*
   * Collapsible tree of parsed JSON: objects and arrays are <details>, so mouse and keyboard
   * work natively. The first two levels start open; deeper children are built when opened,
   * which keeps big files fast. Returns { el, expandAll, collapseAll }.
   */
  function jsonTree(value) {
    function typeOf(v) {
      if (v === null) return 'null';
      return Array.isArray(v) ? 'array' : typeof v;
    }
    function label(key, isIndex) {
      if (key === null) return null;
      return [h('span', { class: isIndex ? 'json-tree__index' : 'tok-key' }, isIndex ? String(key) : JSON.stringify(key)), h('span', { class: 'tok-punct' }, ': ')];
    }
    function leaf(key, isIndex, v) {
      var t = typeOf(v);
      var cls = t === 'string' ? 'tok-str' : (t === 'number' ? 'tok-num' : 'tok-lit');
      return h('div', { class: 'json-tree__leaf' }, [label(key, isIndex), h('span', { class: cls }, JSON.stringify(v))]);
    }
    function node(key, isIndex, v, depth) {
      var t = typeOf(v);
      if (t !== 'object' && t !== 'array') return leaf(key, isIndex, v);
      var keys = t === 'array' ? v.map(function (x, i) { return i; }) : Object.keys(v);
      var count = keys.length + (t === 'array' ? (keys.length === 1 ? ' item' : ' items') : (keys.length === 1 ? ' key' : ' keys'));
      var box = h('div', { class: 'json-tree__children' });
      var built = false;
      function build() {
        if (built) return;
        built = true;
        keys.forEach(function (k) { box.appendChild(node(k, t === 'array', v[k], depth + 1)); });
      }
      var details = h('details', { class: 'json-tree__node', open: depth < 2 && keys.length > 0 }, [
        h('summary', {}, [label(key, isIndex), h('span', { class: 'tok-punct' }, t === 'array' ? '[ ]' : '{ }'), h('span', { class: 'json-tree__count' }, count)]),
        box
      ]);
      details.addEventListener('toggle', function () { if (details.open) build(); });
      if (details.open) build();
      return details;
    }
    var el = h('div', { class: 'json-tree' }, node(null, false, value, 0));
    function setAll(open) {
      // Opening builds children, which may add more closed nodes: repeat until none are left.
      var guard = 0;
      var nodes;
      do {
        nodes = Array.prototype.filter.call(el.querySelectorAll('details'), function (d) { return d.open !== open; });
        nodes.forEach(function (d) { d.open = open; if (open) d.dispatchEvent(new Event('toggle')); });
        guard += 1;
      } while (open && nodes.length && guard < 50);
    }
    return { el: el, expandAll: function () { setAll(true); }, collapseAll: function () { setAll(false); } };
  }

  function textIO(container, opts) {
    var inputId = nextId('in');
    var input = textarea({ id: inputId, value: opts.initial || '', placeholder: opts.placeholder, noWrap: opts.noWrap, onInput: update });
    var outputPlaceholder = opts.outputPlaceholder || 'The result appears here';
    // highlight(value) gives coloured tokens for the output; without it the output is a plain textarea.
    var output = opts.highlight ? codeView({ ariaLabel: 'Output', placeholder: outputPlaceholder })
      : textarea({ readonly: true, ariaLabel: 'Output', noWrap: opts.noWrap, placeholder: outputPlaceholder });
    var exampleButton = opts.example ? exampleBtn(function () {
      input.value = typeof opts.example === 'function' ? opts.example() : opts.example;
      update();
      input.focus();
    }) : null;
    var inPanel = panel({
      title: opts.inputLabel || 'Input', labelFor: inputId, fill: true, body: input,
      actions: [exampleButton, opts.noWrap ? wrapToggle([input, output]) : null,
        button({ label: 'Clear', variant: 'ghost', size: 'sm', onClick: function () { input.value = ''; update(); input.focus(); } })]
    });
    var outPanel = panel({
      title: opts.outputLabel || 'Output', fill: true, body: output,
      actions: copyButton(function () { return output.value; })
    });

    function update() {
      var result = opts.transform(input.value);
      if (opts.highlight && result.ok && result.value) output.setTokens(opts.highlight(result.value, input.value));
      else output.value = result.ok ? result.value : result.error;
      output.classList.toggle('is-error', !result.ok);
      inPanel.setMeta(input.value.length + ' chars');
      if (exampleButton) exampleButton.hidden = input.value.length > 0;
      outPanel.setMeta(result.ok ? result.value.length + ' chars' : '');
    }

    if (opts.controls) container.appendChild(toolbar(opts.controls));
    // between: an extra panel shown between input and output (three columns).
    container.appendChild(opts.between ? h('div', { class: 'grid-3' }, [inPanel.el, opts.between, outPanel.el]) : grid([inPanel.el, outPanel.el]));
    if (opts.footer) container.appendChild(toolbar(opts.footer));
    update();
    return { input: input, output: output, update: update };
  }

  global.Toolbox.ui = {
    h: h, icon: icon, button: button, copyButton: copyButton, copyText: copyText, segmented: segmented,
    checkbox: checkbox, slider: slider, textField: textField, fieldGrid: fieldGrid, fileButton: fileButton,
    download: download, codeView: codeView, jsonTree: jsonTree, pdfjs: pdfjs, openPdf: openPdf, renderPdfPage: renderPdfPage, wrapToggle: wrapToggle, acceptTextDrop: acceptTextDrop, loadScript: loadScript, printNode: printNode, dropZone: dropZone, iconButton: iconButton, select: select, editGrid: editGrid, emptyState: emptyState, masonry: masonry, resizeFrame: resizeFrame, keyValue: keyValue, monthCalendar: monthCalendar, lightbox: lightbox, textarea: textarea, panel: panel, toolbar: toolbar,
    grid: grid, stack: stack, meter: meter, badge: badge, exampleButton: exampleBtn, textIO: textIO
  };
})(window);
