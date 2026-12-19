# pdf.js 6.5.438 (pdfjs-dist)

- Source: https://www.npmjs.com/package/pdfjs-dist (`build/pdf.min.mjs` and `build/pdf.worker.min.mjs`). Mozilla, Apache-2.0 (see LICENSE).
- Changed: pdfjs-dist ships only ES modules, which browsers block on file://. Both files were rewrapped as plain scripts with esbuild, no code changes:
  - `npx esbuild pdf.min.mjs --format=iife --global-name=pdfjsLib --minify --target=es2020 --outfile=pdf.min.js` (exposes `window.pdfjsLib`)
  - `npx esbuild pdf.worker.min.mjs --format=iife --minify --target=es2020 --outfile=pdf.worker.min.js` (sets `window.pdfjsWorker`)
- No web worker: loading `pdf.worker.min.js` as a script first makes pdf.js run in the page ("fake worker"), which works on file://.
- Loaded on demand through `ui.pdfjs()` / `ui.renderPdfPage()` (`src/ui/components.js`), not in index.html, so other tools do not pay the 1.7 MB.
- Not shipped: wasm decoders (JPEG 2000, JBIG2), cmaps and standard fonts. Pages that need them still render, with fallbacks.
- Used by: `src/tools/pdf-pages` (page previews) and `src/tools/encode` (decoded PDF preview), with `isEvalSupported: false`.
