# Contributing

Issues and pull requests are welcome.

1. `npm install` (and `npm install` in `mcp/`), then `npm run lint`, `npm test` and `npm run build` must pass. If something does not start, `npm run doctor` says what to fix.
2. Keep `shared/` runnable in both Node and the browser.
3. Changes that touch payments (`server/`, `canPay`/`pay` in `shared/sim.js`) need a description of how you tested them, and must keep every safety rail described in the README.
4. New 3D assets must be CC0 or similarly open, added through `scripts/fetch-props.mjs`, and credited in `public/LICENSES.md`.
5. Do not edit `src/vendor/three-ws/`; change it upstream in nirholas/three.ws.
6. After changing `shared/`, run `npm run sync` in `mcp/`. MCP tools stay read-only.

By contributing you agree that your contributions are licensed under the Apache License 2.0.
