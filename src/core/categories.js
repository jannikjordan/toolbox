/*
 * The one place where sidebar categories are defined. Tools refer to a category
 * by its id only, so a display name can change here without touching any tool.
 * The order here is the order in the sidebar. icon is a Lucide name from src/vendor/lucide/icons.js.
 */
(function (global) {
  'use strict';

  global.Toolbox.defineCategories([
    { id: 'text', name: 'Text', icon: 'type' },
    { id: 'encoding', name: 'Encoding', icon: 'binary' },
    { id: 'code', name: 'Code', icon: 'code-xml' },
    { id: 'data', name: 'Data', icon: 'table' },
    { id: 'network', name: 'Network', icon: 'globe' },
    { id: 'files', name: 'Images & files', icon: 'image' },
    { id: 'generators', name: 'Generators', icon: 'sparkles' }
  ]);
})(typeof window !== 'undefined' ? window : globalThis);
