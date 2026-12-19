/*
 * Markdown editor: write Markdown or switch to a rich text editor, with a live preview.
 * Markdown is the source of truth. marked renders it, DOMPurify cleans every bit of HTML
 * before it reaches the page, and Turndown turns rich text edits back into Markdown.
 * Remote images are not loaded (no external requests); they show as their alt text.
 * A second mode turns an indented Markdown list into a folder tree.
 */
(function (global) {
  'use strict';

  var SAMPLE = '# Notes\n\nWrite **Markdown** on the left, or switch to *Rich text*.\n\n' +
    '- Lists, [links](https://example.com) and `code`\n- [x] Task lists\n\n| Tool | Status |\n| --- | --- |\n| Toolbox | ok |\n\n' +
    '> [!TIP]\n> Everything stays in this browser.\n\nMath works too: $E = mc^2$, and footnotes as well.[^1]\n\n' +
    '```sql\nSELECT 1;\n```\n\n[^1]: Like this one.\n';
  /* class and id are filtered by a hook below: only the few that code fences, callouts, math and footnotes need survive. */
  var CLEAN = { FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select'], FORBID_ATTR: ['style'] };
  var LANG_CLASS = /^language-[\w+#.-]{1,30}$/;
  var KEEP_CLASS = /^(markdown-alert(-[a-z]+)?|md-math|footnotes|sr-only|tml-[\w-]+|octicon(-[\w-]+)?|mr-2|mathscr|mathcal)$/;
  var KEEP_ID = /^footnote-(ref-)?[\w-]{1,40}$/;
  var BLOCK_EXIT = 'PRE,BLOCKQUOTE,TABLE,HR,SECTION,.markdown-alert,div[data-md-math]';
  var CALLOUTS = ['note', 'tip', 'important', 'warning', 'caution'];

  function need(name, path) {
    if (!global[name]) throw new Error(name + ' (src/vendor/' + path + ') is not loaded');
    return global[name];
  }

  var hooked = false;
  function purify() {
    var DOMPurify = need('DOMPurify', 'dompurify');
    if (!hooked) {
      DOMPurify.addHook('uponSanitizeAttribute', function (node, data) {
        if (data.attrName === 'class') {
          var kept = String(data.attrValue).split(/\s+/).filter(function (name) {
            return node.nodeName === 'CODE' ? LANG_CLASS.test(name) : KEEP_CLASS.test(name);
          }).join(' ');
          data.attrValue = kept;
          data.keepAttr = !!kept;
        }
        if (data.attrName === 'id') data.keepAttr = KEEP_ID.test(data.attrValue);
      });
      hooked = true;
    }
    return DOMPurify;
  }

  /* Link targets typed into the editor: web, mail, phone, anchors and relative paths. A bare domain gets https://. */
  function safeUrl(value) {
    var url = String(value || '').trim();
    if (!url) return null;
    if (/^(https?:\/\/|mailto:|tel:|#|\/|\.{1,2}\/)/i.test(url)) return url;
    if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return null; // javascript:, data:, file: and friends
    if (/^[^\s\/]+\.[a-z]{2,}(\/|$)/i.test(url)) return 'https://' + url;
    return null;
  }

  /* Image sources: web URLs, relative paths and inline data images. */
  function safeImageUrl(value) {
    var url = String(value || '').trim();
    if (/^data:image\/(png|jpe?g|gif|webp|svg\+xml);/i.test(url)) return url;
    var link = safeUrl(url);
    return link && !/^(mailto:|tel:|#)/i.test(link) ? link : null;
  }

  /* Code block language as typed ("C#", " sql ") to the class marked and turndown use. */
  function langClass(lang) {
    var clean = String(lang || '').trim().toLowerCase().replace(/\s+/g, '-');
    return clean && LANG_CLASS.test('language-' + clean) ? 'language-' + clean : '';
  }

  function escapeHtml(text) {
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* LaTeX to MathML with Temml, wrapped so the editor can keep the source. Bad TeX shows as red source text. */
  function mathHtml(tex, display) {
    var body;
    try {
      body = global.temml ? global.temml.renderToString(tex, { displayMode: display, throwOnError: false }) : '<code>' + escapeHtml(tex) + '</code>';
    } catch (err) {
      body = '<code>' + escapeHtml(tex) + '</code>';
    }
    var tag = display ? 'div' : 'span';
    return '<' + tag + ' class="md-math" data-md-math="' + escapeHtml(tex) + '"' + (display ? ' data-display="true"' : '') + '>' + body + '</' + tag + '>';
  }

  /*
   * $inline$ and $$block$$ math, as on GitHub. An opening $ must not be followed by a space and a closing $
   * not preceded by one or followed by a digit, so "costs $5 and $10" stays text.
   */
  var MATH = {
    extensions: [{
      name: 'mathBlock', level: 'block',
      start: function (src) { var i = src.indexOf('$$'); return i < 0 ? undefined : i; },
      tokenizer: function (src) {
        var m = /^\$\$([\s\S]+?)\$\$[ \t]*(?:\n+|$)/.exec(src);
        if (m) return { type: 'mathBlock', raw: m[0], text: m[1].trim() };
      },
      renderer: function (token) { return mathHtml(token.text, true) + '\n'; }
    }, {
      name: 'mathInline', level: 'inline',
      start: function (src) { var i = src.indexOf('$'); return i < 0 ? undefined : i; },
      tokenizer: function (src) {
        var m = /^\$([^\s$](?:(?:\\\$|[^$\n])*?[^\s$\\])?)\$(?!\d)/.exec(src);
        if (m) return { type: 'mathInline', raw: m[0], text: m[1] };
      },
      renderer: function (token) { return mathHtml(token.text, false); }
    }]
  };

  var parser = null;
  /* Markdown to HTML text (not cleaned yet). GitHub flavour plus footnotes, callouts and math when their files are loaded. */
  function toHtml(markdown) {
    if (!parser) {
      var marked = need('marked', 'marked');
      parser = new marked.Marked({ gfm: true, breaks: false, async: false });
      if (global.markedFootnote) parser.use(global.markedFootnote());
      if (global.markedAlert) parser.use(global.markedAlert());
      parser.use(MATH);
    }
    return parser.parse(String(markdown));
  }

  var turndown = null;
  function toMarkdown(html) {
    if (!turndown) {
      var Service = need('TurndownService', 'turndown');
      turndown = new Service({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*', hr: '---' });
      if (global.turndownPluginGfm) turndown.use(global.turndownPluginGfm.gfm);
      /* "- item" instead of turndown's "-   item", and one space after a task box. */
      turndown.addRule('listItem', {
        filter: 'li',
        replacement: function (content, node) {
          var parent = node.parentNode;
          var index = Array.prototype.indexOf.call(parent.children, node);
          var prefix = parent.nodeName === 'OL' ? (Number(parent.getAttribute('start') || 1) + index) + '. ' : '- ';
          var indent = new Array(prefix.length + 1).join(' ');
          content = content.replace(/^\n+/, '').replace(/\s+$/, '').replace(/\n/gm, '\n' + indent).replace(/^(\[[ x]\])[\s\u200b]*/, '$1 ');
          return prefix + content + (node.nextSibling ? '\n' : '');
        }
      });
      /* The editor keeps empty paragraphs as places to type; they are not content. */
      turndown.addRule('emptyParagraph', {
        filter: function (node) { return node.nodeName === 'P' && !node.textContent.replace(/[\s\u200b]/g, '') && !node.querySelector('img, input'); },
        replacement: function () { return ''; }
      });
      turndown.addRule('math', {
        filter: function (node) { return node.nodeType === 1 && node.hasAttribute('data-md-math'); },
        replacement: function (content, node) {
          var tex = node.getAttribute('data-md-math');
          return node.hasAttribute('data-display') ? '\n\n$$\n' + tex + '\n$$\n\n' : '$' + tex + '$';
        }
      });
      turndown.addRule('footnoteRef', {
        filter: function (node) { return node.nodeName === 'SUP' && !!node.querySelector('a[data-footnote-ref]'); },
        replacement: function (content, node) { return '[^' + footnoteLabel(node.querySelector('a').getAttribute('href')) + ']'; }
      });
      turndown.addRule('footnotes', {
        filter: function (node) { return node.nodeName === 'SECTION' && node.hasAttribute('data-footnotes'); },
        replacement: function (content, node) {
          var notes = Array.prototype.map.call(node.querySelectorAll('li'), function (li) {
            var copy = li.cloneNode(true);
            Array.prototype.forEach.call(copy.querySelectorAll('a[data-footnote-backref]'), function (a) { a.remove(); });
            var text = turndown.turndown(copy.innerHTML).replace(/\u200b/g, '').trim();
            return '[^' + footnoteLabel(li.id) + ']: ' + text.replace(/\n/g, '\n    ');
          });
          return notes.length ? '\n\n' + notes.join('\n') + '\n\n' : '';
        }
      });
      /* GitHub callout: > [!NOTE] then the quoted text. The title line is generated, so it is dropped. */
      turndown.addRule('callout', {
        filter: function (node) { return node.nodeName === 'DIV' && node.classList.contains('markdown-alert'); },
        replacement: function (content, node) {
          var copy = node.cloneNode(true);
          Array.prototype.forEach.call(copy.querySelectorAll('.markdown-alert-title'), function (t) { t.remove(); });
          var text = turndown.turndown(copy.innerHTML).replace(/\u200b/g, '').trim();
          var lines = ['[!' + calloutType(node).toUpperCase() + ']'].concat(text ? text.split('\n') : []);
          return '\n\n' + lines.map(function (line) { return line ? '> ' + line : '>'; }).join('\n') + '\n\n';
        }
      });
      /* Remote images are shown as a note; keep them as Markdown images when converting back. */
      turndown.addRule('remoteImage', {
        filter: function (node) { return node.nodeName === 'SPAN' && node.hasAttribute('data-md-src'); },
        replacement: function (content, node) {
          return '![' + (node.getAttribute('data-md-alt') || '') + '](' + node.getAttribute('data-md-src') + ')';
        }
      });
    }
    // \u200b marks where the caret left inline code in the editor; it is not text.
    var markdown = turndown.turndown(html).replace(/\u200b/g, '').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
    return markdown ? markdown + '\n' : '';
  }

  /* First heading, else the first line: used for file names and the document title. */
  function documentTitle(markdown) {
    var m = /^#{1,6}[ \t]+(.+?)[ \t#]*$/m.exec(markdown) || /^\s*(\S.*)$/m.exec(markdown);
    return m ? m[1].replace(/\[\^[^\]]*\]/g, '').replace(/[*_`~\[\]]/g, '').trim().slice(0, 80) || 'Notes' : 'Notes';
  }

  function slug(text) {
    return String(text).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  }

  /* Styles for the saved .html file, so it reads well on its own without this app. */
  var EXPORT_CSS = [
    'body{max-width:760px;margin:40px auto;padding:0 20px;font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1f2328}',
    'h1,h2,h3,h4,h5,h6{line-height:1.25;margin:1.4em 0 .5em}h2{border-bottom:1px solid #d1d9e0;padding-bottom:.2em}',
    'a{color:#0969da}code{font:.9em ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:#f2f4f7;padding:.1em .35em;border-radius:4px}',
    'pre{background:#f2f4f7;padding:12px 16px;border-radius:6px;overflow:auto}pre code{background:none;padding:0}',
    'blockquote{margin:0 0 1em;padding:0 1em;border-left:3px solid #d1d9e0;color:#59636e}',
    'table{border-collapse:collapse}th,td{border:1px solid #d1d9e0;padding:4px 12px;text-align:left}th{background:#f6f8fa}',
    'hr{border:0;border-top:1px solid #d1d9e0;margin:1.5em 0}img{max-width:100%}li>input[type=checkbox]{margin:0 .4em 0 -1.4em}li:has(>input[type=checkbox]){list-style:none}',
    '.markdown-alert{margin:0 0 1em;padding:.5em 1em;border-left:4px solid #0969da}.markdown-alert>:last-child{margin-bottom:0}',
    '.markdown-alert-title{display:flex;align-items:center;gap:.5em;font-weight:600;margin:0 0 .3em}.markdown-alert-title svg{fill:currentColor}',
    '.markdown-alert-note{border-color:#0969da}.markdown-alert-note .markdown-alert-title{color:#0969da}',
    '.markdown-alert-tip{border-color:#1a7f37}.markdown-alert-tip .markdown-alert-title{color:#1a7f37}',
    '.markdown-alert-important{border-color:#8250df}.markdown-alert-important .markdown-alert-title{color:#8250df}',
    '.markdown-alert-warning{border-color:#9a6700}.markdown-alert-warning .markdown-alert-title{color:#9a6700}',
    '.markdown-alert-caution{border-color:#cf222e}.markdown-alert-caution .markdown-alert-title{color:#cf222e}',
    '.footnotes{margin-top:2em;padding-top:.5em;border-top:1px solid #d1d9e0;font-size:.9em}',
    '.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}',
    'math{font-family:"Cambria Math","STIX Two Math","Latin Modern Math",math}math.tml-display{display:block;margin:1em 0}'
  ].join('\n');

  /* Standalone HTML file: same cleaned HTML as the preview, with remote images kept as real images. */
  function htmlDocument(markdown) {
    var body = purify().sanitize(toHtml(markdown), CLEAN);
    return '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
      '<title>' + escapeHtml(documentTitle(markdown)) + '</title>\n<style>\n' + EXPORT_CSS + '\n</style>\n</head>\n<body>\n<article>\n' + body + '\n</article>\n</body>\n</html>\n';
  }

  function footnoteLabel(value) {
    return String(value || '').replace(/^#?footnote-(ref-)?/, '') || '1';
  }

  function calloutType(node) {
    var m = /markdown-alert-([a-z]+)/.exec(node.className);
    return m && CALLOUTS.indexOf(m[1]) >= 0 ? m[1] : 'note';
  }

  function isLocalSrc(src) {
    return /^(data:image\/|blob:)/i.test(src || '');
  }

  /* Cleaned DOM fragment ready to append: links open in a new tab, remote images become text. */
  function safeFragment(html) {
    var frag = purify().sanitize(html, Object.assign({ RETURN_DOM_FRAGMENT: true }, CLEAN));
    Array.prototype.forEach.call(frag.querySelectorAll('a[href]'), function (a) {
      if (a.getAttribute('href').charAt(0) === '#') return; // footnote jumps stay on the page
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    });
    // Generated parts are edited through the toolbar, not by typing into them.
    Array.prototype.forEach.call(frag.querySelectorAll('[data-md-math], .markdown-alert-title, a[data-footnote-ref]'), function (node) {
      (node.nodeName === 'A' ? node.parentNode : node).setAttribute('contenteditable', 'false');
    });
    Array.prototype.forEach.call(frag.querySelectorAll('img'), function (img) {
      if (isLocalSrc(img.getAttribute('src'))) return;
      img.replaceWith(imageNote(img.getAttribute('src') || '', img.getAttribute('alt') || ''));
    });
    return frag;
  }

  function imageNote(src, alt) {
    var note = document.createElement('span');
    note.className = 'md-image-note';
    note.textContent = '[image: ' + (alt || src) + ']';
    note.setAttribute('data-md-src', src);
    note.setAttribute('data-md-alt', alt);
    note.setAttribute('contenteditable', 'false');
    return note;
  }

  /*
   * contenteditable editor with a Markdown-shaped toolbar. Browsers give no way out of a code block,
   * quote or table at the end of the text, so this keeps an empty paragraph after them and handles
   * Enter itself there. Code blocks hold plain "\n" text (not <br>), so turndown keeps the line breaks.
   */
  function createRichEditor(ui, onChange) {
    var h = ui.h;
    var el = h('div', { class: 'rich-editor md-body', contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Rich text', spellcheck: 'true' });
    var saved = null;
    var buttons = {};

    function selection() { return document.getSelection(); }
    function range() {
      var sel = selection();
      return sel && sel.rangeCount && el.contains(sel.anchorNode) ? sel.getRangeAt(0) : null;
    }
    function nodeAtCaret() { var r = range(); return r && r.startContainer; }
    function closest(node, selector) {
      var target = node && (node.nodeType === 1 ? node : node.parentElement);
      target = target && target.closest(selector);
      return target && target !== el && el.contains(target) ? target : null;
    }
    function topBlock(node) {
      while (node && node.parentNode && node.parentNode !== el) node = node.parentNode;
      return node && node.parentNode === el ? node : null;
    }
    function caretTo(node, atEnd) {
      var r = document.createRange();
      r.selectNodeContents(node);
      r.collapse(!atEnd);
      var sel = selection();
      sel.removeAllRanges();
      sel.addRange(r);
    }
    function caretAt(node, offset) {
      var r = document.createRange();
      r.setStart(node, offset);
      r.collapse(true);
      selection().removeAllRanges();
      selection().addRange(r);
    }
    function emptyParagraph() { return h('p', {}, h('br')); }
    function isBlank(node) { return !node.textContent.replace(/[\s\u200b]/g, ''); }
    function changed() { tidy(); onChange(); refresh(); }

    /* Text before and after the caret inside one element. */
    function around(block) {
      var r = range();
      var before = document.createRange();
      before.selectNodeContents(block);
      before.setEnd(r.startContainer, r.startOffset);
      var after = document.createRange();
      after.selectNodeContents(block);
      after.setStart(r.endContainer, r.endOffset);
      return { before: before.toString(), after: after.toString() };
    }

    function codeOf(pre) {
      var code = pre.querySelector('code');
      if (!code) {
        code = h('code');
        while (pre.firstChild) code.appendChild(pre.firstChild);
        pre.appendChild(code);
      }
      return code;
    }

    /* Keeps the DOM in the shape the converter expects, and leaves a line to type in after the last block. */
    function tidy() {
      Array.prototype.forEach.call(el.querySelectorAll('pre'), function (pre) {
        var code = codeOf(pre);
        Array.prototype.forEach.call(code.querySelectorAll('br'), function (br) { br.replaceWith('\n'); });
        // A trailing newline is never drawn, so it keeps the caret's last line visible.
        if (!/\n$/.test(code.textContent)) code.appendChild(document.createTextNode('\n'));
      });
      Array.prototype.forEach.call(el.querySelectorAll('input[type="checkbox"]'), function (box) { box.removeAttribute('disabled'); });
      // Chrome sometimes wraps a new list or table in the paragraph it came from; lift it out.
      var r = range(), caret = r && [r.startContainer, r.startOffset, r.endContainer, r.endOffset];
      var lifted = false;
      Array.prototype.forEach.call(el.querySelectorAll(':scope > p, :scope > div'), function (wrap) {
        if (!wrap.querySelector(':scope > ul, :scope > ol, :scope > table, :scope > pre, :scope > blockquote')) return;
        while (wrap.firstChild) wrap.before(wrap.firstChild);
        wrap.remove();
        lifted = true;
      });
      // Footnotes stay at the end, below anything added later.
      var notes = el.querySelector(':scope > section[data-footnotes]');
      var after = notes && notes.nextElementSibling;
      if (after && (after.nextElementSibling || !isBlank(after))) { el.appendChild(notes); lifted = true; }
      // Moving nodes drops the selection; put the caret back where it was.
      if (lifted && caret && el.contains(caret[0]) && el.contains(caret[2])) {
        var back = document.createRange();
        back.setStart(caret[0], caret[1]);
        back.setEnd(caret[2], caret[3]);
        selection().removeAllRanges();
        selection().addRange(back);
      }
      var last = el.lastElementChild;
      if (!last || last.matches(BLOCK_EXIT)) el.appendChild(emptyParagraph());
    }

    function exitAfter(block) {
      var next = block.nextElementSibling;
      var p = next && next.nodeName === 'P' && !next.textContent.trim() ? next : emptyParagraph();
      if (p !== next) block.after(p);
      caretTo(p, false);
      changed();
    }
    function exitBefore(block) {
      var p = emptyParagraph();
      block.before(p);
      caretTo(p, false);
      changed();
    }

    function insertNewline() {
      var r = range();
      r.deleteContents();
      var text = document.createTextNode('\n');
      r.insertNode(text);
      caretAt(text, 1);
      changed();
    }

    /* Enter on an empty last line leaves a quote: the line is either empty markup or ends in <br>. */
    function onEmptyLastLine(block) {
      var text = around(block);
      if (text.after.trim() !== '') return false;
      if (text.before === '' || /\n$/.test(text.before)) return true;
      var r = range();
      var node = r.startContainer;
      if (node !== block && node.nodeType === 1 && node.textContent === '') return true;
      var prev = node.nodeType === 1 ? node.childNodes[r.startOffset - 1] : (r.startOffset === 0 ? node.previousSibling : null);
      return !!prev && prev.nodeName === 'BR';
    }

    function dropTrailingEmptyLine(block) {
      var last = block.lastChild;
      while (last && (last.nodeName === 'BR' || !last.textContent.trim())) {
        block.removeChild(last);
        last = block.lastChild;
      }
    }

    function cellMove(cell, step) {
      var cells = Array.prototype.slice.call(closest(cell, 'table').querySelectorAll('th, td'));
      var next = cells[cells.indexOf(cell) + step];
      if (!next && step > 0) { addRow(); next = closest(cell, 'table').querySelector('tr:last-child > *'); }
      if (next) selectContents(next);
    }
    function selectContents(node) {
      var r = document.createRange();
      r.selectNodeContents(node);
      selection().removeAllRanges();
      selection().addRange(r);
    }

    el.addEventListener('keydown', function (e) {
      var node = nodeAtCaret();
      if (!node) return;
      var mod = e.ctrlKey || e.metaKey;
      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); openLink(); return; }
      var pre = closest(node, 'pre');
      var quote = closest(node, 'blockquote, .markdown-alert');
      var cell = closest(node, 'th, td');
      var task = closest(node, 'li');
      if (task && !task.querySelector(':scope > input[type="checkbox"]')) task = null;

      if (e.key === 'Enter' && mod) {
        var block = topBlock(node);
        if (block) { e.preventDefault(); exitAfter(block); }
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey && !e.altKey) {
        if (pre) {
          e.preventDefault();
          var text = around(codeOf(pre));
          if (text.after === '' && /\n$/.test(text.before)) {
            // Caret sits after the hidden last newline; step back in front of it.
            var tail = codeOf(pre).lastChild;
            if (tail && tail.nodeType === 3) { caretAt(tail, tail.length - 1); text = around(codeOf(pre)); }
          }
          if (/\n$/.test(text.before) && /^\n?$/.test(text.after)) {
            var code = codeOf(pre);
            code.textContent = text.before;
            exitAfter(pre);
          } else {
            insertNewline();
          }
        } else if (cell) {
          e.preventDefault();
          var row = cell.parentNode, index = Array.prototype.indexOf.call(row.children, cell);
          var below = row.nextElementSibling || (row.parentNode.nodeName === 'THEAD' && closest(row, 'table').querySelector('tbody tr'));
          if (!below) { addRow(); below = closest(cell, 'table').querySelector('tr:last-child'); }
          caretTo(below.children[index] || below.lastElementChild, true);
        } else if (quote && onEmptyLastLine(quote)) {
          e.preventDefault();
          dropTrailingEmptyLine(quote);
          if (!quote.textContent.trim() || !quote.querySelector(':scope > :not(.markdown-alert-title)')) quote.replaceWith(emptyParagraph()); else exitAfter(quote);
          changed();
        } else if (task && isBlank(task)) {
          // Empty task item: leave the list, like Enter on an empty bullet.
          e.preventDefault();
          var list = task.parentNode;
          task.remove();
          if (!list.children.length) list.replaceWith(emptyParagraph()); else exitAfter(list);
          changed();
        } else if (task) {
          // Split the item here and give the new one a box too.
          e.preventDefault();
          var r = range();
          r.deleteContents();
          var rest = document.createRange();
          rest.setStart(r.startContainer, r.startOffset);
          rest.setEnd(task, task.childNodes.length);
          var li = h('li', {}, rest.extractContents());
          task.after(li);
          addBox(li, true);
          changed();
        }
        return;
      }
      if (e.key === 'Tab' && cell) { e.preventDefault(); cellMove(cell, e.shiftKey ? -1 : 1); return; }
      // ArrowUp at the very start of a first code block, quote or table makes room above it.
      if ((e.key === 'ArrowUp' || e.key === 'ArrowLeft') && !e.shiftKey) {
        var first = topBlock(node);
        if (first && first === el.firstElementChild && first.matches(BLOCK_EXIT) && around(first).before === '') { e.preventDefault(); exitBefore(first); }
        return;
      }
      // ArrowRight at the end of inline code that ends its line: step out of the code.
      if (e.key === 'ArrowRight' && !e.shiftKey) {
        var inline = !pre && closest(node, 'code');
        if (inline && around(inline).after === '' && !(inline.nextSibling && inline.nextSibling.textContent)) {
          e.preventDefault();
          var space = document.createTextNode('\u200b');
          inline.after(space);
          caretAt(space, 1);
        }
      }
    });

    /* Task boxes: browsers do not toggle checkboxes inside editable text, so do it here. */
    el.addEventListener('mousedown', function (e) {
      if (e.target.matches && e.target.matches('li > input[type="checkbox"]')) e.preventDefault();
    });
    el.addEventListener('click', function (e) {
      var math = e.target.closest && e.target.closest('[data-md-math]');
      if (math && el.contains(math)) { editMath(math); return; }
      var box = e.target;
      if (!box.matches || !box.matches('li > input[type="checkbox"]')) return;
      e.preventDefault();
      if (box.hasAttribute('checked')) box.removeAttribute('checked'); else box.setAttribute('checked', '');
      box.checked = box.hasAttribute('checked');
      changed();
    });

    el.addEventListener('input', function () { tidy(); onChange(); });
    /* Pasted web pages bring styles and scripts: keep only clean structure. */
    el.addEventListener('paste', function (e) {
      var data = e.clipboardData;
      if (!data) return;
      var html = data.getData('text/html');
      if (closest(nodeAtCaret(), 'pre') || !html) {
        // Inside code, or plain text: insert text only.
        e.preventDefault();
        var text = data.getData('text/plain');
        if (closest(nodeAtCaret(), 'pre')) { var r = range(); r.deleteContents(); var t = document.createTextNode(text); r.insertNode(t); caretAt(t, t.length); changed(); }
        else document.execCommand('insertText', false, text);
        return;
      }
      e.preventDefault();
      document.execCommand('insertHTML', false, purify().sanitize(html, CLEAN));
    });

    function remember() { var r = range(); if (r) saved = r.cloneRange(); }
    /* Toolbar buttons keep the selection; the block select and the link form take it away, so put it back. */
    function restore() {
      var current = range();
      if (document.activeElement !== el) el.focus();
      var r = current || (saved && el.contains(saved.startContainer) ? saved : null);
      if (r) { selection().removeAllRanges(); selection().addRange(r); }
    }
    ['keyup', 'mouseup', 'input'].forEach(function (type) { el.addEventListener(type, remember); });
    // Enter makes <p>, not Chrome's default <div>.
    el.addEventListener('focus', function () { try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (err) { /* older browsers */ } });
    function exec(name, value) {
      restore();
      document.execCommand(name, false, value || null);
      changed();
    }

    function setBlock(tag) {
      restore();
      var pre = closest(nodeAtCaret(), 'pre');
      if (pre) { codeToParagraphs(pre); restore(); }
      document.execCommand('formatBlock', false, '<' + tag + '>');
      changed();
    }

    function codeToParagraphs(pre) {
      var lines = codeOf(pre).textContent.replace(/\n$/, '').split('\n');
      var paragraphs = lines.map(function (line) { return line ? h('p', {}, line) : emptyParagraph(); });
      paragraphs.forEach(function (p) { pre.before(p); });
      pre.remove();
      caretTo(paragraphs[0], true);
      saved = range() && range().cloneRange();
    }

    /* Selected top-level blocks become one code block; a code block becomes paragraphs again. */
    function toggleCodeBlock() {
      restore();
      var r = range();
      if (!r) return;
      var pre = closest(r.startContainer, 'pre');
      if (pre) { codeToParagraphs(pre); changed(); return; }
      var first = topBlock(r.startContainer), last = topBlock(r.endContainer) || first;
      var block = h('pre', {}, h('code'));
      if (!first) { el.appendChild(block); } else {
        var lines = [], node = first;
        while (node) {
          lines.push(node.innerText.replace(/\n$/, ''));
          if (node === last) break;
          node = node.nextElementSibling;
        }
        first.before(block);
        for (node = first; node;) { var next = node === last ? null : node.nextElementSibling; node.remove(); node = next; }
        block.firstChild.textContent = lines.join('\n').replace(/^\n+$/, '');
      }
      var code = block.firstChild;
      code.textContent += '\n';
      caretAt(code.firstChild, code.firstChild.length - 1);
      changed();
    }

    function toggleQuote() {
      restore();
      var quote = closest(nodeAtCaret(), 'blockquote');
      if (!quote) { document.execCommand('formatBlock', false, '<blockquote>'); changed(); return; }
      var parts = [], loose = [];
      function flush() { if (loose.length) { parts.push(h('p', {}, loose)); loose = []; } }
      Array.prototype.slice.call(quote.childNodes).forEach(function (child) {
        if (child.nodeType === 1 && /^(P|DIV|H[1-6]|UL|OL|PRE|TABLE)$/.test(child.nodeName)) { flush(); parts.push(child); }
        else if (child.nodeName === 'BR') flush();
        else loose.push(child);
      });
      flush();
      parts.forEach(function (part) { quote.before(part); });
      quote.remove();
      if (parts[0]) caretTo(parts[0], true);
      changed();
    }

    function calloutTitle(type) {
      return h('p', { class: 'markdown-alert-title', contenteditable: 'false' }, type.charAt(0).toUpperCase() + type.slice(1));
    }

    /* Callout (GitHub alert): wraps the current block, or turns an existing one back into paragraphs. */
    function toggleCallout() {
      restore();
      var node = nodeAtCaret();
      var box = closest(node, '.markdown-alert');
      if (box) {
        var parts = Array.prototype.filter.call(box.children, function (c) { return !c.classList.contains('markdown-alert-title'); });
        parts.forEach(function (part) { box.before(part); });
        box.remove();
        if (parts[0]) caretTo(parts[0], true);
        changed();
        return;
      }
      var block = topBlock(node);
      var fresh = h('div', { class: 'markdown-alert markdown-alert-note' }, calloutTitle('note'));
      if (block && block.nodeName === 'P') { block.before(fresh); fresh.appendChild(block); caretTo(block, true); }
      else { var p = emptyParagraph(); fresh.appendChild(p); insertBlock(fresh); caretTo(p, false); }
      changed();
    }

    function setCalloutType(type) {
      restore();
      var box = closest(nodeAtCaret(), '.markdown-alert');
      if (!box) return;
      CALLOUTS.forEach(function (t) { box.classList.remove('markdown-alert-' + t); });
      box.classList.add('markdown-alert-' + type);
      var title = box.querySelector('.markdown-alert-title');
      if (title) title.replaceWith(calloutTitle(type)); else box.insertBefore(calloutTitle(type), box.firstChild);
      changed();
    }

    /* Footnote: a numbered mark at the caret plus an entry in the notes list at the end, ready to type in. */
    function insertFootnote() {
      restore();
      var r = range();
      if (!r) return;
      var notes = el.querySelector(':scope > section[data-footnotes]');
      if (!notes) {
        notes = h('section', { class: 'footnotes', 'data-footnotes': '' }, [h('h2', { class: 'sr-only', contenteditable: 'false' }, 'Footnotes'), h('ol')]);
      }
      var used = Array.prototype.map.call(el.querySelectorAll('[id^="footnote-"], a[data-footnote-ref]'), function (n) {
        return footnoteLabel(n.id || n.getAttribute('href'));
      });
      var label = 1;
      while (used.indexOf(String(label)) >= 0) label += 1;
      var mark = h('sup', { contenteditable: 'false' }, h('a', { id: 'footnote-ref-' + label, href: '#footnote-' + label, 'data-footnote-ref': '' }, String(label)));
      r.collapse(false);
      r.insertNode(mark);
      if (!notes.parentNode) el.appendChild(notes);
      var text = h('p', {}, h('br'));
      notes.querySelector('ol').appendChild(h('li', { id: 'footnote-' + label }, text));
      tidy();
      caretTo(text, false);
      text.scrollIntoView({ block: 'nearest' });
      changed();
    }

    function toggleInlineCode() {
      restore();
      var r = range();
      if (!r) return;
      var code = !closest(r.startContainer, 'pre') && closest(r.startContainer, 'code');
      if (code) {
        var text = document.createTextNode(code.textContent);
        code.replaceWith(text);
        caretAt(text, text.length);
      } else {
        var inner = r.toString() || 'code';
        var el2 = h('code', {}, inner);
        r.deleteContents();
        r.insertNode(el2);
        selectContents(el2);
      }
      changed();
    }

    function toggleTask() {
      restore();
      var li = closest(nodeAtCaret(), 'li');
      if (!li) { document.execCommand('insertUnorderedList'); li = closest(nodeAtCaret(), 'li'); }
      if (!li) return;
      var box = li.querySelector(':scope > input[type="checkbox"]');
      if (box) box.remove(); else addBox(li, !li.textContent.trim());
      changed();
    }

    /* Box first, then a zero-width space so the caret has a place after the box (dropped on save). */
    function addBox(li, moveCaret) {
      var gap = document.createTextNode(/^\s/.test(li.textContent) ? '' : '\u200b');
      li.insertBefore(gap, li.firstChild);
      li.insertBefore(h('input', { type: 'checkbox' }), gap);
      if (moveCaret) caretAt(gap, gap.length);
    }

    function insertBlock(block) {
      restore();
      var at = topBlock(nodeAtCaret());
      if (at && at.nodeName === 'P' && !at.textContent.trim()) at.replaceWith(block);
      else if (at) at.after(block);
      else el.appendChild(block);
      tidy();
      return block;
    }

    function insertTable() {
      var cols = [1, 2, 3];
      var table = h('table', {}, [
        h('thead', {}, h('tr', {}, cols.map(function (n) { return h('th', {}, 'Column ' + n); }))),
        h('tbody', {}, h('tr', {}, cols.map(function () { return h('td', {}, h('br')); })))
      ]);
      insertBlock(table);
      selectContents(table.querySelector('th'));
      changed();
    }

    function currentCell() { restore(); return closest(nodeAtCaret(), 'th, td'); }
    function addRow() {
      var cell = closest(nodeAtCaret(), 'th, td') || currentCell();
      if (!cell) return;
      var table = closest(cell, 'table'), row = cell.parentNode;
      var width = table.querySelector('tr').children.length;
      var fresh = h('tr', {}, Array.apply(null, Array(width)).map(function () { return h('td', {}, h('br')); }));
      if (row.parentNode.nodeName === 'THEAD') {
        var body = table.querySelector('tbody') || table.appendChild(h('tbody'));
        body.insertBefore(fresh, body.firstChild);
      } else row.after(fresh);
      caretTo(fresh.children[Array.prototype.indexOf.call(row.children, cell)] || fresh.firstChild, false);
      changed();
    }
    function addColumn() {
      var cell = currentCell();
      if (!cell) return;
      var index = Array.prototype.indexOf.call(cell.parentNode.children, cell);
      Array.prototype.forEach.call(closest(cell, 'table').querySelectorAll('tr'), function (tr) {
        var isHead = tr.parentNode.nodeName === 'THEAD';
        var fresh = h(isHead ? 'th' : 'td', {}, isHead ? 'Column' : h('br'));
        var ref = tr.children[index];
        if (ref) ref.after(fresh); else tr.appendChild(fresh);
      });
      changed();
    }
    function deleteRow() {
      var cell = currentCell();
      if (!cell) return;
      var table = closest(cell, 'table'), row = cell.parentNode;
      // Markdown tables need a header row; deleting it removes the table.
      if (row.parentNode.nodeName === 'THEAD' || table.querySelectorAll('tr').length < 2) { removeTable(table); return; }
      var next = row.nextElementSibling || row.previousElementSibling || table.querySelector('tr');
      row.remove();
      caretTo(next.firstElementChild, true);
      changed();
    }
    function deleteColumn() {
      var cell = currentCell();
      if (!cell) return;
      var table = closest(cell, 'table');
      var index = Array.prototype.indexOf.call(cell.parentNode.children, cell);
      if (cell.parentNode.children.length < 2) { removeTable(table); return; }
      Array.prototype.forEach.call(table.querySelectorAll('tr'), function (tr) { if (tr.children[index]) tr.children[index].remove(); });
      caretTo(table.querySelector('tr').children[Math.max(0, index - 1)], true);
      changed();
    }
    function removeTable(table) {
      var p = emptyParagraph();
      table.replaceWith(p);
      caretTo(p, false);
      changed();
    }

    /* Link and image use an inline form instead of prompt(), which some browsers block. */
    var form = { kind: null };
    var urlInput = h('input', { class: 'input', type: 'url', placeholder: 'https://', 'aria-label': 'Link address', spellcheck: 'false' });
    var altInput = h('input', { class: 'input', type: 'text', placeholder: 'Description (alt text)', 'aria-label': 'Image description' });
    var mathInput = h('input', { class: 'input', type: 'text', placeholder: 'LaTeX, e.g. \\frac{a}{b}', 'aria-label': 'Math (LaTeX)', spellcheck: 'false' });
    var mathMode = h('select', { class: 'input select', 'aria-label': 'Math layout' }, [h('option', { value: 'inline' }, 'In the line'), h('option', { value: 'block' }, 'Own line')]);
    var formNote = h('span', { class: 'muted' });
    var removeLink = ui.button({ label: 'Remove link', variant: 'ghost', size: 'sm', onClick: function () { closeForm(); exec('unlink'); } });
    var formRow = h('div', { class: 'toolbar toolbar--tight rich-context', hidden: true }, [
      urlInput, altInput, mathInput, mathMode,
      ui.button({ label: 'Apply', variant: 'primary', size: 'sm', onClick: applyForm }),
      removeLink,
      ui.button({ label: 'Cancel', variant: 'ghost', size: 'sm', onClick: function () { closeForm(); restore(); } }),
      formNote
    ]);
    [urlInput, altInput, mathInput].forEach(function (input) {
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); applyForm(); }
        if (e.key === 'Escape') { e.preventDefault(); closeForm(); restore(); }
      });
    });

    function openForm(kind, math) {
      if (!math) remember();
      form.kind = kind;
      form.math = math || null;
      var isMath = kind === 'math';
      urlInput.hidden = isMath;
      mathInput.hidden = !isMath;
      mathMode.hidden = !isMath;
      if (isMath) {
        mathInput.value = math ? math.getAttribute('data-md-math') : (saved ? saved.toString() : '');
        mathMode.value = math && math.hasAttribute('data-display') ? 'block' : 'inline';
        altInput.hidden = true;
        removeLink.hidden = true;
        formNote.textContent = 'LaTeX syntax. In Markdown: $x^2$ in the line, $$ ... $$ on its own line.';
        formRow.hidden = false;
        mathInput.focus();
        return;
      }
      var link = closest(nodeAtCaret(), 'a');
      urlInput.value = kind === 'link' && link ? link.getAttribute('href') : '';
      urlInput.setAttribute('aria-label', kind === 'link' ? 'Link address' : 'Image address');
      altInput.value = kind === 'image' && saved ? saved.toString() : '';
      altInput.hidden = kind !== 'image';
      removeLink.hidden = !(kind === 'link' && link);
      formNote.textContent = kind === 'image' ? 'Images from the web are not loaded here (privacy); they stay in the Markdown.' : '';
      formRow.hidden = false;
      urlInput.focus();
    }
    function openLink() { openForm('link'); }
    function closeForm() { formRow.hidden = true; form.kind = null; }

    function editMath(math) {
      var r = document.createRange();
      r.selectNode(math);
      saved = r;
      openForm('math', math);
    }

    function applyMath() {
      var tex = mathInput.value.trim();
      if (!tex) { formNote.textContent = 'Type a formula first, for example a^2 + b^2 = c^2.'; mathInput.focus(); return; }
      var display = mathMode.value === 'block';
      var node = safeFragment(mathHtml(tex, display)).firstChild;
      var old = form.math && el.contains(form.math) ? form.math : null;
      closeForm();
      if (old && (!display || old.hasAttribute('data-display'))) {
        old.replaceWith(node);
      } else if (display) {
        if (old) { caretTo(topBlock(old), true); saved = range() && range().cloneRange(); old.remove(); }
        insertBlock(node);
      } else {
        restore();
        if (old) old.remove();
        var r = range();
        if (!r) return;
        r.deleteContents();
        r.insertNode(node);
      }
      var after = document.createTextNode(display ? '' : '\u200b');
      if (!display) { node.after(after); caretAt(after, after.length); } else if (node.nextElementSibling) caretTo(node.nextElementSibling, false);
      changed();
    }

    function applyForm() {
      if (form.kind === 'math') { applyMath(); return; }
      var isImage = form.kind === 'image';
      var url = isImage ? safeImageUrl(urlInput.value) : safeUrl(urlInput.value);
      if (!url) { formNote.textContent = 'Enter a web address (https://...), mailto: or a relative path.'; urlInput.focus(); return; }
      closeForm();
      restore();
      var r = range();
      if (isImage) {
        var image = isLocalSrc(url) ? h('img', { src: url, alt: altInput.value }) : imageNote(url, altInput.value.trim());
        if (r) { r.deleteContents(); r.insertNode(image); caretAt(image.parentNode, Array.prototype.indexOf.call(image.parentNode.childNodes, image) + 1); } else el.appendChild(image);
        changed();
        return;
      }
      var link = closest(nodeAtCaret(), 'a');
      if (link) link.setAttribute('href', url);
      else if (r && !r.collapsed) document.execCommand('createLink', false, url);
      else if (r) { var a = h('a', { href: url }, url); r.insertNode(a); caretAt(a.parentNode, Array.prototype.indexOf.call(a.parentNode.childNodes, a) + 1); }
      changed();
    }

    function tool(name, opts) {
      var btn = ui.iconButton({ label: opts.label, title: opts.title, icon: opts.icon, text: opts.text, textClass: opts.textClass, size: 'sm', toggle: opts.toggle, onClick: opts.run });
      btn.classList.add('icon-btn--flat');
      btn.addEventListener('mousedown', function (e) { e.preventDefault(); }); // keep the selection in the editor
      buttons[name] = btn;
      return btn;
    }
    function sep() { return h('span', { class: 'toolbar__sep', 'aria-hidden': 'true' }); }

    var blockSelect = h('select', { class: 'input select', 'aria-label': 'Block type', title: 'Block type' },
      [['p', 'Paragraph'], ['h1', 'Heading 1'], ['h2', 'Heading 2'], ['h3', 'Heading 3'], ['h4', 'Heading 4'], ['h5', 'Heading 5'], ['h6', 'Heading 6']]
        .map(function (o) { return h('option', { value: o[0] }, o[1]); }));
    blockSelect.addEventListener('mousedown', remember);
    blockSelect.addEventListener('focus', remember);
    blockSelect.addEventListener('change', function () { setBlock(blockSelect.value); });

    var bar = h('div', { class: 'toolbar toolbar--tight rich-bar', role: 'toolbar', 'aria-label': 'Formatting' }, [
      blockSelect, sep(),
      tool('bold', { label: 'Bold', title: 'Bold (Ctrl+B)', text: 'B', textClass: 'icon-btn__text--b', toggle: true, run: function () { exec('bold'); } }),
      tool('italic', { label: 'Italic', title: 'Italic (Ctrl+I)', text: 'I', textClass: 'icon-btn__text--i', toggle: true, run: function () { exec('italic'); } }),
      tool('strike', { label: 'Strikethrough', text: 'S', textClass: 'icon-btn__text--s', toggle: true, run: function () { exec('strikeThrough'); } }),
      tool('code', { label: 'Inline code', icon: 'code', toggle: true, run: toggleInlineCode }),
      tool('link', { label: 'Link', title: 'Link (Ctrl+K)', icon: 'link', toggle: true, run: openLink }),
      tool('image', { label: 'Image by address', icon: 'image', run: function () { openForm('image'); } }),
      sep(),
      tool('ul', { label: 'Bullet list', icon: 'list', toggle: true, run: function () { exec('insertUnorderedList'); } }),
      tool('ol', { label: 'Numbered list', icon: 'list-ordered', toggle: true, run: function () { exec('insertOrderedList'); } }),
      tool('task', { label: 'Task list', icon: 'list-todo', toggle: true, run: toggleTask }),
      tool('quote', { label: 'Quote', icon: 'text-quote', toggle: true, run: toggleQuote }),
      tool('callout', { label: 'Callout (note, tip, warning)', icon: 'info', toggle: true, run: toggleCallout }),
      tool('pre', { label: 'Code block', icon: 'square-code', toggle: true, run: toggleCodeBlock }),
      tool('table', { label: 'Table', icon: 'table', run: insertTable }),
      tool('hr', { label: 'Horizontal rule', icon: 'separator-horizontal', run: function () { exec('insertHorizontalRule'); } }),
      tool('math', { label: 'Math formula (LaTeX)', icon: 'sigma', run: function () { openForm('math'); } }),
      tool('footnote', { label: 'Footnote', icon: 'superscript', run: insertFootnote }),
      sep(),
      tool('clear', { label: 'Clear formatting', icon: 'remove-formatting', run: function () { exec('removeFormat'); exec('unlink'); } })
    ]);

    /* Row with tools for the block under the caret: code language, table rows and columns. */
    var lang = h('input', { class: 'input', type: 'text', placeholder: 'Language, e.g. sql', 'aria-label': 'Code language', spellcheck: 'false' });
    lang.addEventListener('focus', remember);
    lang.addEventListener('input', function () {
      var pre = saved && closest(saved.startContainer, 'pre');
      if (!pre) return;
      var code = codeOf(pre);
      var cls = langClass(lang.value);
      if (cls) code.className = cls; else code.removeAttribute('class');
      onChange();
    });
    var hint = h('span', { class: 'muted' });
    var codeRow = h('div', { class: 'toolbar toolbar--tight rich-context', hidden: true }, [lang, hint]);
    var calloutSelect = h('select', { class: 'input select', 'aria-label': 'Callout type' }, CALLOUTS.map(function (t) {
      return h('option', { value: t }, t.charAt(0).toUpperCase() + t.slice(1));
    }));
    calloutSelect.addEventListener('mousedown', remember);
    calloutSelect.addEventListener('focus', remember);
    calloutSelect.addEventListener('change', function () { setCalloutType(calloutSelect.value); });
    var calloutRow = h('div', { class: 'toolbar toolbar--tight rich-context', hidden: true }, [
      calloutSelect, h('span', { class: 'muted' }, 'Enter on an empty line or Ctrl+Enter: leave the callout.')
    ]);
    var tableRow = h('div', { class: 'toolbar toolbar--tight rich-context', hidden: true }, [
      tool('addRow', { label: 'Add row below', icon: 'between-horizontal-end', run: addRow }),
      tool('addCol', { label: 'Add column right', icon: 'between-vertical-end', run: addColumn }),
      tool('delRow', { label: 'Delete row', text: '−R', textClass: 'icon-btn__text--h', run: deleteRow }),
      tool('delCol', { label: 'Delete column', text: '−C', textClass: 'icon-btn__text--h', run: deleteColumn }),
      tool('delTable', { label: 'Delete table', icon: 'trash', run: function () { var c = currentCell(); if (c) removeTable(closest(c, 'table')); } }),
      h('span', { class: 'muted' }, 'Tab: next cell. Enter: cell below. Ctrl+Enter: leave the table.')
    ]);

    function press(name, on) { if (buttons[name]) buttons[name].setAttribute('aria-pressed', on ? 'true' : 'false'); }
    function state(name) { try { return document.queryCommandState(name); } catch (err) { return false; } }

    /* Mirrors the caret position in the toolbar: active formats, block type, context rows. */
    function refresh() {
      var node = nodeAtCaret();
      if (!node) return;
      remember();
      var pre = closest(node, 'pre'), cell = closest(node, 'th, td'), quote = closest(node, 'blockquote');
      var callout = closest(node, '.markdown-alert');
      var li = closest(node, 'li');
      press('bold', state('bold'));
      press('italic', state('italic'));
      press('strike', state('strikeThrough'));
      press('code', !pre && !!closest(node, 'code'));
      press('link', !!closest(node, 'a'));
      press('ul', !!li && li.parentNode.nodeName === 'UL' && !li.querySelector(':scope > input[type="checkbox"]'));
      press('ol', !!li && li.parentNode.nodeName === 'OL');
      press('task', !!li && !!li.querySelector(':scope > input[type="checkbox"]'));
      press('quote', !!quote);
      press('callout', !!callout);
      calloutRow.hidden = !callout;
      if (callout && document.activeElement !== calloutSelect) calloutSelect.value = calloutType(callout);
      press('pre', !!pre);
      var heading = closest(node, 'h1, h2, h3, h4, h5, h6');
      blockSelect.value = heading ? heading.nodeName.toLowerCase() : 'p';
      blockSelect.disabled = !!pre || !!cell;
      codeRow.hidden = !pre && !quote;
      lang.hidden = !pre;
      if (pre && document.activeElement !== lang) {
        var m = /language-(\S+)/.exec(codeOf(pre).className || '');
        lang.value = m ? m[1] : '';
      }
      hint.textContent = pre ? 'Enter: new line. Enter on an empty last line or Ctrl+Enter: leave the code block.'
        : 'Enter on an empty line or Ctrl+Enter: leave the quote.';
      tableRow.hidden = !cell;
    }
    function onSelection() { if (range()) refresh(); }
    document.addEventListener('selectionchange', onSelection);

    return {
      el: el,
      bars: [bar, formRow, codeRow, calloutRow, tableRow],
      fill: function (fragment) {
        el.textContent = '';
        el.appendChild(fragment);
        tidy();
      },
      setHidden: function (hidden) {
        el.hidden = hidden;
        bar.hidden = hidden;
        if (hidden) { formRow.hidden = true; codeRow.hidden = true; calloutRow.hidden = true; tableRow.hidden = true; }
      },
      destroy: function () { document.removeEventListener('selectionchange', onSelection); }
    };
  }

  /*
   * Folder tree: an indented Markdown list becomes a folder tree (├── └──) for READMEs and docs.
   * Own scope, so its names do not clash with the editor's.
   */
  var tree = (function () {
    var STYLES = {
      unicode: { label: 'Unicode', pipe: '│   ', tee: '├── ', end: '└── ' },
      double: { label: 'Double', pipe: '║   ', tee: '╠══ ', end: '╚══ ' },
      bold: { label: 'Bold', pipe: '┃   ', tee: '┣━━ ', end: '┗━━ ' },
      ascii: { label: 'ASCII', pipe: '|   ', tee: '|-- ', end: '\\-- ' },
      arrow: { label: 'Arrow', pipe: '│   ', tee: '├─► ', end: '└─► ' }
    };

    var ITEM = /^\s*[-+*](\s|$)/;
    var INDENT = '    ';

    /* Tabs count as 4 spaces so mixed indentation still nests correctly. */
    function parse(text) {
      return text.split(/\r?\n/).filter(function (line) { return ITEM.test(line); }).map(function (line) {
        var expanded = line.replace(/\t/g, INDENT);
        return { indent: expanded.search(/\S/), content: expanded.trim().replace(/^[-+*]\s*/, '') };
      });
    }

    /* True if a later item sits at exactly this indent before the tree climbs above it. */
    function hasMoreAt(items, from, indent) {
      for (var i = from + 1; i < items.length; i++) {
        if (items[i].indent < indent) return false;
        if (items[i].indent === indent) return true;
      }
      return false;
    }

    function toTree(text, styleKey) {
      var style = STYLES[styleKey] || STYLES.unicode;
      var items = parse(text);
      var stack = [];
      return items.map(function (item, i) {
        while (stack.length && stack[stack.length - 1] >= item.indent) stack.pop();
        /* Top-level items (indent 0) draw no column, like the `tree` command. */
        var prefix = stack.filter(function (level) { return level > 0; }).map(function (level) { return hasMoreAt(items, i, level) ? style.pipe : INDENT; }).join('');
        if (item.indent > 0) prefix += hasMoreAt(items, i, item.indent) ? style.tee : style.end;
        stack.push(item.indent);
        return prefix + item.content;
      }).join('\n');
    }

    /*
     * Editor helpers, pure so they are testable. Each takes the textarea value and
     * cursor and returns { value, cursor } or null when the key is not handled.
     */
    function lineBounds(value, cursor) {
      var start = value.lastIndexOf('\n', cursor - 1) + 1;
      var endIdx = value.indexOf('\n', cursor);
      return { start: start, end: endIdx === -1 ? value.length : endIdx };
    }

    function indentLine(value, cursor, outdent) {
      var b = lineBounds(value, cursor);
      var line = value.slice(b.start, b.end);
      var next = outdent ? line.replace(/^( {1,4}|\t)/, '') : INDENT + line;
      var delta = next.length - line.length;
      return { value: value.slice(0, b.start) + next + value.slice(b.end), cursor: Math.max(b.start, cursor + delta) };
    }

    /* Enter keeps indent and marker; Enter on an empty item outdents it instead. */
    function smartEnter(value, cursor) {
      var b = lineBounds(value, cursor);
      var line = value.slice(b.start, cursor);
      var match = /^(\s*)([-+*])\s*(.*)$/.exec(line);
      if (!match) return null;
      if (!match[3] && value.slice(cursor, b.end).trim() === '') {
        if (!match[1]) return null;
        return indentLine(value, cursor, true);
      }
      var insert = '\n' + match[1] + match[2] + ' ';
      return { value: value.slice(0, cursor) + insert + value.slice(cursor), cursor: cursor + insert.length };
    }

    var SAMPLE = [
      '- my-project',
      '    - src',
      '        - components',
      '            - Button.js',
      '        - utils',
      '            - helpers.js',
      '    - public',
      '        - index.html',
      '    - README.md'
    ].join('\n');

    return { STYLES: STYLES, SAMPLE: SAMPLE, toTree: toTree, parse: parse, indentLine: indentLine, smartEnter: smartEnter };
  })();

  /* lead: the Document / Folder tree switch, put first in this view's own toolbar to save a row. */
  function renderEditor(container, ui, lead) {
      var h = ui.h;
      var store = global.Toolbox.storage;
      var state = { mode: store.read('markdown-edit.mode', 'markdown'), text: store.read('markdown-edit.text', SAMPLE) };
      var timer = null;

      var source = ui.textarea({ noWrap: false, ariaLabel: 'Markdown', onFileText: function (text) { loadText(text); }, value: state.text, onInput: function () {
        state.text = source.value;
        later(function () { save(); preview(); });
      } });
      var rich = createRichEditor(ui, function () {
        later(function () {
          state.text = toMarkdown(rich.el.innerHTML);
          source.value = state.text;
          save();
          preview();
        });
      });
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
        var frag = safeFragment(toHtml(state.text));
        // The rich editor holds the same footnote ids; give the preview its own so its jumps land here.
        Array.prototype.forEach.call(frag.querySelectorAll('[id^="footnote-"]'), function (n) { n.id = 'preview-' + n.id; });
        Array.prototype.forEach.call(frag.querySelectorAll('a[href^="#footnote-"]'), function (a) { a.setAttribute('href', '#preview-' + a.getAttribute('href').slice(1)); });
        view.appendChild(frag);
      }

      function fileBase() { return slug(documentTitle(state.text)) || 'notes'; }

      function setMode(mode) {
        state.mode = mode;
        store.write('markdown-edit.mode', mode);
        var isRich = mode === 'rich';
        if (isRich) rich.fill(safeFragment(toHtml(state.text)));
        source.hidden = isRich;
        rich.setHidden(!isRich);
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
        if (state.mode === 'rich') rich.fill(safeFragment(toHtml(state.text)));
      }

      var editPanel = ui.panel({ title: 'Editor', fill: true, body: rich.bars.concat([source, rich.el]), actions: mode.el });
      var viewPanel = ui.panel({ title: 'Preview', fill: true, body: view });
      container.appendChild(ui.toolbar([
        lead,
        ui.copyButton(function () { return state.text; }, { label: 'Copy Markdown', variant: 'secondary' }),
        ui.copyButton(function () { return purify().sanitize(toHtml(state.text), CLEAN); }, { label: 'Copy HTML', variant: 'secondary' }),
        ui.fileButton({ label: 'Open .md', accept: '.md,.markdown,.txt,text/markdown,text/plain', size: 'sm', onText: loadText }),
        ui.button({ label: 'Save .md', icon: 'download', size: 'sm', onClick: function () {
          ui.download(fileBase() + '.md', state.text, 'text/markdown;charset=utf-8');
        } }),
        ui.button({ label: 'Save .html', icon: 'file-code', size: 'sm', onClick: function () {
          ui.download(fileBase() + '.html', htmlDocument(state.text), 'text/html;charset=utf-8');
        } }),
        ui.button({ label: 'Save PDF', icon: 'printer', size: 'sm', onClick: function () {
          ui.printNode(view, documentTitle(state.text));
        } }),
        ui.button({ label: 'Clear', variant: 'ghost', size: 'sm', onClick: function () { loadText(''); source.focus(); } }),
        h('span', { class: 'toolbar__spacer' }),
        meta
      ]));
      container.appendChild(h('div', { class: 'grid-2' }, [editPanel.el, viewPanel.el]));
      save();
      preview();
      setMode(state.mode);
      return function () { clearTimeout(timer); rich.destroy(); };
  }

  function renderTree(container, ui, lead) {
      var store = global.Toolbox.storage;
      var style = store.read('md-tree.style', 'unicode');
      var io;
      var picker = ui.segmented({
        label: 'Tree style',
        options: Object.keys(tree.STYLES).map(function (key) { return { value: key, label: tree.STYLES[key].label }; }),
        value: style,
        onChange: function (value) { style = value; store.write('md-tree.style', value); io.update(); }
      });
      io = ui.textIO(container, {
        initial: store.read('md-tree.input', tree.SAMPLE),
        inputLabel: 'Markdown list',
        example: tree.SAMPLE,
        outputLabel: 'Tree',
        controls: [lead, picker.el, ui.h('span', { class: 'muted' }, 'Tab indents, Shift + Tab outdents, Enter continues the list.')],
        transform: function (text) {
          store.write('md-tree.input', text);
          return { ok: true, value: tree.toTree(text, style) };
        }
      });
      io.input.addEventListener('keydown', function (event) {
        var el = io.input;
        var result = null;
        if (event.key === 'Tab') result = tree.indentLine(el.value, el.selectionStart, event.shiftKey);
        else if (event.key === 'Enter' && !event.shiftKey) result = tree.smartEnter(el.value, el.selectionStart);
        if (!result) return;
        event.preventDefault();
        el.value = result.value;
        el.selectionStart = el.selectionEnd = result.cursor;
        io.update();
      });
  }

  global.Toolbox.register({
    id: 'markdown-edit',
    name: 'Markdown editor',
    title: 'Markdown editor',
    category: 'text',
    icon: 'file-text',
    description: 'Write formatted notes and save them as Markdown, HTML or PDF.',
    keywords: ['markdown', 'md', 'editor', 'preview', 'rich text', 'wysiwyg', 'html', 'readme', 'notes', 'write', 'text', 'schreiben', 'notizen', 'gfm', 'table', 'task list', 'footnote', 'callout', 'math', 'latex', 'pdf', 'export', 'markdown tree', 'folder tree', 'tree', 'folder', 'directory', 'structure', 'ordner', 'verzeichnis', 'baum'],
    logic: { toHtml: toHtml, toMarkdown: toMarkdown, isLocalSrc: isLocalSrc, safeUrl: safeUrl, safeImageUrl: safeImageUrl, langClass: langClass, documentTitle: documentTitle, slug: slug,
      toTree: tree.toTree, parseTree: tree.parse, indentLine: tree.indentLine, smartEnter: tree.smartEnter },
    render: function (container, ui) {
      var store = global.Toolbox.storage;
      var kind = store.read('markdown-edit.kind', 'document');
      var body = ui.h('div', { class: 'page-body' });
      var cleanup = null;

      function show() {
        if (cleanup) cleanup();
        body.textContent = '';
        var result = (kind === 'tree' ? renderTree : renderEditor)(body, ui, picker.el);
        cleanup = typeof result === 'function' ? result : null;
      }

      var picker = ui.segmented({
        label: 'Markdown tool',
        options: [{ value: 'document', label: 'Document' }, { value: 'tree', label: 'Folder tree' }],
        value: kind,
        onChange: function (value) { kind = value; store.write('markdown-edit.kind', value); show(); }
      });
      container.appendChild(body);
      show();
      return function () { if (cleanup) cleanup(); };
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
