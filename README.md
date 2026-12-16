# Toolbox

Small browser tools that run fully offline. Nothing is uploaded.

**Tools:** Base64, Change text case, Clean up lines, Compare two lists, Compare two texts, Cron explainer, CSV editor, CSV to SQL, Hash generator, JSON / YAML / XML, JSON formatter, Markdown editor, Markdown folder tree, Merge and split PDFs, Passphrase generator, Password generator, QR code, Resize an image, SQL formatter, Subnet calculator, Timestamp converter, URL encode, UUID generator, Wrap every line, XML formatter.

## Use

- **Locally:** download the zip from [Releases](../../releases), unzip, double-click `index.html`. No install, no Node.
- **Online:** [toolbox.jannikjordan.de](https://toolbox.jannikjordan.de) (production, `main`). Staging: [toolbox-dev.jannikjordan.de](https://toolbox-dev.jannikjordan.de) (`dev`). Hosted on Cloudflare Pages.

## Develop

Node 20+ is only needed for checks and tests (CI runs Node 20, 22, 24 and 26). Chrome, if installed, runs a headless smoke test; set `CHROME_BIN` to point at another Chromium.

```sh
npm run verify   # syntax check, tests, build to dist/
```

Open `index.html` in a browser to see changes. See [AGENTS.md](AGENTS.md) for structure, conventions and how to add a tool.

## Branches, CI and releases

```
feature branch --PR--> dev --auto PR--> main --auto--> tag vYYYY.MM.V + GitHub release (zip)
                        |                 |
               toolbox-dev.jannikjordan.de  toolbox.jannikjordan.de
```

- **main** is the default branch (what visitors see) and production. **dev** is staging. Open feature PRs against dev.
- **CI** (`ci.yml`): syntax check, tests on Node 20/22/24/26, headless Chrome smoke test, build and zip check. `ci-ok` is the one required check.
- **Dependabot** (`dependabot.yml`): security fixes as soon as an advisory appears (PR against main, needs your approval like a release, then main is merged back into dev), all other bumps in one weekly PR on Monday against dev. CI merges them into dev when green, same as any PR into dev with the `automerge` label (for agent PRs). With zero npm dependencies, this mostly bumps GitHub Actions.
- **Promote** (`promote.yml`): when dev has new commits, keeps one open PR dev to main.
- **Release** (`release.yml`): when the code owner approves that PR, it runs the test suite and build on the approved commit. Green (and `ci-ok` green): it merges, tags `vYYYY.MM.V` (V counts up within the month), writes release notes from the commit subjects and publishes `toolbox-vYYYY.MM.V.zip`. Red: it comments on the PR and nothing merges.
- Use conventional commit titles (`feat:`, `fix:`, `chore(deps):`), they become the release note sections.

## Deploy

- **Cloudflare Pages:** build command `npm run build`, output directory `dist`, production branch `main`, preview branch `dev`.
- **Release zip:** automatic, see above. A manual run is possible under Actions, Release, Run workflow.

## Links

- Source: [github.com/jannikjordan/toolbox](https://github.com/jannikjordan/toolbox)
- Author: [@jannikjordan](https://github.com/jannikjordan)
