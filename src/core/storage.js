/* Small localStorage wrapper. Falls back to memory when storage is blocked (some file:// setups). */
(function (global) {
  'use strict';

  var PREFIX = 'toolbox:';
  var memory = {};

  function read(key, fallback) {
    try {
      var raw = global.localStorage.getItem(PREFIX + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (e) {
      return key in memory ? memory[key] : fallback;
    }
  }

  function write(key, value) {
    memory[key] = value;
    try {
      global.localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch (e) {
      /* storage unavailable: memory copy is enough for this session */
    }
  }

  global.Toolbox.storage = { read: read, write: write };
})(window);
