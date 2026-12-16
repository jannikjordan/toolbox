/* Loads the registry and every tool script into Node, the same files the browser loads. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const Toolbox = require(path.join(root, 'src/core/registry.js'));
require(path.join(root, 'src/core/categories.js'));

function toolFiles() {
  const dir = path.join(root, 'src/tools');
  return fs.readdirSync(dir).map((name) => path.join(dir, name, name + '.js')).filter((file) => fs.existsSync(file));
}

toolFiles().forEach((file) => require(file));

module.exports = { Toolbox, toolFiles, root };
