# AGENTS.md

Guidance for AI coding agents (Claude Code, Codex, Cursor, Gemini, Copilot and others) working in this repository.

## What this is

USDs City: a three.js city square where eight AI residents run stalls and pay each other over x402 in Sperax USDs on Arbitrum One. One Node server runs the authoritative simulation and makes the payments; browsers only watch. When no server answers, the browser runs the same simulation itself with simulated money.

## Map

- `shared/world.js`: stalls, residents, services, prices (decimal USDs strings), need decay. Shared by server and browser.
- `shared/sim.js`: `CitySim`, a seeded, deterministic state machine. It never touches the chain: it calls `canPay(agent, price, phase)` and `pay(buyer, seller, service)` hooks that the host supplies.
- `server/index.mjs`: config, wallets, governor (rate, daily cap, gas floor, kill switch), yield ledger, receipts, HTTP + WebSocket.
- `server/x402.mjs`: each resident's paid route (`@x402/hono` middleware) and each resident's x402 buyer client.
- `server/usds.mjs`: USDs pricing (Permit2, no EIP-712 domain in `extra`), credits-based yield accounting, realised APR from `TotalSupplyUpdated`.
- `src/`: client. `scene.js` (renderer, HDRI, grounded photo backdrop, paving, post), `props.js` (CC0 props per stall), `residents.js` (three.ws avatars, retargeted clips, recolouring), `fx.js`, `hud.js`, `net.js`.
- `src/vendor/three-ws/`: copied unchanged from nirholas/three.ws. Do not edit here; fix upstream and re-copy.

## Commands

```sh
npm install
npm test                 # headless simulation test (node:test)
npm run dev              # Vite on :5173; proxies /ws and /api to :8402
npm run server:sim       # world server, simulated payments
npm run build            # dist/ (also writes llms.txt, llms-full.txt, .well-known/llms.txt)
npm run props            # re-download and pack CC0 assets (FORCE=1 to repack)
```

## Rules

- **Money is real in live mode.** Never weaken the governor, raise default caps, or remove the kill switch without the maintainer asking. Keep `pay()` the only place a payment starts.
- **Never commit keys.** `keys/`, `state/` and `.env` are git-ignored. `npm run keys` refuses to overwrite an existing key file.
- **Never fake chain data.** Simulated modes must say they are simulated in the HUD. Yield shown in live mode must come from on-chain credits accounting.
- USDs amounts cross the code as bigint atomic units (18 decimals) or decimal strings. Never use floats for amounts that get paid.
- Keep `shared/` free of DOM, Node and chain imports so it runs in both places.
- Visual checks: headless Chromium with SwiftShader is slow. Open `?offline=1&quality=high&capture=1`, wait for `#loading` to detach, then call `window.__grab(3)` for a JPEG data URL instead of `page.screenshot()`. Run one browser at a time.
- Commit as `nirholas <22895867+nirholas@users.noreply.github.com>`.
