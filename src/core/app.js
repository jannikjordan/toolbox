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

  function navLink(tool, active) {
    return h('a', {
      class: 'nav-link' + (tool.id === active ? ' is-active' : ''),
      href: '#/' + tool.id,
      'aria-current': tool.id === active ? 'page' : null
    }, [ui.icon(iconOf(tool)), h('span', {}, tool.name)]);
  }

  /* Without a query: groups by category. With one: a flat list, best match first, so Enter opens the best hit. */
  function renderNav(filter) {
    var query = (filter || '').trim();
    var active = currentId();
    nav.textContent = '';
    if (query) {
      var hits = Toolbox.search(query);
      if (hits.length) {
        nav.appendChild(h('div', { class: 'nav-group' }, [
          h('div', { class: 'nav-group__title' }, hits.length === 1 ? '1 result' : hits.length + ' results'),
          hits.map(function (tool) { return navLink(tool, active); })
        ]));
      }
    } else {
      Toolbox.groups().forEach(function (group) {
        nav.appendChild(
          h('div', { class: 'nav-group' }, [
            h('div', { class: 'nav-group__title' }, group.name),
            group.tools.map(function (tool) { return navLink(tool, active); })
          ])
        );
      });
    }
    if (!nav.children.length) nav.appendChild(h('p', { class: 'nav-empty' }, 'No tool matches. Try another word, for example "pdf" or "password".'));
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

  /* Start page: one compact box per category, in the sidebar's order, flowing into columns so it fits one screen.
     While searching, the matching tools only. */
  function renderHome() {
    var query = search.value.trim();
    var sections;
    if (query) {
      var hits = Toolbox.search(query);
      sections = hits.length
        ? h('div', { class: 'tool-sections' }, h('section', { class: 'tool-section', 'aria-labelledby': 'home-results' }, [
          h('h2', { class: 'tool-section__title', id: 'home-results' }, [ui.icon('search'), h('span', {}, hits.length === 1 ? '1 result' : hits.length + ' results')]),
          h('div', { class: 'tool-grid' }, hits.map(toolCard))
        ]))
        : h('p', { class: 'muted' }, 'No tool matches "' + query + '". Try another word, for example "pdf" or "password".');
    } else {
      sections = h('div', { class: 'tool-sections' }, Toolbox.groups().map(function (group) {
        var headingId = 'home-' + group.id;
        return h('section', { class: 'tool-section', 'aria-labelledby': headingId }, [
          h('h2', { class: 'tool-section__title', id: headingId }, [ui.icon(group.icon || 'wrench'), h('span', {}, group.name)]),
          h('div', { class: 'tool-grid' }, group.tools.map(toolCard))
        ]);
      }));
    }
    main.appendChild(
      h('div', { class: 'page' }, [
        h('header', { class: 'page-header' }, [
          h('h1', { class: 'page-title' }, 'Toolbox'),
          h('p', { class: 'page-lead' }, 'Small tools that run fully in your browser. Nothing is uploaded.')
        ]),
        sections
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

  search.addEventListener('input', function () {
    renderNav(search.value);
    if (!currentId()) {
      main.textContent = '';
      renderHome();
    }
  });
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
