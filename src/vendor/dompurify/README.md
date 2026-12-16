# DOMPurify 3.5.1

- Source: https://www.npmjs.com/package/dompurify (`dist/purify.min.js`, UMD build, exposes `window.DOMPurify`)
- Licence: Apache-2.0 or MPL-2.0, at your choice (see LICENSE and LICENSE-MPL)
- Changed: removed the `sourceMappingURL` comment (the map is not shipped).
- Used by: `src/tools/markdown-edit` to clean rendered and pasted HTML (no scripts, no event handlers, no inline styles).
