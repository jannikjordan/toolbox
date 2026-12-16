/*
 * The one place where sidebar categories are defined. Tools refer to a category
 * by its id only, so a display name can change here without touching any tool.
 * The order here is the order in the sidebar.
 */
(function (global) {
  'use strict';

  global.Toolbox.defineCategories([
    { id: 'text', name: 'Text' },
    { id: 'encoding', name: 'Encoding' },
    { id: 'code', name: 'Code' },
    { id: 'data', name: 'Data' },
    { id: 'network', name: 'Network' },
    { id: 'files', name: 'Images & files' },
    { id: 'generators', name: 'Generators' }
  ]);
})(typeof window !== 'undefined' ? window : globalThis);
