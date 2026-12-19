/*
 * Small syntax highlighters for the code the tools print: JSON, XML and SQL.
 * Each returns tokens [[type, text], ...] that join back to the exact input, so a
 * highlighted view copies the same text. Types: key, str, num, lit, kw, fn, tag, attr,
 * com, punct, and '' for plain text. Toolbox.ui.codeView turns them into spans.
 */
(function (global) {
  'use strict';

  /* Runs rules (sticky regexes) at each position; text no rule matches is plain. */
  function scan(text, rules) {
    var out = [];
    var plain = '';
    var i = 0;
    function flush() {
      if (plain) out.push(['', plain]);
      plain = '';
    }
    while (i < text.length) {
      var hit = null;
      for (var r = 0; r < rules.length && !hit; r++) {
        rules[r].re.lastIndex = i;
        var m = rules[r].re.exec(text);
        if (m && m[0].length) hit = { rule: rules[r], m: m };
      }
      if (!hit) {
        plain += text.charAt(i);
        i += 1;
        continue;
      }
      flush();
      var parts = hit.rule.split ? hit.rule.split(hit.m) : [[hit.rule.type, hit.m[0]]];
      parts.forEach(function (p) { if (p[1]) out.push(p); });
      i += hit.m[0].length;
    }
    flush();
    return out;
  }

  var JSON_RULES = [
    // A string followed by a colon is a key.
    { re: /"(?:\\.|[^"\\\n])*"(?=\s*:)/y, type: 'key' },
    { re: /"(?:\\.|[^"\\\n])*"?/y, type: 'str' },
    { re: /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y, type: 'num' },
    { re: /\b(?:true|false|null)\b/y, type: 'lit' },
    { re: /[{}[\],:]/y, type: 'punct' }
  ];

  var XML_RULES = [
    { re: /<!--[\s\S]*?(?:-->|$)/y, type: 'com' },
    { re: /<!\[CDATA\[[\s\S]*?(?:\]\]>|$)/y, type: 'str' },
    { re: /<[?!][\s\S]*?(?:>|$)/y, type: 'com' },
    {
      // A whole tag, split into name, attributes and values.
      re: /<\/?[^\s>/]+(?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*\s*\/?>?/y,
      split: function (m) {
        var tag = m[0];
        var parts = [];
        var head = /^<\/?[^\s>/]+/.exec(tag)[0];
        parts.push(['tag', head]);
        var rest = tag.slice(head.length);
        var attr = /(\s+)([^\s=>/]+)(?:(\s*=\s*)("[^"]*"|'[^']*'|[^\s>]+))?|(\s*\/?>)|(\s+)/y;
        var pos = 0;
        while (pos < rest.length) {
          attr.lastIndex = pos;
          var a = attr.exec(rest);
          if (!a || !a[0].length) {
            parts.push(['', rest.slice(pos)]);
            break;
          }
          if (a[5]) parts.push(['tag', a[5]]);
          else if (a[6]) parts.push(['', a[6]]);
          else {
            parts.push(['', a[1]], ['attr', a[2]]);
            if (a[3]) parts.push(['punct', a[3]], ['str', a[4]]);
          }
          pos += a[0].length;
        }
        return parts;
      }
    },
    { re: /&[#\w]+;/y, type: 'lit' }
  ];

  var SQL_KEYWORDS = ('select from where and or not in is null like ilike between exists as on join left right inner outer full cross ' +
    'group by order having limit offset fetch first next rows only union all distinct insert into values update set delete ' +
    'create table view index alter add drop column primary key foreign references default unique check constraint ' +
    'case when then else end with recursive returning asc desc nulls top over partition window cast true false ' +
    'begin commit rollback transaction grant revoke truncate merge using matched if replace temporary temp').split(' ');
  var SQL_KEYWORD_SET = {};
  SQL_KEYWORDS.forEach(function (k) { SQL_KEYWORD_SET[k] = true; });

  var SQL_RULES = [
    { re: /--[^\n]*/y, type: 'com' },
    { re: /#[^\n]*/y, type: 'com' },
    { re: /\/\*[\s\S]*?(?:\*\/|$)/y, type: 'com' },
    { re: /'(?:''|\\.|[^'\\])*'?/y, type: 'str' },
    { re: /"(?:""|[^"])*"?|`[^`]*`?|\[[^\]\n]*\]/y, type: 'attr' },
    { re: /\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/y, type: 'num' },
    {
      re: /[A-Za-z_][\w$]*(\s*\()?/y,
      split: function (m) {
        var word = m[1] ? m[0].slice(0, m[0].length - m[1].length) : m[0];
        var type = SQL_KEYWORD_SET[word.toLowerCase()] ? 'kw' : (m[1] ? 'fn' : '');
        return [[type, word], ['punct', m[1] || '']];
      }
    },
    { re: /[(),;.]/y, type: 'punct' }
  ];

  function json(text) { return scan(String(text), JSON_RULES); }
  function xml(text) { return scan(String(text), XML_RULES); }
  function sql(text) { return scan(String(text), SQL_RULES); }

  global.Toolbox.highlight = { json: json, xml: xml, sql: sql };
})(typeof window !== 'undefined' ? window : globalThis);
