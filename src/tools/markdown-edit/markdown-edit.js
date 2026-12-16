/*
 * Markdown editor: write Markdown or switch to a rich text editor, with a live preview.
 * Markdown is the source of truth. marked renders it, DOMPurify cleans every bit of HTML
 * before it reaches the page, and Turndown turns rich text edits back into Markdown.
 * Remote images are not loaded (no external requests); they show as their alt text.
 */
(function (global) {
  'use strict';

  var SAMPLE = '# Notes\n\nWrite **Markdown** on the left, or switch to *Rich text*.\n\n' +
    '- Lists, [links](https://example.com) and `code`\n- [x] Task lists\n\n| Tool | Status |\n| --- | --- |\n| Toolbox | ok |\n\n' +
    '> Everything stays in this browser.\n\n```sql\nSELECT 1;\n```\n';
  var CLEAN = { FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select'], FORBID_ATTR: ['style', 'class', 'id'] };

  function need(name, path) {
    if (!global[name]) throw new Error(name + ' (src/vendor/' + path + ') is not loaded');
    return global[name];
  }

  /* Markdown to HTML text (not cleaned yet). GitHub flavour: tables, task lists, strikethrough. */
  function toHtml(markdown) {
    return need('marked', 'marked').parse(String(markdown), { gfm: true, breaks: false, async: false });
  }

  var turndown = null;
  function toMarkdown(html) {
    if (!turndown) {
      var Service = need('TurndownService', 'turndown');
      turndown = new Service({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*', hr: '---' });
      if (global.turndownPluginGfm) turndown.use(global.turndownPluginGfm.gfm);
      /* Remote images are shown as a note; keep them as Markdown images when converting back. */
      turndown.addRule('remoteImage', {
        filter: function (node) { return node.nodeName === 'SPAN' && node.hasAttribute('data-md-src'); },
        replacement: function (content, node) {
          return '![' + (node.getAttribute('data-md-alt') || '') + '](' + node.getAttribute('data-md-src') + ')';
        }
      });
    }
    return turndown.turndown(html).replace(/\n{3,}/g, '\n\n').trim() + '\n';
  }

  function isLocalSrc(src) {
    return /^(data:image\/|blob:)/i.test(src || '');
  }

  /* Cleaned DOM fragment ready to append: links open in a new tab, remote images become text. */
  function safeFragment(html) {
    var frag = need('DOMPurify', 'dompurify').sanitize(html, Object.assign({ RETURN_DOM_FRAGMENT: true }, CLEAN));
    Array.prototype.forEach.call(frag.querySelectorAll('a[href]'), function (a) {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    });
    Array.prototype.forEach.call(frag.querySelectorAll('img'), function (img) {
      if (isLocalSrc(img.getAttribute('src'))) return;
      var note = document.createElement('span');
      note.className = 'md-image-note';
      note.textContent = '[image: ' + (img.getAttribute('alt') || img.getAttribute('src') || '') + ']';
      note.setAttribute('data-md-src', img.getAttribute('src') || '');
      note.setAttribute('data-md-alt', img.getAttribute('alt') || '');
      note.setAttribute('contenteditable', 'false');
      img.replaceWith(note);
    });
    return frag;
  }

  global.Toolbox.register({
    id: 'markdown-edit',
    name: 'Markdown editor',
    title: 'Markdown editor',
    category: 'text',
    icon: 'file-text',
    description: 'Write Markdown or rich text with a live preview. Copy as Markdown or HTML, open and save .md files.',
    keywords: ['markdown', 'md', 'editor', 'preview', 'rich text', 'wysiwyg', 'html', 'readme', 'notes', 'write', 'text', 'schreiben', 'notizen'],
    logic: { toHtml: toHtml, toMarkdown: toMarkdown, isLocalSrc: isLocalSrc },
    render: function (container, ui) {
      var h = ui.h;
      var store = global.Toolbox.storage;
      var state = { mode: store.read('markdown-edit.mode', 'markdown'), text: store.read('markdown-edit.text', SAMPLE) };
      var timer = null;

      var source = ui.textarea({ noWrap: false, ariaLabel: 'Markdown', value: state.text, onInput: function () {
        state.text = source.value;
        later(function () { save(); preview(); });
      } });
      var rich = h('div', { class: 'rich-editor md-body', contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Rich text', spellcheck: 'true' });
      var view = h('div', { class: 'md-body md-preview', 'aria-live': 'off' });
      var meta = h('span', { class: 'muted' });

      function later(fn) {
        clearTimeout(timer);
        timer = setTimeout(fn, 200);
      }

      function save() {
        store.write('markdown-edit.text', state.text);
        var words = (state.text.match(/\S+/g) || []).length;
        meta.textContent = words + ' words, ' + state.text.split('\n').length + ' lines';
      }

      function preview() {
        view.textContent = '';
        view.appendChild(safeFragment(toHtml(state.text)));
      }

      function fillRich() {
        rich.textContent = '';
        rich.appendChild(safeFragment(toHtml(state.text)));
      }

      rich.addEventListener('input', function () {
        later(function () {
          state.text = toMarkdown(rich.innerHTML);
          source.value = state.text;
          save();
          preview();
        });
      });
      /* Pasted web pages bring styles and scripts: keep only clean structure. */
      rich.addEventListener('paste', function (e) {
        var html = e.clipboardData && e.clipboardData.getData('text/html');
        if (!html) return;
        e.preventDefault();
        document.execCommand('insertHTML', false, global.DOMPurify.sanitize(html, CLEAN));
      });

      function command(name, value) {
        rich.focus();
        document.execCommand(name, false, value || null);
      }

      var richBar = ui.toolbar([
        ['Bold', 'B', 'bold'], ['Italic', 'I', 'italic'], ['Strikethrough', 'S', 'strikeThrough'],
        ['Heading 1', 'H1', 'formatBlock', 'h1'], ['Heading 2', 'H2', 'formatBlock', 'h2'], ['Heading 3', 'H3', 'formatBlock', 'h3'],
        ['Paragraph', '¶', 'formatBlock', 'p'], ['Bullet list', '• List', 'insertUnorderedList'], ['Numbered list', '1. List', 'insertOrderedList'],
        ['Quote', 'Quote', 'formatBlock', 'blockquote'], ['Code block', 'Code', 'formatBlock', 'pre']
      ].map(function (b) {
        var btn = ui.button({ label: b[1], ariaLabel: b[0], variant: 'ghost', size: 'sm', onClick: function () { command(b[2], b[3]); } });
        btn.setAttribute('title', b[0]);
        btn.addEventListener('mousedown', function (e) { e.preventDefault(); }); // keep the selection in the editor
        return btn;
      }));
      richBar.classList.add('toolbar--tight');

      function setMode(mode) {
        state.mode = mode;
        store.write('markdown-edit.mode', mode);
        var isRich = mode === 'rich';
        if (isRich) fillRich();
        source.hidden = isRich;
        rich.hidden = !isRich;
        richBar.hidden = !isRich;
      }

      var mode = ui.segmented({
        label: 'Editor mode',
        options: [{ value: 'markdown', label: 'Markdown' }, { value: 'rich', label: 'Rich text' }],
        value: state.mode,
        onChange: setMode
      });

      function loadText(text) {
        state.text = text;
        source.value = text;
        save();
        preview();
        if (state.mode === 'rich') fillRich();
      }

      var editPanel = ui.panel({ title: 'Editor', fill: true, body: [richBar, source, rich], actions: mode.el });
      var viewPanel = ui.panel({ title: 'Preview', fill: true, body: view });
      container.appendChild(ui.toolbar([
        ui.copyButton(function () { return state.text; }, { label: 'Copy Markdown', variant: 'secondary' }),
        ui.copyButton(function () { return global.DOMPurify.sanitize(toHtml(state.text), CLEAN); }, { label: 'Copy HTML', variant: 'secondary' }),
        ui.fileButton({ label: 'Open .md', accept: '.md,.markdown,.txt,text/markdown,text/plain', size: 'sm', onText: loadText }),
        ui.button({ label: 'Save .md', icon: 'download', size: 'sm', onClick: function () {
          ui.download('notes.md', state.text, 'text/markdown;charset=utf-8');
        } }),
        ui.button({ label: 'Clear', variant: 'ghost', size: 'sm', onClick: function () { loadText(''); source.focus(); } }),
        h('span', { class: 'toolbar__spacer' }),
        meta
      ]));
      container.appendChild(h('div', { class: 'grid-2' }, [editPanel.el, viewPanel.el]));
      save();
      preview();
      setMode(state.mode);
      return function () { clearTimeout(timer); };
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
