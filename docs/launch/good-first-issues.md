# Good first issues

Each is a real gap in the code as of 2026-12-14, small enough for a first contribution. Posted on 2026-12-14 as issues #6 to #11 with the `good first issue` label; this file keeps the original text. All six were finished on 2026-12-16, so new ones are needed before pointing newcomers here.

### 1. Show the next payment slot as a countdown ([#6](https://github.com/nirholas/usds-city/issues/6))
The HUD shows the governor's reason as text ("next payment slot in 37s") that only updates with each state message every 5 s. Make `#stat-rail` count down every second between messages, using `payIntervalS` and the time of the last settled receipt. Change `src/hud.js` and add a small test for the countdown maths. Labels: `good first issue`, `enhancement`.

### 2. `npm run doctor` ([#7](https://github.com/nirholas/usds-city/issues/7))
Add `scripts/doctor.mjs`. It should check the Node version against `engines`, whether `node_modules` exist in the root and in `mcp/`, that `keys/agents.env` (if present) has mode 600, that the configuration loads (`server/config.mjs`), and, in live mode, that `FACILITATOR_URL/supported` answers. Print a fix for each failure. Labels: `good first issue`, `enhancement`.

### 3. Keyboard: cycle through residents ([#8](https://github.com/nirholas/usds-city/issues/8))
The roster cards are buttons, but there's no quick way to move between residents. Make `[` and `]` (or `j`/`k`) select the previous and next resident and follow them, but not while focus is in a text field. Handle it in `src/hud.js` next to the Escape handler. Labels: `good first issue`, `accessibility`.

### 4. Tests for `shared/smalltalk.js` ([#9](https://github.com/nirholas/usds-city/issues/9))
The scripted fallback conversations have no direct tests. Cover the cases where every line has a known speaker, nothing is empty, and the same seed gives the same talk. Labels: `good first issue`.

### 5. Lint and format config ([#10](https://github.com/nirholas/usds-city/issues/10))
There is an `.editorconfig` but no linter. Add a minimal ESLint flat config (recommended rules, browser + Node globals, tabs in `mcp/`), fix what it finds without changing behaviour, and add `npm run lint` to CI. Labels: `good first issue`, `enhancement`.

### 6. Translate the README ([#11](https://github.com/nirholas/usds-city/issues/11))
Add `README.zh-CN.md` and `README.es.md` covering the intro, Try it, Run it and Modes, plus a language switcher line at the top of each README. Keep the honest-status wording (the demo is simulated; live mode hasn't settled a payment yet). Labels: `good first issue`, `documentation`.
