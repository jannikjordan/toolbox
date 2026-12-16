/*
 * Tool registry. Every tool file calls Toolbox.register({...}) once.
 * Plain script (no ES modules) so the app runs from file:// without a server.
 */
(function (global) {
  'use strict';

  var tools = [];
  var byId = {};
  var categoryList = [];
  var categoryById = {};

  var REQUIRED = ['id', 'name', 'category', 'description', 'render'];

  /* Called once by src/core/categories.js, before any tool registers. */
  function defineCategories(list) {
    list.forEach(function (category) {
      if (!/^[a-z0-9-]+$/.test(category.id || '')) {
        throw new Error('Toolbox.defineCategories: id "' + category.id + '" must be kebab-case');
      }
      if (!category.name) throw new Error('Toolbox.defineCategories: "' + category.id + '" needs a name');
      if (categoryById[category.id]) throw new Error('Toolbox.defineCategories: duplicate id "' + category.id + '"');
      categoryById[category.id] = category;
      categoryList.push(category);
    });
  }

  function category(id) {
    return categoryById[id] || null;
  }

  function categories() {
    return categoryList.slice();
  }

  function register(tool) {
    REQUIRED.forEach(function (key) {
      if (!tool[key]) throw new Error('Toolbox.register: "' + key + '" is required');
    });
    if (!/^[a-z0-9-]+$/.test(tool.id)) {
      throw new Error('Toolbox.register: id "' + tool.id + '" must be kebab-case');
    }
    if (!categoryById[tool.category]) {
      throw new Error('Toolbox.register: unknown category "' + tool.category + '" in "' + tool.id + '" (see src/core/categories.js)');
    }
    if (byId[tool.id]) throw new Error('Toolbox.register: duplicate id "' + tool.id + '"');
    byId[tool.id] = tool;
    tools.push(tool);
    return tool;
  }

  function get(id) {
    return byId[id] || null;
  }

  function list() {
    return tools.slice();
  }

  /* Categories in the order of categories.js, each with its tools; empty ones are left out. */
  function groups() {
    return categoryList.map(function (cat) {
      return {
        id: cat.id,
        name: cat.name,
        icon: cat.icon,
        tools: tools.filter(function (tool) { return tool.category === cat.id; })
      };
    }).filter(function (group) { return group.tools.length > 0; });
  }


  /*
   * People type what they want ("make image smaller"), not a tool name, so every word is
   * matched on its own. Doubled letters are collapsed on both sides so "formater" still
   * finds "formatter". Name hits rank above keyword hits, keyword hits above description,
   * and a word that starts a word beats one found inside another.
   */
  /* Filler words in a typed question ("jpg to png", "make an image smaller"); ignored unless they are all there is. */
  var STOP_WORDS = ['a', 'an', 'the', 'to', 'and', 'or', 'of', 'for', 'in', 'into', 'from', 'my', 'make', 'how', 'i', 'want', 'mit', 'und', 'zu', 'ein', 'eine'];

  function fold(text) {
    return String(text || '').toLowerCase().replace(/([a-z])\1+/g, '$1');
  }

  /* weight for a hit in this field, doubled when the word starts a word there ("date" in "date", not in "validate"). */
  function fieldScore(field, word, weight) {
    var at = field.indexOf(word);
    if (at === -1) return 0;
    var starts = (' ' + field).indexOf(' ' + word) !== -1 || /[^a-z0-9]/.test(field.charAt(at - 1));
    return starts ? weight * 2 : weight;
  }

  function score(tool, words) {
    var name = fold(tool.name + ' ' + (tool.title || ''));
    var keys = fold((tool.keywords || []).join(' '));
    var desc = fold(tool.description);
    var total = 0;
    for (var i = 0; i < words.length; i++) {
      var hit = Math.max(fieldScore(name, words[i], 3), fieldScore(keys, words[i], 2), fieldScore(desc, words[i], 1));
      if (!hit) return 0;
      total += hit;
    }
    return total;
  }

  /* Tools matching every word of query, best first; ties keep the registry order. */
  function search(query) {
    var all = fold(query).split(/[^a-z0-9\u00c0-\u024f]+/).filter(Boolean);
    var words = all.filter(function (word) { return STOP_WORDS.indexOf(word) === -1; });
    if (!words.length) words = all;
    if (!words.length) return [];
    return tools
      .map(function (tool, index) { return { tool: tool, score: score(tool, words), index: index }; })
      .filter(function (hit) { return hit.score > 0; })
      .sort(function (a, b) { return b.score - a.score || a.index - b.index; })
      .map(function (hit) { return hit.tool; });
  }

  global.Toolbox = {
    register: register,
    get: get,
    list: list,
    groups: groups,
    search: search,
    defineCategories: defineCategories,
    category: category,
    categories: categories
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = global.Toolbox;
})(typeof window !== 'undefined' ? window : globalThis);
