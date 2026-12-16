'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Toolbox, root } = require('./load');
require(path.join(root, 'src/vendor/lucide/icons.js'));

const icons = globalThis.LucideIcons;

test('every category has an icon from the vendored Lucide set', () => {
  for (const cat of Toolbox.categories()) assert.ok(icons[cat.icon], 'category ' + cat.id + ': unknown icon "' + cat.icon + '"');
});

test('tool icons exist in the vendored Lucide set (add missing ones to src/vendor/lucide/icons.js)', () => {
  for (const tool of Toolbox.list()) {
    if (tool.icon) assert.ok(icons[tool.icon], tool.id + ': unknown icon "' + tool.icon + '"');
  }
  assert.ok(icons.wrench, 'fallback icon "wrench" is missing');
});

test('icon data is plain SVG shapes only', () => {
  const allowed = new Set(['path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse']);
  for (const [name, nodes] of Object.entries(icons)) {
    for (const [tag] of nodes) assert.ok(allowed.has(tag), name + ' uses <' + tag + '>');
  }
});
