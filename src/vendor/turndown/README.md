# Turndown 7.2.5 + GFM plugin 1.0.71

- Turndown: https://www.npmjs.com/package/turndown (`lib/turndown.browser.umd.js`, unchanged, exposes `window.TurndownService`). Licence: MIT (LICENSE).
- GFM plugin: https://www.npmjs.com/package/@joplin/turndown-plugin-gfm (`lib/turndown-plugin-gfm.cjs.js`), maintained fork of turndown-plugin-gfm. Licence: MIT (LICENSE-turndown-plugin-gfm).
  Changed: the CommonJS file is wrapped in a function so a plain script tag sets `window.turndownPluginGfm`. Code inside is unchanged.
- Used by: `src/tools/markdown-edit` to turn the rich text editor's HTML back into Markdown (tables, strikethrough, task lists).
