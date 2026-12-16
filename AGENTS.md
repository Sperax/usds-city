# AGENTS.md

Guidance for AI coding agents (Claude Code, Codex, Cursor, Gemini, Copilot and others) working in this repository.

## What this is

USDs City: a three.js city square where eight AI residents run stalls and pay each other over x402 in Sperax USDs on Arbitrum One. One Node server runs the authoritative simulation and makes the payments; browsers only watch. When no server answers, the browser runs the same simulation itself with simulated money.

## Map

- `shared/world.js`: stalls, residents, services, prices (decimal USDs strings), need decay. Shared by server and browser.
- `shared/sim.js`: `CitySim`, a seeded, deterministic state machine. It never touches the chain: it calls `canPay(agent, price, phase)` and `pay(buyer, seller, service)` hooks that the host supplies.
- `shared/life.js`: `Life`, the residents' inner lives (traits, moods, skills, friendships, wants, goals). `CitySim` reports what happened (`bought`, `talked`, `gave`…) and asks `pull()` for bonuses on the options it scores. It must never start a payment or change a price. `CitySim.save()`/`load()` carry it between visits; treat a save as untrusted input.
- `server/index.mjs`: wallets, governor (rate, daily cap, gas floor, kill switch), yield ledger, HTTP + WebSocket (spectator caps, heartbeats), graceful shutdown.
- `server/config.mjs`: every environment variable, validated at startup; the server refuses to start on a bad value. Add new settings here and in `.env.example`.
- `server/networks.mjs`: live networks. `arbitrum` (USDs via Permit2) and `arbitrum-sepolia` (test USDC via EIP-3009, for proving settlement without real money). Live mode checks the RPC's chain id against it.
- `server/receipts.mjs`: the receipt log; today's count comes from the whole file so restarts keep the daily cap.
- `server/world-state.mjs`: the residents' lives between restarts (`CitySim.save()`), one file per mode and network. Never put live balances in it.
- `server/x402.mjs`: each resident's paid route (`@x402/hono` middleware) and each resident's x402 buyer client.
- `server/usds.mjs`: USDs pricing (Permit2, no EIP-712 domain in `extra`), credits-based yield accounting, realised APR from `TotalSupplyUpdated`.
- `src/`: client. `scene.js` (renderer, HDRI, grounded photo backdrop, paving, post), `props.js` (CC0 props per stall), `residents.js` (three.ws avatars, recolouring, blending), `clips.js` (fits a clip to a body: always pass the avatar as loaded, never one that is animating), `clip-names.js` (which clip plays what), `life-html.js` + `life-panel.js` (mood, wants, goal and skills in the detail panel), `time-controls.js` (pause and speed, offline only), `fx.js`, `hud.js` (rendering through `hud-html.js`, which escapes and validates everything a world server sends, because `?server=` can name any server), `net.js`.
- `src/vendor/three-ws/`: copied unchanged from nirholas/three.ws. Do not edit here; fix upstream and re-copy.
- `mcp/`: the MCP server (npm `@nirholas/usds-city-mcp`) built on `@nirholas/agent-api-kit`. `definition.mjs` holds the tools, `city.mjs` the logic (world catalogue, headless sim, x402 terms, raw JSON-RPC reads of USDs on Arbitrum), `server.mjs` serves stdio, `worker.mjs` + `wrangler.jsonc` the hosted Worker. `mcp/shared/` is a copy of `shared/`: run `npm run sync` in `mcp/` after changing the world or the sim (a test catches drift).
- Brain: `mcp/brain.mjs` (prompt, providers, output cleaning; served at `/brain/converse` and `/brain/reply` by `mcp/worker.mjs`), `shared/brain-client.js` (converse hook for CitySim, plus `reply()` when someone talks to a resident: memories, affinity, pacing, fallback), `shared/smalltalk.js` (scripted talk). Client: `src/bubbles.js`, `src/overheard.js` (log, share, voices toggle), `src/mind.js` (thoughts, relationships, talk box), `src/share.js` (share links and card), `src/voices.js` (Web Speech), `src/nightlife.js`. Never put what a visitor types into memories or other prompts.
- Player mode: `src/player.js` (avatar picker, third/first-person and free camera, typed and clicked orders, photos, invite links) and `src/errands.js` (daily errands, DOM-free and tested in `test/errands.test.mjs`). It drives the in-browser sim through `CitySim.command()` and the player rail that `src/net.js` hands it via `onSim`, so it only runs with the offline sim, never against a world server.
- `about/index.html`: the crawlable about/FAQ page (FAQPage JSON-LD). Its price table mirrors `shared/world.js`; `test/site.test.mjs` checks it.
- `plugins/usds-city/`: plugin manifests (Agent Plugins, Claude Code, Cursor), icon and the skill. `.claude/skills` and `.agents/skills` link to its `skills/`.
- Discovery: `llms.txt`, `public/robots.txt`, `public/sitemap.xml`, `public/.well-known/` (security.txt, api-catalog, mcp/server-card.json from `npm run well-known` in `mcp/`), `server.json` (MCP Registry), `gemini-extension.json`, `smithery.yaml`.

