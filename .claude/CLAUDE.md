@../AGENTS.md

## Claude Code notes

- Read AGENTS.md above first; it is the source of truth for all agents.
- Verify with `npm run verify`. To see the UI, open `index.html` directly (file://), no dev server.
- Headless check: `google-chrome --headless=new --screenshot=shot.png --window-size=1280,820 "file://$PWD/index.html#/<tool-id>"`.
- Keep changes small and in one PR per topic. No subagent swarms or multi-round reviews needed here.
