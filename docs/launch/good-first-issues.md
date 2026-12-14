# Good first issues (drafts)

Each is a real gap in the code as of 2026-12-14, small enough for a first contribution. The owner can paste these into GitHub issues with the `good first issue` label.

### 1. World server: serve `/openapi.json` for `/api/state` and `/api/receipts`
The hosted Worker has an OpenAPI document, but the world server (`server/index.mjs`) does not describe its own HTTP API. Add a static OpenAPI 3.1 document for `GET /health`, `GET /api/state` and `GET /api/receipts`, serve it at `/openapi.json`, and add a test in `test/server.e2e.test.mjs` that fetches it. Labels: `good first issue`, `documentation`.

### 2. `npm run doctor`
Add `scripts/doctor.mjs`. It should check the Node version against `engines`, whether `node_modules` exist in the root and in `mcp/`, that `keys/agents.env` (if present) has mode 600, that the configuration loads (`server/config.mjs`), and, in live mode, that `FACILITATOR_URL/supported` answers. Print a fix for each failure. Labels: `good first issue`, `enhancement`.

### 3. Keyboard: cycle through residents
The roster cards are buttons, but there's no quick way to move between residents. Make `[` and `]` (or `j`/`k`) select the previous and next resident and follow them, but not while focus is in a text field. Handle it in `src/hud.js` next to the Escape handler. Labels: `good first issue`, `accessibility`.

### 4. Tests for `shared/smalltalk.js`
The scripted fallback conversations have no direct tests. Cover the cases where every line has a known speaker, nothing is empty, and the same seed gives the same talk. Labels: `good first issue`.

### 5. Lint and format config
There is an `.editorconfig` but no linter. Add a minimal ESLint flat config (recommended rules, browser + Node globals, tabs in `mcp/`), fix what it finds without changing behaviour, and add `npm run lint` to CI. Labels: `good first issue`, `enhancement`.

### 6. Translate the README
Add `README.zh-CN.md` and `README.es.md` covering the intro, Try it, Run it and Modes, plus a language switcher line at the top of each README. Keep the honest-status wording (the demo is simulated; live mode hasn't settled a payment yet). Labels: `good first issue`, `documentation`.
