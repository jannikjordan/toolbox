/*
 * Command palette: a search popup over the page, opened with "/", Ctrl+K / Cmd+K or the
 * search button. Empty: recently opened tools, then all tools by category. Typing: the best
 * matches from Toolbox.search. Arrow keys move, Enter opens, Esc or a click outside closes.
 */
(function (global) {
  'use strict';

  var Toolbox = global.Toolbox;
  var RECENT_KEY = 'recent-tools';
  var RECENT_MAX = 5;

  /* Puts id first, drops older copies of it and keeps at most max ids. */
  function remember(list, id, max) {
    return [id].concat((list || []).filter(function (other) { return other !== id; })).slice(0, max || RECENT_MAX);
  }

  /*
   * The rows to show for a query, as sections [{ title, tools }]. Recent ids of tools that no
   * longer exist (renamed or merged) are skipped.
   */
  function sections(query, recentIds) {
    if (query.trim()) {
      var hits = Toolbox.search(query);
      return hits.length ? [{ title: hits.length === 1 ? '1 result' : hits.length + ' results', tools: hits }] : [];
    }
    var recent = (recentIds || []).map(Toolbox.get).filter(Boolean);
    var out = recent.length ? [{ title: 'Recent', tools: recent }] : [];
    return out.concat(Toolbox.groups().map(function (group) { return { title: group.name, tools: group.tools }; }));
  }

  /* opts: iconOf(tool), onOpen(tool). Returns { open, close, isOpen, remember(id) }. */
  function init(opts) {
    var ui = Toolbox.ui;
    var h = ui.h;
    var store = Toolbox.storage;
    var active = 0;
    var rows = [];
    var returnFocus = null;

    var input = h('input', {
      class: 'palette__input', type: 'text', placeholder: 'Search tools',
      autocomplete: 'off', spellcheck: 'false', role: 'combobox', 'aria-expanded': 'true',
      'aria-controls': 'palette-list', 'aria-autocomplete': 'list', 'aria-label': 'Search tools'
    });
    var list = h('div', { class: 'palette__list', id: 'palette-list', role: 'listbox', 'aria-label': 'Tools' });
    var dialog = h('div', { class: 'palette__dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Search tools' }, [
      h('div', { class: 'palette__head' }, [
        ui.icon('search', 'palette__icon'),
        input,
        h('button', { type: 'button', class: 'kbd palette__esc', 'aria-label': 'Close search', onClick: close }, 'Esc')
      ]),
      list,
      h('div', { class: 'palette__foot', 'aria-hidden': 'true' }, [
        h('span', {}, [h('span', { class: 'kbd' }, '\u2191'), h('span', { class: 'kbd' }, '\u2193'), ' to move']),
        h('span', {}, [h('span', { class: 'kbd' }, '\u21B5'), ' to open']),
        h('span', {}, [h('span', { class: 'kbd' }, 'Esc'), ' to close'])
      ])
    ]);
    var overlay = h('div', { class: 'palette', hidden: true, onMousedown: function (e) {
      // preventDefault, or the browser moves focus to the page right after close() put it back.
      if (e.target === overlay) { e.preventDefault(); close(); }
    } }, dialog);
    document.body.appendChild(overlay);

    function render() {
      var groups = sections(input.value, store.read(RECENT_KEY, []));
      rows = [];
      list.textContent = '';
      groups.forEach(function (group, g) {
        var titleId = 'palette-group-' + g;
        list.appendChild(h('div', { class: 'palette__group', role: 'group', 'aria-labelledby': titleId }, [
          h('div', { class: 'palette__title', id: titleId }, group.title),
          group.tools.map(function (tool) {
            var index = rows.length;
            var cat = Toolbox.category(tool.category);
            var row = h('div', {
              class: 'palette__item', role: 'option', id: 'palette-opt-' + index, 'aria-selected': 'false',
              onMousemove: function () { if (active !== index) setActive(index, false); },
              onClick: function () { choose(index); }
            }, [
              ui.icon(opts.iconOf(tool)),
              h('span', { class: 'palette__text' }, [
                h('span', { class: 'palette__name' }, [
                  tool.name,
                  input.value.trim() && cat ? h('span', { class: 'palette__cat' }, cat.name) : null
                ]),
                h('span', { class: 'palette__desc' }, tool.description)
              ]),
              ui.icon('arrow-right', 'palette__go')
            ]);
            rows.push({ el: row, tool: tool });
            return row;
          })
        ]));
      });
      if (!rows.length) {
        list.appendChild(h('p', { class: 'palette__empty' }, 'No tool matches "' + input.value.trim() + '". Try another word, for example "pdf" or "password".'));
      }
      setActive(0, false);
    }

    function setActive(index, scroll) {
      if (!rows.length) { input.removeAttribute('aria-activedescendant'); return; }
      active = (index + rows.length) % rows.length;
      rows.forEach(function (row, i) {
        row.el.classList.toggle('is-active', i === active);
        row.el.setAttribute('aria-selected', String(i === active));
      });
      input.setAttribute('aria-activedescendant', rows[active].el.id);
      if (scroll) rows[active].el.scrollIntoView({ block: 'nearest' });
    }

    function choose(index) {
      var row = rows[index];
      if (!row) return;
      close();
      opts.onOpen(row.tool);
    }

    function open() {
      if (isOpen()) { input.select(); return; }
      returnFocus = document.activeElement;
      input.value = '';
      render();
      overlay.hidden = false;
      document.body.classList.add('palette-open');
      input.focus();
    }

    function close() {
      if (!isOpen()) return;
      overlay.hidden = true;
      document.body.classList.remove('palette-open');
      if (returnFocus && document.contains(returnFocus)) returnFocus.focus({ preventScroll: true });
      returnFocus = null;
    }

    function isOpen() { return !overlay.hidden; }

    input.addEventListener('input', render);
    dialog.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setActive(active + (e.key === 'ArrowDown' ? 1 : -1), true);
      } else if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        choose(active);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        close();
      } else if (e.key === 'Tab') {
        // Focus stays in the dialog: the input is the only stop, Esc is reachable by mouse and key.
        e.preventDefault();
        input.focus();
      }
    });

    /* Ctrl+K / Cmd+K works everywhere, even while typing in a tool; "/" only outside text fields. */
    document.addEventListener('keydown', function (e) {
      var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        if (isOpen()) close(); else open();
      } else if (e.key === '/' && !typing && !isOpen()) {
        e.preventDefault();
        open();
      }
    });

    return {
      open: open,
      close: close,
      isOpen: isOpen,
      remember: function (id) { store.write(RECENT_KEY, remember(store.read(RECENT_KEY, []), id)); }
    };
  }

  /* "Ctrl K" or "⌘K" for the shortcut hints. */
  function shortcutLabel() {
    var platform = (global.navigator && (global.navigator.userAgentData && global.navigator.userAgentData.platform || global.navigator.platform)) || '';
    return /mac|iphone|ipad/i.test(platform) ? '\u2318K' : 'Ctrl K';
  }

  Toolbox.palette = { init: init, remember: remember, sections: sections, shortcutLabel: shortcutLabel };
})(typeof window !== 'undefined' ? window : globalThis);
