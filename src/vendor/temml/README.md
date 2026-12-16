# Temml 0.14.1

- Source: https://www.npmjs.com/package/temml (`dist/temml.min.js`, `dist/Temml-Local.css`, `dist/Temml.woff2`; exposes `window.temml`)
- Licence: MIT (see LICENSE)
- Changed: nothing.
- Used by: `src/tools/markdown-edit` to turn LaTeX math (`$...$`, `$$...$$`) into MathML, which browsers draw natively.
  Temml-Local.css uses the system's math fonts; Temml.woff2 only covers script capitals (`\mathscr`).
