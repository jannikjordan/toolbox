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
  var searchButton = document.getElementById('search-open');
  var buildBadge = document.getElementById('build-badge');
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

  /* Sidebar: every tool, grouped by category. Searching happens in the command palette. */
  function renderNav() {
    var active = currentId();
    nav.textContent = '';
    Toolbox.groups().forEach(function (group) {
      nav.appendChild(
        h('div', { class: 'nav-group' }, [
          h('div', { class: 'nav-group__title' }, group.name),
          group.tools.map(function (tool) { return navLink(tool, active); })
        ])
      );
    });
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

  /*
   * Start page: one box per category, all treated the same, packed into equal columns (ui.masonry).
   * Descriptions show in full; only when the boxes would not fit the window do the cards drop them
   * (they stay as tooltips), so the page never needs a scrollbar on a desktop window.
   */
  function renderHome() {
    var pack = ui.masonry(Toolbox.groups().map(function (group) {
      var headingId = 'home-' + group.id;
      return {
        weight: group.tools.length + 1,
        el: h('section', { class: 'tool-section', 'aria-labelledby': headingId }, [
          h('h2', { class: 'tool-section__title', id: headingId }, [ui.icon(group.icon || 'wrench'), h('span', {}, group.name)]),
          h('div', { class: 'tool-grid' }, group.tools.map(toolCard))
        ])
      };
    }), { minWidth: 250, gap: 16 });
    pack.el.classList.add('tool-sections');
    main.appendChild(
      h('div', { class: 'page' }, [
        h('header', { class: 'page-header' }, [
          h('h1', { class: 'page-title' }, 'Toolbox'),
          h('p', { class: 'page-lead' }, 'Small tools that run fully in your browser. Nothing is uploaded.')
        ]),
        pack.el
      ])
    );

    function fit() {
      pack.layout();
      if (global.matchMedia && global.matchMedia('(max-width: 760px)').matches) return;
      pack.el.classList.remove('tool-sections--compact');
      if (main.scrollHeight > main.clientHeight + 1) pack.el.classList.add('tool-sections--compact');
    }
    fit();
    if (global.ResizeObserver) {
      var observer = new global.ResizeObserver(fit);
      observer.observe(main);
      cleanup = function () { observer.disconnect(); };
    } else {
      global.addEventListener('resize', fit);
      cleanup = function () { global.removeEventListener('resize', fit); };
    }
  }

  /* Tools that talk to the internet say so, and to which hosts; everything else stays offline. */
  function onlineNote(hosts) {
    return h('p', { class: 'online-note' }, [
      ui.icon('globe'), h('strong', {}, 'Needs internet. '),
      'What you look up is sent to ' + hosts.join(' and ') + ', only when you press a button. Nothing else leaves this browser.'
    ]);
  }

  function renderTool(tool) {
    var body = h('div', { class: 'page-body' });
    main.appendChild(
      h('div', { class: 'page' }, [
        h('header', { class: 'page-header' }, [
          h('div', { class: 'page-crumb' }, Toolbox.category(tool.category).name + ' / ' + tool.name),
          h('h1', { class: 'page-title' }, tool.title || tool.name),
          h('p', { class: 'page-lead' }, tool.description),
          tool.online ? onlineNote(tool.online) : null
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
      palette.remember(tool.id);
      renderTool(tool);
    } else {
      document.title = 'Toolbox';
      renderHome();
    }
    renderNav();
    document.body.classList.remove('nav-open');
    main.focus({ preventScroll: true });
  }

  /* The button shows the mode it switches to. */
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    themeToggle.setAttribute('aria-pressed', String(theme === 'dark'));
    themeToggle.textContent = '';
    themeToggle.appendChild(ui.icon(theme === 'dark' ? 'sun' : 'moon'));
  }

  /*
   * Which build is running (src/core/build-info.js, written by scripts/build.js): a release shows its
   * version and links to the release, any other build its commit, the unbuilt source "local".
   */
  function renderBuildBadge(info) {
    info = info || { kind: 'local' };
    buildBadge.textContent = '';
    buildBadge.className = 'build-badge' + (info.kind === 'release' ? '' : ' build-badge--dev');
    if (info.kind === 'release') {
      buildBadge.append(ui.icon('tag'), info.version);
      buildBadge.title = 'Release ' + info.version + '. Open the release notes on GitHub.';
    } else if (info.kind === 'commit') {
      buildBadge.append(ui.icon('git-commit-horizontal'), (info.branch && info.branch !== 'HEAD' && info.branch.length <= 12 ? info.branch + ' \u00B7 ' : '') + info.commit.slice(0, 7));
      buildBadge.title = 'Test build of commit ' + info.commit.slice(0, 7) + '. Open the commit on GitHub.';
    } else {
      buildBadge.textContent = 'local';
      buildBadge.title = 'Running from the source files, not from a build.';
    }
    if (info.url) buildBadge.href = info.url;
    else buildBadge.removeAttribute('href');
    buildBadge.hidden = false;
  }

  var palette = Toolbox.palette.init({
    iconOf: iconOf,
    onOpen: function (tool) {
      if (currentId() !== tool.id) global.location.hash = '#/' + tool.id;
    }
  });
  searchButton.addEventListener('click', palette.open);
  document.querySelector('.search__kbd').textContent = Toolbox.palette.shortcutLabel();

  navToggle.addEventListener('click', function () {
    var open = document.body.classList.toggle('nav-open');
    navToggle.setAttribute('aria-expanded', String(open));
  });

  themeToggle.addEventListener('click', function () {
    var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    Toolbox.storage.write('theme', next);
    applyTheme(next);
  });

  navToggle.appendChild(ui.icon('menu'));
  renderBuildBadge(Toolbox.build);

  var prefersDark = global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches;
  applyTheme(Toolbox.storage.read('theme', prefersDark ? 'dark' : 'light'));
  global.addEventListener('hashchange', route);
  route();
})(window);
