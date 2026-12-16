/* Compare two lists line by line: only in A, only in B, in both. Order of the first appearance is kept. */
(function (global) {
  'use strict';

  function toList(text, o) {
    var seen = {};
    var out = [];
    text.split(/\r\n|\r|\n/).forEach(function (line) {
      var value = o.trim ? line.trim() : line;
      if (value === '') return;
      var key = o.ignoreCase ? value.toLowerCase() : value;
      if (seen[key]) return;
      seen[key] = true;
      out.push({ key: key, value: value });
    });
    return out;
  }

  function compareLists(a, b, opts) {
    var o = { trim: !(opts && opts.trim === false), ignoreCase: !!(opts && opts.ignoreCase) };
    var listA = toList(a, o);
    var listB = toList(b, o);
    var inA = {};
    var inB = {};
    listA.forEach(function (e) { inA[e.key] = true; });
    listB.forEach(function (e) { inB[e.key] = true; });
    var values = function (list) { return list.map(function (e) { return e.value; }); };
    return {
      onlyA: values(listA.filter(function (e) { return !inB[e.key]; })),
      onlyB: values(listB.filter(function (e) { return !inA[e.key]; })),
      both: values(listA.filter(function (e) { return inB[e.key]; }))
    };
  }

  global.Toolbox.register({
    id: 'list-compare',
    name: 'Compare two lists',
    title: 'Compare two lists',
    category: 'compare',
    icon: 'git-compare',
    description: 'Paste two lists and see what is only in the first, only in the second, and in both.',
    keywords: ['compare lists', 'compare', 'diff', 'lists', 'missing', 'intersection', 'except', 'lines', 'ids', 'vergleichen', 'listen', 'unterschied'],
    logic: { compareLists: compareLists },
    render: function (container, ui) {
      var store = global.Toolbox.storage;
      var opts = store.read('list-compare.opts', { trim: true, ignoreCase: false });
      var inputA = ui.textarea({ id: 'list-a', placeholder: 'List A, one item per line', noWrap: true, onInput: update });
      var inputB = ui.textarea({ id: 'list-b', placeholder: 'List B, one item per line', noWrap: true, onInput: update });
      var example = ui.exampleButton(function () {
        inputA.value = 'anna@example.com\nben@example.com\nclara@example.com\ndavid@example.com';
        inputB.value = 'ben@example.com\ndavid@example.com\nemma@example.com';
        update();
      });
      var panelA = ui.panel({ title: 'List A', labelFor: 'list-a', fill: true, body: inputA, actions: example });
      var panelB = ui.panel({ title: 'List B', labelFor: 'list-b', fill: true, body: inputB });
      var outputs = [
        { key: 'onlyA', title: 'Only in A' }, { key: 'onlyB', title: 'Only in B' }, { key: 'both', title: 'In both' }
      ].map(function (spec) {
        var area = ui.textarea({ readonly: true, noWrap: true, small: true, ariaLabel: spec.title });
        var panel = ui.panel({ title: spec.title, fill: true, body: area, actions: ui.copyButton(function () { return area.value; }) });
        return { key: spec.key, area: area, panel: panel };
      });

      function update() {
        var result = compareLists(inputA.value, inputB.value, opts);
        example.hidden = !!(inputA.value || inputB.value);
        outputs.forEach(function (out) {
          out.area.value = result[out.key].join('\n');
          var n = result[out.key].length;
          out.panel.setMeta(n + (n === 1 ? ' item' : ' items'));
        });
      }
      function check(key, label) {
        return ui.checkbox({ label: label, checked: opts[key], onChange: function (value) {
          opts[key] = value;
          store.write('list-compare.opts', opts);
          update();
        } }).el;
      }

      container.appendChild(ui.stack([
        ui.toolbar([check('trim', 'Trim spaces'), check('ignoreCase', 'Ignore case')]),
        ui.grid([panelA.el, panelB.el]),
        ui.grid(outputs.map(function (out) { return out.panel.el; }))
      ]));
      update();
      inputA.focus();
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
