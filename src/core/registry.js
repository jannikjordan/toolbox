/*
 * Tool registry. Every tool file calls Toolbox.register({...}) once.
 * Plain script (no ES modules) so the app runs from file:// without a server.
 */
(function (global) {
  'use strict';

  var tools = [];
  var byId = {};

  var REQUIRED = ['id', 'name', 'group', 'description', 'render'];

  function register(tool) {
    REQUIRED.forEach(function (key) {
      if (!tool[key]) throw new Error('Toolbox.register: "' + key + '" is required');
    });
    if (!/^[a-z0-9-]+$/.test(tool.id)) {
      throw new Error('Toolbox.register: id "' + tool.id + '" must be kebab-case');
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

  /* Groups in registration order of their first tool. */
  function groups() {
    var order = [];
    var map = {};
    tools.forEach(function (tool) {
      if (!map[tool.group]) {
        map[tool.group] = [];
        order.push(tool.group);
      }
      map[tool.group].push(tool);
    });
    return order.map(function (name) {
      return { name: name, tools: map[name] };
    });
  }

  global.Toolbox = { register: register, get: get, list: list, groups: groups };

  if (typeof module !== 'undefined' && module.exports) module.exports = global.Toolbox;
})(typeof window !== 'undefined' ? window : globalThis);
