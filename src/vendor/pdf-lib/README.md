# pdf-lib 2.11.1 (@cantoo/pdf-lib)

- Source: https://www.npmjs.com/package/@cantoo/pdf-lib (`dist/pdf-lib.min.js`, UMD build, exposes `window.PDFLib`). Maintained fork of pdf-lib by Andrew Dillon.
- Licence: MIT (see LICENSE.md). The bundle includes its dependencies: fflate (MIT), culori (MIT), node-html-better-parser (MIT), tslib (0BSD).
- Changed: removed the `sourceMappingURL` comment (the map is not shipped).
- Used by: `src/tools/pdf-pages` to merge, split, reorder and rotate pages. Everything runs in the browser.
