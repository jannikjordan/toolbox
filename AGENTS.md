# AGENTS.md

Instructions for every AI agent (Claude Code, Codex, others) working in this repo.

## Project

Toolbox: a suite of small browser tools (text converters, generators, file helpers).
Everything runs client-side. No server, no tracking, no network calls.

- Repo: `jannikjordan/toolbox`. Default branch: `main` (production). `dev` is staging. Work on feature branches, open PRs against `dev`. Never open PRs against `main`: `promote.yml` does that.
- Hosting: Cloudflare Pages (build `npm run build`, output `dist`). `main` is toolbox.jannikjordan.de, `dev` is toolbox-dev.jannikjordan.de.
- Releases: automatic on every merge to `main` (tag `vYYYY.MM.V`, notes from commit subjects, zip of `dist/`). Do not create tags by hand.

## Hard constraints

1. **Must run from file://.** Double-clicking `index.html` on Windows or macOS must work.
   - Plain `<script>` files only. No ES modules (`import`/`export`, `type="module"`): browsers block them on file://.
   - No `fetch()` of local files, no web workers from files, no service worker as a requirement.
   - No runtime dependencies from a CDN. If a tool needs a library (for example pdf-lib), vendor the minified file into `src/vendor/<name>/` with its licence and version, and load it with a script tag.
2. **No Node needed at runtime.** Node is only for checks, tests and copying files to `dist/`. Keep `package.json` free of dependencies unless there is a strong reason; ask first.
3. **No inline styles.** No `style=""` in HTML, no `el.style.x` in JS (a test enforces this). Use classes from `src/ui/`.
4. **Central UI.** Build tool UIs with `Toolbox.ui` helpers (`src/ui/components.js`). If a component is missing, add it there with its CSS in `components.css`, not inside a tool.
5. **Privacy.** Data never leaves the browser. No analytics, no external requests.
   - Exception (agreed with Jannik): a tool whose job is a network lookup (for example DNS) may call a public API.
     It must declare `online: ['host', ...]` in `Toolbox.register`, send only on a user action, and every host must be
     in `connect-src` in `_headers`. The page then shows a "Needs internet" note. Tests check all of this.

## Layout

```
index.html               shell + script tags (order matters)
_headers                 security headers for Cloudflare Pages
src/core/registry.js     Toolbox.register / get / list / groups / category
src/core/categories.js   the only list of sidebar categories (id, name, order)
src/core/storage.js      localStorage wrapper (falls back to memory)
src/core/palette.js      command palette (search popup: /, Ctrl+K / Cmd+K, recents)
src/core/build-info.js   which build this is ("local" in the source; scripts/build.js writes the real one)
src/core/app.js          header bar, sidebar, hash router (#/tool-id), theme, build badge
src/ui/tokens.css        design tokens: colors, spacing, fonts (light + dark)
src/ui/base.css          reset, shell, page layout
src/ui/components.css    one block per component
src/ui/components.js     Toolbox.ui: h, button, copyButton, segmented, checkbox, slider, textarea, panel, textIO, ...
src/tools/<id>/<id>.js   one folder per tool
tests/                   node:test, loads the same files the browser loads
scripts/                 check.js (syntax), build.js (copy to dist/), release.js (version + notes),
                         readme.js (README tool table), screenshot.js (docs/screenshot.png)
docs/                    README banner, screenshot, generated tool icons
.github/                 CI, Dependabot, promote and release workflows, CODEOWNERS
```

## Adding a tool

1. Create `src/tools/<id>/<id>.js` (id is kebab-case). Copy the shape of an existing tool, for example `base64`.
2. Keep pure logic in plain functions and expose them as `logic`. Put DOM code only in `render(container, ui)`.
3. Call `Toolbox.register({ id, name, category, icon, description, keywords, logic, render })`. `category` is an id from `src/core/categories.js`; add a new category there, never a display name in the tool. `icon` is a Lucide name from `src/vendor/lucide/icons.js` (browse lucide.dev/icons; add a missing one from the same version, no emojis). `render` may return a cleanup function. `description` is one plain sentence of at most 72 characters that a non-technical person understands (what it does, not a feature list); a test enforces the length.
4. Add one `<script>` line in `index.html` in the tools block, then run `npm run readme` (regenerates the README tool table and `docs/icons/`). Tests fail if you forget either.
5. Add tests for `logic` in `tests/tools.test.js` (or a new `tests/<id>.test.js`).
6. Run `npm run verify` and open `index.html` from disk to check it.

Text in, text out? Use `ui.textIO(container, { transform })`. That gives input, output, counters, Clear and Copy for free.

Layout: the app is one window high on desktop; only the sidebar scrolls. Put side-by-side panels in `ui.grid` (`.grid-2`/`.grid-3`): they fill the height that is left and always have the same height. Use `panel({ fill: true })` for editors. Never set heights in a tool. A browser test fails if any page scrolls or panels in a row differ in height at 1280x720, 1366x768 or 1920x1080.

## Code style

- ES2017-level JS, IIFE per file, `'use strict'`. Two-space indent (see `.editorconfig`).
- Small functions, clear names, comments say why, not what.
- Build DOM with `ui.h()`; never put user text into `innerHTML`.
- Handle bad input with a clear message in the output, never a thrown error in the UI.
- Accessible by default: real buttons and labels, focus styles from tokens, keyboard works.
- Reuse before you add. No speculative options or abstractions.

## Delivery flow (automatic, phone friendly)

Jannik asks for a feature from the phone; the agent takes it all the way:

1. Branch from `dev`, implement, add tests, run `npm run verify`.
2. Open a PR against `dev` with a conventional commit title and the label `automerge` (set it at creation, e.g. `gh pr create --label automerge`).
3. CI runs. Green: the PR squash merges into dev by itself (dev deploys to toolbox-dev.jannikjordan.de). Red: fix it on the same branch; do not ask Jannik to look until it is green or you are stuck.
4. `promote.yml` opens or updates the PR `dev -> main`. Jannik approves it on the phone.
5. Approval runs the tests again; green merges to main, tags `vYYYY.MM.V` and publishes the release with the zip. Red comments on the PR.

Leave out the `automerge` label when Jannik should review the change on dev first.

## Before you open a PR

- `npm run verify` passes (syntax, tests, build).
- Opened `index.html` via file:// and tried the tool in light and dark mode.
- Screenshot in the PR for UI changes. If the start page changed visibly, run `npm run screenshot` and commit `docs/screenshot.png`.
- One topic per PR. Conventional commit style titles (`feat: add uuid tool`, `fix: ...`).

## Rules for agents

- Never commit secrets. Never push to `main` directly. Do not merge your own PR.
- Ask before adding a dependency, changing the build, or changing these constraints.
- Do not copy the design of `jannikjordan/treemd`; only its logic was ported.
