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

  function button(opts) {
    return h('button', {
      type: 'button',
      class: 'btn btn--' + (opts.variant || 'secondary') + (opts.size ? ' btn--' + opts.size : ''),
      onClick: opts.onClick,
      'aria-label': opts.ariaLabel || null
    }, opts.label);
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
      id: id, type: 'text', class: 'input', spellcheck: 'false', autocomplete: 'off',
      value: opts.value || '', placeholder: opts.placeholder || null,
      onInput: function () { if (opts.onInput) opts.onInput(input.value); }
    });
    var el = h('div', { class: 'field' }, [h('label', { class: 'field__label', for: id }, opts.label), input]);
    return { el: el, input: input, value: function () { return input.value; }, set: function (value) { input.value = value; } };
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
      var reader = new FileReader();
      reader.onload = function () { opts.onText(String(reader.result), file); };
      reader.readAsText(file);
      input.value = '';
    });
    var btn = button({ label: opts.label || 'Open file', variant: opts.variant || 'secondary', size: opts.size, onClick: function () { input.click(); } });
    return h('span', { class: 'file-button' }, [btn, input]);
  }

  /* Save text as a file without a server: a Blob URL on a temporary link. */
  function download(filename, text, mime) {
    var url = URL.createObjectURL(new Blob([text], { type: mime || 'text/plain;charset=utf-8' }));
    var link = h('a', { href: url, download: filename, class: 'visually-hidden' });
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  /*
   * Editable table. rows is an array of arrays of strings and is changed in place.
   * opts: header (first row is a header), maxRows (render limit), onChange(), onSort(col), onDeleteRow(r), onDeleteCol(c).
   */
  function editGrid(opts) {
    var wrap = h('div', { class: 'grid-table-wrap' });

    function cellInput(r, c, value, label) {
      return h('input', {
        type: 'text', class: 'grid-table__input', value: value, spellcheck: 'false', 'aria-label': label,
        onInput: function (e) {
          opts.rows[r][c] = e.target.value;
          if (opts.onChange) opts.onChange();
        }
      });
    }

    function iconButton(label, text, onClick) {
      return h('button', { type: 'button', class: 'grid-table__btn', 'aria-label': label, title: label, onClick: onClick }, text);
    }

    function render() {
      var rows = opts.rows;
      var cols = rows.reduce(function (n, row) { return Math.max(n, row.length); }, 0);
      var limit = Math.min(rows.length, opts.maxRows || rows.length);
      var start = opts.header ? 1 : 0;
      var controls = h('tr', { class: 'grid-table__controls' }, [h('th', { class: 'grid-table__corner' })].concat(
        range(cols).map(function (c) {
          return h('th', {}, [
            iconButton('Sort by column ' + (c + 1), '\u21C5', function () { opts.onSort(c); }),
            iconButton('Delete column ' + (c + 1), '\u00D7', function () { opts.onDeleteCol(c); })
          ]);
        })
      ));
      var body = [];
      for (var r = 0; r < limit; r++) {
        var isHeader = opts.header && r === 0;
        body.push(h('tr', { class: isHeader ? 'grid-table__head' : null }, [
          h('th', { class: 'grid-table__rownum' }, [
            isHeader ? h('span', { class: 'muted' }, 'Head') : h('span', {}, String(r - start + 1)),
            iconButton('Delete row ' + (r + 1), '\u00D7', (function (row) { return function () { opts.onDeleteRow(row); }; })(r))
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
    return { el: wrap, render: render };
  }

  /* Label and value pairs, each value with its own Copy button. rows: [{ label, value }]. */
  function keyValue(rows) {
    return h('dl', { class: 'kv' }, rows.map(function (row) {
      return h('div', { class: 'kv__row' }, [
        h('dt', { class: 'kv__label' }, row.label),
        h('dd', { class: 'kv__value' }, [h('code', {}, row.value), copyButton(function () { return row.value; }, { variant: 'ghost' })])
      ]);
    }));
  }

  function textarea(opts) {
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

  function toolbar(children) {
    return h('div', { class: 'toolbar' }, children);
  }

  function grid(children) {
    return h('div', { class: 'grid-2' }, children);
  }

  function stack(children) {
    return h('div', { class: 'stack' }, children);
  }

  function badge(text, tone) {
    return h('span', { class: 'badge' + (tone ? ' badge--' + tone : '') }, text);
  }

  /*
   * Standard "text in, text out" layout used by most text tools.
   * transform(text) returns { ok: true, value } or { ok: false, error }. noWrap: true for code (no soft wrap).
   * Returns { input, output, update } so tools can add controls that re-run it.
   */
  function textIO(container, opts) {
    var inputId = nextId('in');
    var input = textarea({ id: inputId, value: opts.initial || '', placeholder: opts.placeholder, noWrap: opts.noWrap, onInput: update });
    var output = textarea({ readonly: true, ariaLabel: 'Output', noWrap: opts.noWrap });
    var inPanel = panel({
      title: opts.inputLabel || 'Input', labelFor: inputId, fill: true, body: input,
      actions: button({ label: 'Clear', variant: 'ghost', size: 'sm', onClick: function () { input.value = ''; update(); input.focus(); } })
    });
    var outPanel = panel({
      title: opts.outputLabel || 'Output', fill: true, body: output,
      actions: copyButton(function () { return output.value; })
    });

    function update() {
      var result = opts.transform(input.value);
      output.value = result.ok ? result.value : result.error;
      output.classList.toggle('is-error', !result.ok);
      inPanel.setMeta(input.value.length + ' chars');
      outPanel.setMeta(result.ok ? result.value.length + ' chars' : '');
    }

    if (opts.controls) container.appendChild(toolbar(opts.controls));
    container.appendChild(grid([inPanel.el, outPanel.el]));
    if (opts.footer) container.appendChild(toolbar(opts.footer));
    update();
    return { input: input, output: output, update: update };
  }

  global.Toolbox.ui = {
    h: h, button: button, copyButton: copyButton, copyText: copyText, segmented: segmented,
    checkbox: checkbox, slider: slider, textField: textField, fieldGrid: fieldGrid, fileButton: fileButton,
    download: download, editGrid: editGrid, keyValue: keyValue, textarea: textarea, panel: panel, toolbar: toolbar,
    grid: grid, stack: stack, badge: badge, textIO: textIO
  };
})(window);
