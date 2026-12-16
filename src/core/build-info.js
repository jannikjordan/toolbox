/*
 * Which build this is, shown in the header. This file says "local" (running from the source);
 * scripts/build.js overwrites it in dist/ with the release version or the commit it was built from.
 */
(function (global) {
  'use strict';

  global.Toolbox.build = { kind: 'local' };
})(typeof window !== 'undefined' ? window : globalThis);
