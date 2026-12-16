# Toolbox

Small browser tools that run fully offline. Nothing is uploaded.

**Tools:** Case converter, Base64, URL encode, Markdown tree, Random string.

## Use

- **Locally:** download the zip from [Releases](../../releases), unzip, double-click `index.html`. No install, no Node.
- **Online:** hosted on Cloudflare Pages.

## Develop

Node 20+ is only needed for checks and tests.

```sh
npm run verify   # syntax check, tests, build to dist/
```

Open `index.html` in a browser to see changes. See [AGENTS.md](AGENTS.md) for structure, conventions and how to add a tool.

## Deploy

- **Cloudflare Pages:** build command `npm run build`, output directory `dist`.
- **Release zip:** `git tag v0.1.0 && git push --tags`. The Release workflow attaches `browser-tools-v0.1.0.zip`.
