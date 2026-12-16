# marked 18.4.2

- Source: https://www.npmjs.com/package/marked (`lib/marked.umd.js`, UMD build, exposes `window.marked`)
- Licence: MIT (see LICENSE)
- Changed: removed the `sourceMappingURL` comment (the map is not shipped).
- Used by: `src/tools/markdown-edit` to turn Markdown into HTML. The HTML is always cleaned with DOMPurify before it is shown.