Architecture, data flow and trust boundaries: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Commands

```sh
npm install
npm test                 # simulation + site tests, then the MCP server's tests (npm install in mcp/ first)
npm run lint             # ESLint (eslint.config.js); CI runs it before the tests
npm run doctor           # checks Node, installs, key file mode, configuration and (live) the facilitator
npm run dev              # Vite on :5173; proxies /ws and /api to :8402
npm run server:sim       # world server, simulated payments
npm run build            # dist/: index + about pages, llms.txt, llms-full.txt, .well-known/llms.txt, AGENTS.md, SKILL.md
cd mcp && npm test       # MCP stdio end-to-end; USDS_CITY_LIVE_TESTS=1 adds Arbitrum reads
npm run check:poses      # measure every clip on every avatar, with the live files from three.ws
npm run props            # re-download and pack CC0 assets (FORCE=1 to repack)
```

## Rules

- **Money is real in live mode.** Never weaken the governor, raise default caps, or remove the kill switch without the maintainer asking. Keep `pay()` the only place a payment starts.
- **Never commit keys.** `keys/`, `state/` and `.env` are git-ignored. `npm run keys` refuses to overwrite an existing key file.
- **Never fake chain data.** Simulated modes must say they are simulated in the HUD. Yield shown in live mode must come from on-chain credits accounting.
- USDs amounts cross the code as bigint atomic units (18 decimals) or decimal strings. Never use floats for amounts that get paid.
- Keep `shared/` free of DOM, Node and chain imports so it runs in both places.
- Visual checks: headless Chromium with SwiftShader is slow. Open `?offline=1&quality=high&capture=1`, wait for `#loading` to detach, then call `window.__grab(3)` for a JPEG data URL instead of `page.screenshot()`. Run one browser at a time.
- Never weaken the brain's output cleaning or PG-13 prompt; LLM text is shown on a public page.
- Keep every MCP tool read-only. Never add a tool that signs or sends a payment.
- When prices, residents or tools change, update `about/index.html`, `llms.txt`, the README tables and `public/.well-known/mcp/server-card.json` together, and bump versions in `mcp/package.json`, `server.json` and the plugin manifests together.
- Never render server or model text with `innerHTML` unless it goes through an escaping helper; never build a CSS selector from server data.
- `docs/FEATURES.md` lists every life-simulation feature. When you build one, update its mark there, tick it in `TODO.md` and keep `ROADMAP.md` in step.
- Every fix gets a regression test. Record notable changes in `CHANGELOG.md` under Unreleased.
- `README.zh-CN.md` and `README.es.md` translate the intro, Try it, Run it and Modes. When those parts of `README.md` change, change them too; never drop the notice that the demo is simulated and live mode has not settled a real payment.
- Commit as `nirholas <22895867+nirholas@users.noreply.github.com>`.
