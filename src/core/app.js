/*
 * App shell: builds the sidebar from the registry, routes with location.hash
 * (#/base64), and mounts the active tool. Hash routing works on file://.
 */
(function (global) {
  'use strict';

  var Toolbox = global.Toolbox;
  var ui = Toolbox.ui;
  var h = ui.h;

  var nav = document.getElementById('app-nav');
  var main = document.getElementById('app-main');
  var search = document.getElementById('tool-search');
  var navToggle = document.getElementById('nav-toggle');
  var themeToggle = document.getElementById('theme-toggle');
  var cleanup = null;

  function currentId() {
    var match = /^#\/([a-z0-9-]+)/.exec(global.location.hash);
    return match ? match[1] : null;
  }

  function renderNav(filter) {
    var query = (filter || '').trim().toLowerCase();
    var active = currentId();
    nav.textContent = '';
    Toolbox.groups().forEach(function (group) {
      var items = group.tools.filter(function (tool) {
        if (!query) return true;
        var haystack = [tool.name, tool.description].concat(tool.keywords || []).join(' ').toLowerCase();
        return haystack.indexOf(query) !== -1;
      });
      if (!items.length) return;
      nav.appendChild(
        h('div', { class: 'nav-group' }, [
          h('div', { class: 'nav-group__title' }, group.name),
          items.map(function (tool) {
            return h('a', {
              class: 'nav-link' + (tool.id === active ? ' is-active' : ''),
              href: '#/' + tool.id,
              'aria-current': tool.id === active ? 'page' : null
            }, [ui.icon(iconOf(tool)), h('span', {}, tool.name)]);
          })
        ])
      );
    });
    if (!nav.children.length) nav.appendChild(h('p', { class: 'nav-empty' }, 'No tool matches.'));
  }

  /* A tool without its own icon shows its category's icon. */
  function iconOf(tool) {
    var cat = Toolbox.category(tool.category);
    return tool.icon || (cat && cat.icon) || 'wrench';
  }

  function toolCard(tool) {
    return h('a', { class: 'tool-card', href: '#/' + tool.id, title: tool.description }, [
      h('span', { class: 'tool-card__icon' }, ui.icon(iconOf(tool))),
      h('span', { class: 'tool-card__text' }, [
        h('span', { class: 'tool-card__name' }, tool.name),
        h('span', { class: 'tool-card__desc' }, tool.description)
      ])
    ]);
  }

  /* Start page: one compact box per category, in the sidebar's order, flowing into columns so it fits one screen. */
  function renderHome() {
    main.appendChild(
      h('div', { class: 'page' }, [
        h('header', { class: 'page-header' }, [
          h('h1', { class: 'page-title' }, 'Toolbox'),
          h('p', { class: 'page-lead' }, 'Small tools that run fully in your browser. Nothing is uploaded.')
        ]),
        h('div', { class: 'tool-sections' }, Toolbox.groups().map(function (group) {
          var headingId = 'home-' + group.id;
          return h('section', { class: 'tool-section', 'aria-labelledby': headingId }, [
            h('h2', { class: 'tool-section__title', id: headingId }, [ui.icon(group.icon || 'wrench'), h('span', {}, group.name)]),
            h('div', { class: 'tool-grid' }, group.tools.map(toolCard))
          ]);
        }))
      ])
    );
  }

  function renderTool(tool) {
    var body = h('div', { class: 'page-body' });
    main.appendChild(
      h('div', { class: 'page' }, [
        h('header', { class: 'page-header' }, [
          h('div', { class: 'page-crumb' }, Toolbox.category(tool.category).name + ' / ' + tool.name),
          h('h1', { class: 'page-title' }, tool.title || tool.name),
          h('p', { class: 'page-lead' }, tool.description)
        ]),
        body
      ])
    );
    /* One broken tool must not take the sidebar and the rest of the app down with it. */
    try {
      var result = tool.render(body, ui);
      cleanup = typeof result === 'function' ? result : null;
    } catch (err) {
      body.textContent = '';
      body.appendChild(h('p', { class: 'muted is-error', role: 'alert' },
        'This tool failed to start: ' + (err && err.message ? err.message : String(err)) +
        '. Reload the page (Ctrl+Shift+R / Cmd+Shift+R); if it stays, please report this message.'));
      if (global.console) global.console.error(err);
    }
  }

  function route() {
    try { if (cleanup) cleanup(); } catch (err) { if (global.console) global.console.error(err); }
    cleanup = null;
    main.textContent = '';
    var id = currentId();
    var tool = id && Toolbox.get(id);
    if (tool) {
      document.title = tool.name + ' · Toolbox';
      renderTool(tool);
    } else {
      document.title = 'Toolbox';
      renderHome();
    }
    renderNav(search.value);
    document.body.classList.remove('nav-open');
    main.focus({ preventScroll: true });
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    themeToggle.setAttribute('aria-pressed', String(theme === 'dark'));
  }

  search.addEventListener('input', function () { renderNav(search.value); });
  search.addEventListener('keydown', function (event) {
    if (event.key !== 'Enter') return;
    var first = nav.querySelector('.nav-link');
    if (first) global.location.hash = first.getAttribute('href');
  });

  document.addEventListener('keydown', function (event) {
    var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName);
    if (event.key === '/' && !typing) {
      event.preventDefault();
      search.focus();
    }
  });

  navToggle.addEventListener('click', function () {
    var open = document.body.classList.toggle('nav-open');
    navToggle.setAttribute('aria-expanded', String(open));
  });

  themeToggle.addEventListener('click', function () {
    var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    Toolbox.storage.write('theme', next);
    applyTheme(next);
  });

  var prefersDark = global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches;
  applyTheme(Toolbox.storage.read('theme', prefersDark ? 'dark' : 'light'));
  global.addEventListener('hashchange', route);
  route();
})(window);
