/*
 * Markdown tree: turns an indented Markdown list into a directory tree.
 * Logic ported from jannikjordan/treemd.
 */
(function (global) {
  'use strict';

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

  global.Toolbox.register({
    id: 'md-tree',
    name: 'Markdown folder tree',
    category: 'text',
    icon: 'folder-tree',
    description: 'Turn an indented Markdown list into a folder tree for READMEs and docs.',
    keywords: ['markdown tree', 'tree', 'folder', 'directory', 'markdown', 'structure', 'ordner', 'verzeichnis', 'baum'],
    logic: { toTree: toTree, parse: parse, indentLine: indentLine, smartEnter: smartEnter },
    render: function (container, ui) {
      var store = global.Toolbox.storage;
      var style = store.read('md-tree.style', 'unicode');
      var io;
      var picker = ui.segmented({
        label: 'Tree style',
        options: Object.keys(STYLES).map(function (key) { return { value: key, label: STYLES[key].label }; }),
        value: style,
        onChange: function (value) { style = value; store.write('md-tree.style', value); io.update(); }
      });
      io = ui.textIO(container, {
        initial: store.read('md-tree.input', SAMPLE),
        inputLabel: 'Markdown list',
        example: SAMPLE,
        outputLabel: 'Tree',
        controls: [picker.el, ui.h('span', { class: 'muted' }, 'Tab indents, Shift + Tab outdents, Enter continues the list.')],
        transform: function (text) {
          store.write('md-tree.input', text);
          return { ok: true, value: toTree(text, style) };
        }
      });
      io.input.addEventListener('keydown', function (event) {
        var el = io.input;
        var result = null;
        if (event.key === 'Tab') result = indentLine(el.value, el.selectionStart, event.shiftKey);
        else if (event.key === 'Enter' && !event.shiftKey) result = smartEnter(el.value, el.selectionStart);
        if (!result) return;
        event.preventDefault();
        el.value = result.value;
        el.selectionStart = el.selectionEnd = result.cursor;
        io.update();
      });
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
