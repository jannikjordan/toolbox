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

  global.Toolbox = {
    register: register,
    get: get,
    list: list,
    groups: groups,
    defineCategories: defineCategories,
    category: category,
    categories: categories
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = global.Toolbox;
})(typeof window !== 'undefined' ? window : globalThis);
