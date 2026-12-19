/*
 * SQL formatter in one fixed house style (T-SQL first): clause keywords on their own line,
 * one item per line below them, JOIN on its own line with the table and ON condition below,
 * short CASE kept inline, long CASE expanded, OVER (...) kept inline, subqueries as blocks.
 * Also a one-line mode. Own code on purpose: sql-formatter cannot produce this layout.
 */
(function (global) {
  'use strict';

  var KEYWORDS = toSet('SELECT FROM WHERE AND OR NOT IN IS NULL AS ON JOIN LEFT RIGHT INNER OUTER FULL CROSS APPLY GROUP BY ORDER HAVING ' +
    'UNION ALL DISTINCT TOP CASE WHEN THEN ELSE END LIKE BETWEEN EXISTS INSERT INTO VALUES UPDATE SET DELETE WITH ASC DESC OVER ' +
    'PARTITION WITHIN EXCEPT INTERSECT DECLARE CREATE TABLE VIEW PROCEDURE ALTER DROP PRIMARY FOREIGN REFERENCES CONSTRAINT BEGIN ' +
    'COMMIT ROLLBACK TRANSACTION IF WHILE RETURN EXEC EXECUTE PERCENT FETCH OFFSET NOLOCK COLLATE ANY SOME PIVOT UNPIVOT OUTPUT ' +
    'MERGE USING MATCHED TRUNCATE');
  var FUNCTIONS = toSet('COUNT SUM MIN MAX AVG CAST CONVERT TRY_CAST TRY_CONVERT ISNULL COALESCE NULLIF IIF FORMAT SUBSTRING CHARINDEX ' +
    'PATINDEX LEN LTRIM RTRIM TRIM UPPER LOWER REPLACE STUFF CONCAT CONCAT_WS STRING_AGG STRING_SPLIT LEFT RIGHT DATEPART DATENAME ' +
    'DATEADD DATEDIFF DATEFROMPARTS EOMONTH GETDATE SYSDATETIME YEAR MONTH DAY ROUND ABS FLOOR CEILING ROW_NUMBER RANK DENSE_RANK ' +
    'NTILE LAG LEAD FIRST_VALUE LAST_VALUE OBJECT_ID NEWID');
  /* Words that keep a space before "(": everything else followed by "(" is a function call or type. */
  var SPACE_BEFORE_PAREN = toSet('IN OVER AS ON AND OR NOT EXISTS APPLY JOIN FROM WHERE VALUES GROUP BY THEN ELSE WHEN SELECT CASE IS ' +
    'LIKE BETWEEN UNION ALL ANY SOME WITH INTO SET TOP DISTINCT RETURN IF WHILE END HAVING ORDER EXCEPT INTERSECT USING');
  var STATEMENT_START = toSet('SELECT INSERT UPDATE DELETE WITH');
  /* A SELECT after these clauses belongs to the same statement (keyed by the clause's first word). */
  var CONTINUES_WITH_SELECT = toSet('UNION EXCEPT INTERSECT INSERT WITH');
  var LIST_CLAUSES = { 'SELECT': true, 'FROM': true, 'GROUP BY': true, 'ORDER BY': true, 'SET': true, 'WITH': true };
  var COND_CLAUSES = { 'WHERE': true, 'HAVING': true };
  var CLAUSES = [
    ['GROUP', 'BY'], ['ORDER', 'BY'], ['UNION', 'ALL'], ['INSERT', 'INTO'], ['DELETE', 'FROM'],
    ['LEFT', 'OUTER', 'JOIN'], ['RIGHT', 'OUTER', 'JOIN'], ['FULL', 'OUTER', 'JOIN'],
    ['LEFT', 'JOIN'], ['RIGHT', 'JOIN'], ['FULL', 'JOIN'], ['INNER', 'JOIN'], ['CROSS', 'JOIN'],
    ['CROSS', 'APPLY'], ['OUTER', 'APPLY'],
    ['SELECT'], ['FROM'], ['WHERE'], ['HAVING'], ['UNION'], ['EXCEPT'], ['INTERSECT'], ['VALUES'],
    ['UPDATE'], ['SET'], ['DELETE'], ['JOIN'], ['WITH']
  ];
  var INLINE_CASE_MAX = 100;

  function toSet(words) {
    var set = {};
    words.split(/\s+/).forEach(function (w) { if (w) set[w] = true; });
    return set;
  }

  /* ---------- Tokenizer ---------- */

  function tokenize(sql) {
    var tokens = [];
    var i = 0;
    var lineStart = true;
    while (i < sql.length) {
      var ch = sql[i];
      var rest = sql.slice(i);
      var m;
      if (/\s/.test(ch)) {
        if (ch === '\n') lineStart = true;
        i++;
        continue;
      }
      var ownLine = lineStart;
      lineStart = false;
      if (rest.slice(0, 2) === '--') {
        m = /^--[^\r\n]*/.exec(rest);
        tokens.push({ type: 'comment', text: m[0].replace(/\s+$/, ''), line: true, ownLine: ownLine });
      } else if (rest.slice(0, 2) === '/*') {
        var end = sql.indexOf('*/', i + 2);
        if (end === -1) throw new Error('Unclosed /* comment');
        tokens.push({ type: 'comment', text: sql.slice(i, end + 2), line: false, ownLine: ownLine });
      } else if ((m = /^N?'(?:[^']|'')*'/i.exec(rest))) {
        tokens.push({ type: 'string', text: m[0] });
      } else if (ch === "'" || (/^N'/i.test(rest))) {
        throw new Error('Unclosed string starting with ' + rest.slice(0, 20));
      } else if ((m = /^\[[^\]]*\]/.exec(rest)) || (m = /^"[^"]*"/.exec(rest))) {
        tokens.push({ type: 'ident', text: m[0] });
      } else if (ch === '[' || ch === '"') {
        throw new Error('Unclosed ' + ch + ' starting with ' + rest.slice(0, 20));
      } else if ((m = /^(\d+\.?\d*(e[+-]?\d+)?|\.\d+)/i.exec(rest))) {
        tokens.push({ type: 'number', text: m[0] });
      } else if ((m = /^[A-Za-z_@#$À-￿][\w@#$À-￿]*/.exec(rest))) {
        tokens.push({ type: 'word', text: m[0], upper: m[0].toUpperCase() });
      } else if ((m = /^(>=|<=|<>|!=|!<|!>|\+=|-=|\*=|\/=|::)/.exec(rest))) {
        tokens.push({ type: 'op', text: m[0] });
      } else if ('(),;.'.indexOf(ch) !== -1) {
        tokens.push({ type: 'punct', text: ch });
      } else {
        tokens.push({ type: 'op', text: ch });
      }
      tokens[tokens.length - 1].ownLine = ownLine;
      i += tokens[tokens.length - 1].text.length;
    }
    return tokens;
  }

  /* Parentheses become group nodes so every later step can work on one nesting level. */
  function nest(tokens) {
    var root = { type: 'group', items: [] };
    var stack = [root];
    tokens.forEach(function (tok) {
      if (tok.text === '(' && tok.type === 'punct') {
        var group = { type: 'group', items: [] };
        stack[stack.length - 1].items.push(group);
        stack.push(group);
      } else if (tok.text === ')' && tok.type === 'punct') {
        if (stack.length === 1) throw new Error('Unbalanced parentheses: ")" without "("');
        stack.pop();
      } else {
        stack[stack.length - 1].items.push(tok);
      }
    });
    if (stack.length > 1) throw new Error('Unbalanced parentheses: ' + (stack.length - 1) + ' "(" not closed');
    return root.items;
  }

  /* ---------- Helpers ---------- */

  function isWord(node, upper) {
    return node && node.type === 'word' && (upper === undefined || node.upper === upper);
  }
  function isComment(node) { return node && node.type === 'comment'; }
  function isSubquery(node) {
    if (!node || node.type !== 'group') return false;
    var first = node.items.filter(function (n) { return !isComment(n); })[0];
    return isWord(first) && !!STATEMENT_START[first.upper];
  }
  function isValue(node) {
    if (!node) return false;
    if (node.type === 'group' || node.type === 'string' || node.type === 'number' || node.type === 'ident') return true;
    return node.type === 'word' && !KEYWORDS[node.upper];
  }

  function wordText(node, nodes, i, o) {
    if (o.keywordCase !== 'upper') return node.text;
    var prev = nodes[i - 1];
    if (prev && prev.text === '.') return node.text;
    if (KEYWORDS[node.upper]) return node.upper;
    var next = nodes[i + 1];
    if (FUNCTIONS[node.upper] && next && next.type === 'group') return node.upper;
    return node.text;
  }

  /* Split nodes at separators. A comment right after a separator on the same line belongs to the part before it. */
  function splitParts(nodes, isSep) {
    var parts = [{ sep: null, nodes: [] }];
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var sep = isSep(node, nodes, i);
      if (sep) {
        var current = { sep: node, nodes: sep === 'drop' ? [] : [node] };
        parts.push(current);
        continue;
      }
      var last = parts[parts.length - 1];
      if (isComment(node) && !node.ownLine && last.sep && last.sep.text === ',' && !last.nodes.length) {
        parts[parts.length - 2].nodes.push(node);
        continue;
      }
      last.nodes.push(node);
    }
    return parts;
  }

  /* ---------- Inline rendering ---------- */

  function inline(nodes, indent, o) {
    var out = '';
    var prev = null;
    var unaryNext = false;
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var text;
      if (isWord(node, 'CASE')) {
        var end = findCaseEnd(nodes, i);
        text = renderCase(nodes.slice(i + 1, end), indent, o);
        out += spaceBefore(prev, node, unaryNext) + text;
        prev = nodes[end] || node;
        i = end;
        unaryNext = false;
        continue;
      }
      if (isComment(node)) {
        if (o.oneLine) {
          text = node.line ? '/* ' + node.text.slice(2).trim().replace(/\*\//g, '* /') + ' */' : node.text;
          out += (out ? ' ' : '') + text;
        } else {
          if (out && prev) out += node.ownLine ? '\n' + pad(indent, o) : ' ';
          out += node.text + (i < nodes.length - 1 && node.line ? '\n' + pad(indent, o) : '');
          if (node.line) { prev = null; continue; }
        }
        prev = node;
        continue;
      }
      if (node.type === 'group') text = renderGroup(node, indent, o);
      else if (node.type === 'word') text = wordText(node, nodes, i, o);
      else text = node.text;
      out += spaceBefore(prev, node, unaryNext) + text;
      unaryNext = (node.text === '-' || node.text === '+') && node.type === 'op' && !isValue(prev);
      prev = node;
    }
    return out;
  }

  function spaceBefore(prev, node, unaryNext) {
    if (!prev || unaryNext) return '';
    if (node.type === 'punct' && (node.text === ',' || node.text === ';' || node.text === '.')) return '';
    if (prev.text === '.' && prev.type === 'punct') return '';
    if (node.type === 'group' && (prev.type === 'word' && !SPACE_BEFORE_PAREN[prev.upper])) return '';
    return ' ';
  }

  function renderGroup(group, indent, o) {
    if (isSubquery(group) && !o.oneLine) {
      return '(\n' + formatStatements(group.items, indent + 1, o, true) + '\n' + pad(indent, o) + ')';
    }
    return '(' + inline(group.items, indent, o) + ')';
  }

  function findCaseEnd(nodes, start) {
    var depth = 0;
    for (var i = start; i < nodes.length; i++) {
      if (isWord(nodes[i], 'CASE')) depth++;
      if (isWord(nodes[i], 'END')) {
        depth--;
        if (depth === 0) return i;
      }
    }
    return nodes.length - 1;
  }

  /* One WHEN and short: inline. Otherwise one WHEN/ELSE per line, END back at the item indent. */
  function renderCase(body, indent, o) {
    var depth = 0;
    var whens = 0;
    var hasComment = false;
    body.forEach(function (n) {
      if (isWord(n, 'CASE')) depth++;
      if (isWord(n, 'END')) depth--;
      if (depth === 0 && isWord(n, 'WHEN')) whens++;
      if (isComment(n)) hasComment = true;
    });
    var kw = function (w) { return o.keywordCase === 'upper' ? w : w.toLowerCase(); };
    var flat = inline(body, indent, o);
    if (o.oneLine || (whens <= 1 && !hasComment && flat.indexOf('\n') === -1 && flat.length <= INLINE_CASE_MAX)) {
      return kw('CASE') + ' ' + flat + ' ' + kw('END');
    }
    depth = 0;
    var parts = splitParts(body, function (n) {
      if (isWord(n, 'CASE')) depth++;
      if (isWord(n, 'END')) depth--;
      return depth === 0 && (isWord(n, 'WHEN') || isWord(n, 'ELSE')) ? 'keep' : false;
    });
    var lines = [];
    parts.forEach(function (part, idx) {
      if (!part.nodes.length) return;
      if (idx === 0 && !part.sep) {
        lines.push(pad(indent + 1, o) + inline(part.nodes, indent + 1, o));
        return;
      }
      lines.push(renderLine(part.nodes, indent + 1, '', o));
    });
    return kw('CASE') + '\n' + lines.join('\n') + '\n' + pad(indent, o) + kw('END');
  }

  function pad(level, o) {
    return new Array(level + 1).join(o.indentUnit);
  }

  /* One output line for an item: leading own-line comments above, trailing comments after the separator. */
  function renderLine(nodes, indent, sep, o) {
    var lead = [];
    var body = nodes.slice();
    while (body.length && isComment(body[0])) lead.push(body.shift());
    var trail = [];
    while (body.length && isComment(body[body.length - 1])) trail.unshift(body.pop());
    var lines = lead.map(function (c) { return pad(indent, o) + c.text; });
    if (body.length) {
      var sameLine = trail.filter(function (c) { return !c.ownLine; });
      var after = trail.filter(function (c) { return c.ownLine; });
      lines.push(pad(indent, o) + inline(body, indent, o) + sep + sameLine.map(function (c) { return ' ' + c.text; }).join(''));
      after.forEach(function (c) { lines.push(pad(indent, o) + c.text); });
    } else {
      trail.forEach(function (c) { lines.push(pad(indent, o) + c.text); });
    }
    return lines.join('\n');
  }

  /* ---------- Statements and clauses ---------- */

  function matchClause(nodes, i) {
    for (var c = 0; c < CLAUSES.length; c++) {
      var words = CLAUSES[c];
      var ok = true;
      for (var w = 0; w < words.length; w++) {
        if (!isWord(nodes[i + w], words[w])) { ok = false; break; }
      }
      if (ok) return words.length;
    }
    return 0;
  }

  /* Cut a flat node list into statements, each a list of clauses { head: [nodes], body: [nodes] }. */
  function parseStatements(nodes) {
    var statements = [];
    var current = null;
    function start() {
      current = { pre: [], clauses: [], semicolon: false };
      statements.push(current);
    }
    start();
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (node.type === 'punct' && node.text === ';') {
        current.semicolon = true;
        start();
        continue;
      }
      var len = matchClause(nodes, i);
      var key = len ? nodes.slice(i, i + len).map(function (n) { return n.upper; }).join(' ') : '';
      if (key === 'WITH' && (current.clauses.length || current.pre.length)) len = 0;
      if (len) {
        var last = current.clauses[current.clauses.length - 1];
        if (STATEMENT_START[nodes[i].upper] && last && !CONTINUES_WITH_SELECT[last.key.split(' ')[0]]) {
          var carry = [];
          while (last.body.length && isComment(last.body[last.body.length - 1]) && last.body[last.body.length - 1].ownLine) carry.unshift(last.body.pop());
          start();
          current.pre = carry;
        }
        var head = nodes.slice(i, i + len);
        i += len;
        /* SELECT DISTINCT / TOP n stay on the SELECT line. */
        if (key === 'SELECT') {
          while (isWord(nodes[i], 'DISTINCT') || isWord(nodes[i], 'ALL')) head.push(nodes[i++]);
          if (isWord(nodes[i], 'TOP')) {
            head.push(nodes[i++]);
            if (nodes[i]) head.push(nodes[i++]);
            if (isWord(nodes[i], 'PERCENT')) head.push(nodes[i++]);
          }
        }
        i--;
        current.clauses.push({ key: key, head: head, body: [] });
        continue;
      }
      if (current.clauses.length) current.clauses[current.clauses.length - 1].body.push(node);
      else current.pre.push(node);
    }
    return statements.filter(function (s) { return s.pre.length || s.clauses.length || s.semicolon; });
  }

  function formatStatements(nodes, indent, o, nested) {
    var statements = parseStatements(nodes);
    return statements.map(function (st) {
      return o.oneLine ? oneLineStatement(st, o) : formatStatement(st, indent, o, nested);
    }).join(o.oneLine ? '\n' : '\n\n\n');
  }

  function oneLineStatement(st, o) {
    var all = st.pre.slice();
    st.clauses.forEach(function (c) { all = all.concat(c.head, c.body); });
    return inline(all, 0, o) + (st.semicolon ? ';' : '');
  }

  function formatStatement(st, indent, o, nested) {
    var lines = [];
    if (st.pre.length) lines.push(renderPre(st.pre, indent, o));
    st.clauses.forEach(function (clause, idx) {
      var isLast = idx === st.clauses.length - 1;
      lines.push(formatClause(clause, indent, o, nested, isLast && st.semicolon ? ';' : ''));
    });
    if (!st.clauses.length && st.semicolon) lines[lines.length - 1] += ';';
    return lines.join('\n');
  }

  /* CREATE VIEW x AS / ALTER PROCEDURE y AS: the AS goes on its own line, like in SSMS scripts. */
  function renderPre(pre, indent, o) {
    var content = pre.filter(function (n) { return !isComment(n); });
    var lastAs = content[content.length - 1];
    if (!o.compact && content.length > 1 && (isWord(content[0], 'CREATE') || isWord(content[0], 'ALTER')) && isWord(lastAs, 'AS')) {
      var at = pre.indexOf(lastAs);
      var before = pre.slice(0, at);
      var after = pre.slice(at + 1);
      return [renderLine(before, indent, '', o), renderLine([lastAs].concat(after), indent, '', o)].join('\n');
    }
    return renderLine(pre, indent, '', o);
  }

  /* JOIN ... ON a AND b: one line, unless the source already broke before an AND; those breaks stay, two levels deep. */
  function renderJoin(body, indent, end, o) {
    var parts = splitParts(body, function (n) { return n.ownLine && (isWord(n, 'AND') || isWord(n, 'OR')) ? 'keep' : false; });
    return parts.map(function (p, i) {
      return renderLine(p.nodes, indent + (i ? 2 : 1), i === parts.length - 1 ? end : '', o);
    }).join('\n');
  }

  function formatClause(clause, indent, o, nested, end) {
    var head = pad(indent, o) + inline(clause.head, indent, o);
    var body = clause.body;
    var content = body.filter(function (n) { return !isComment(n); });
    if (!content.length) {
      return body.length ? head + end + '\n' + renderLine(body, indent + 1, '', o) : head + end;
    }
    /* "FROM (", "OUTER APPLY (" and "JOIN (" keep the subquery opening on the keyword line. */
    if (isSubquery(body[0]) && (!LIST_CLAUSES[clause.key] || clause.key === 'FROM')) {
      return head + ' ' + inline(body, indent, o) + end;
    }
    if (o.compact) return head + ' ' + inline(body, indent, o) + end;
    var parts;
    if (LIST_CLAUSES[clause.key]) {
      parts = splitParts(body, function (n) { return n.type === 'punct' && n.text === ',' ? 'drop' : false; });
      return assemble(head, parts.map(function (p, i) {
        return renderLine(p.nodes, indent + 1, i < parts.length - 1 ? ',' : end, o);
      }), nested, end);
    }
    if (COND_CLAUSES[clause.key]) {
      var between = 0;
      parts = splitParts(body, function (n) {
        if (isWord(n, 'BETWEEN')) between++;
        if (isWord(n, 'AND') && between) { between--; return false; }
        return isWord(n, 'AND') || isWord(n, 'OR') ? 'keep' : false;
      });
      return assemble(head, parts.map(function (p, i) {
        return renderLine(p.nodes, indent + 1, i === parts.length - 1 ? end : '', o);
      }), nested, end);
    }
    if (/JOIN$/.test(clause.key)) return head + '\n' + renderJoin(body, indent, end, o);
    return assemble(head, [renderLine(body, indent + 1, end, o)], nested, end);
  }

  /* Top level: content always below the keyword. Inside a subquery a single short item may share the line. */
  function assemble(head, itemLines, nested, end) {
    if (nested && itemLines.length === 1 && itemLines[0].indexOf('\n') === -1 && itemLines[0].indexOf('--') === -1) {
      return head + ' ' + itemLines[0].replace(/^\s+/, '');
    }
    return head + '\n' + itemLines.join('\n');
  }

  /* ---------- Public ---------- */

  var INDENTS = { tab: '\t', '2': '  ', '4': '    ' };
  var STYLES = ['structured', 'compact', 'left', 'standard', 'one'];

  /*
   * Styles: structured (house style), compact (one line per clause), left (house style without indent),
   * standard (the sql-formatter library, vendored), one (whole statement on one line).
   */
  function format(sql, opts) {
    opts = opts || {};
    var style = STYLES.indexOf(opts.style) === -1 ? 'structured' : opts.style;
    var indentUnit = INDENTS[opts.indent || 'tab'] || '\t';
    var keywordCase = opts.keywordCase === 'keep' ? 'keep' : 'upper';
    if (!sql.trim()) return '';
    if (style === 'standard') return standard(sql, indentUnit, keywordCase);
    var o = {
      indentUnit: style === 'left' ? '' : indentUnit,
      keywordCase: keywordCase,
      oneLine: style === 'one',
      compact: style === 'compact'
    };
    return formatStatements(nest(tokenize(sql)), 0, o, false);
  }

  function standard(sql, indentUnit, keywordCase) {
    var lib = global.sqlFormatter;
    if (!lib) throw new Error('The Standard style needs src/vendor/sql-formatter, which is not loaded');
    return lib.format(sql, {
      language: 'transactsql',
      useTabs: indentUnit === '\t',
      tabWidth: indentUnit === '\t' ? 4 : indentUnit.length,
      keywordCase: keywordCase === 'upper' ? 'upper' : 'preserve'
    });
  }

  global.Toolbox.register({
    id: 'sql-format',
    name: 'SQL formatter',
    title: 'Format SQL',
    category: 'it',
    icon: 'database',
    description: 'Make SQL queries readable in the style you like.',
    keywords: ['sql', 'tsql', 't-sql', 'mssql', 'query', 'beautify', 'pretty', 'minify', 'one line', 'format', 'formatieren'],
    logic: { format: format, tokenize: tokenize, styles: STYLES },
    render: function (container, ui) {
      var store = global.Toolbox.storage;
      var opts = store.read('sql-format.opts', { style: 'structured', indent: 'tab', keywordCase: 'upper' });
      var io;
      function set(key, value) {
        opts[key] = value;
        store.write('sql-format.opts', opts);
        io.update();
      }
      var mode = ui.segmented({
        label: 'Style',
        options: [
          { value: 'structured', label: 'Structured' },
          { value: 'compact', label: 'Compact' },
          { value: 'left', label: 'All left' },
          { value: 'standard', label: 'Standard' },
          { value: 'one', label: 'One line' }
        ],
        value: STYLES.indexOf(opts.style) === -1 ? 'structured' : opts.style,
        onChange: function (value) { set('style', value); }
      });
      var indent = ui.segmented({
        label: 'Indent',
        options: [{ value: 'tab', label: 'Tab' }, { value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }],
        value: opts.indent,
        onChange: function (value) { set('indent', value); }
      });
      var upper = ui.checkbox({ label: 'Uppercase keywords', checked: opts.keywordCase === 'upper', onChange: function (value) { set('keywordCase', value ? 'upper' : 'keep'); } });
      io = ui.textIO(container, {
        placeholder: 'Paste SQL',
        example: "select c.id, c.name, count(o.id) as orders from customers c left join orders o on o.customer_id = c.id where c.active = 1 group by c.id, c.name order by orders desc",
        noWrap: true,
        controls: [mode.el, indent.el, upper.el],
        highlight: function (value) { return global.Toolbox.highlight.sql(value); },
        transform: function (text) {
          try {
            return { ok: true, value: format(text, opts) };
          } catch (e) {
            return { ok: false, error: e.message };
          }
        }
      });
      io.input.focus();
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
