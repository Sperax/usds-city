# usds-city — agent ledger
Last run: 2026-12-14 · Status: in progress

## Project
USDs City is a three.js web app plus a Node world server. AI residents of a photographed Hamburg square run stalls and pay each other over x402 in Sperax USDs on Arbitrum One. A separate MCP server package (`mcp/`, npm `@nirholas/usds-city-mcp`) also runs as a Cloudflare Worker, which hosts the LLM "brain". The site is static on Cloudflare Pages and runs a labelled in-browser simulation. Stack: Node ≥ 22, Vite 8, three 0.187, `@x402/*` 2.33, viem, Hono, ws. Build: `npm ci && (cd mcp && npm ci) && npm test && npm run build`. Run: `npm run dev` + `npm run server:sim`.

## Done
- Security: server config is validated at startup (`server/config.mjs`). Before this, a safety limit that didn't parse (for example `MAX_PAYMENTS_PER_DAY=720/day`) became NaN and silently switched off the daily cap or rate limit in live mode. Unknown `WORLD_MODE` values are rejected, and all problems are listed in one error.
- Correctness: on restart, today's payment count is rebuilt from the whole receipt log (`server/receipts.mjs`). It used to come from the last 200 lines only, which reset the daily cap. Corrupt receipt lines are skipped instead of crashing startup, and simulated visitor purchases no longer count toward the residents' cap.
- Security: fixed XSS in the HUD. `?server=` can point the page at any world server, and receipt hashes, wallet addresses, ids and need values reached `innerHTML`/`style` unescaped. Rendering now goes through `src/hud-html.js`, which escapes text, checks the exact shape of hashes and addresses before linking them, and clamps numbers. DOM lookups no longer build CSS selectors from server data.

- Security: MCP world-server reads (`get_world_state`, `get_receipts`, `get_payment_terms`) refuse redirects, metadata and link-local hosts (169.254.0.0/16, metadata.google.internal, fd00:ec2::254, 100.100.100.200), URLs with credentials, and replies over 2 MB. A hostile "world server" could otherwise redirect a locally installed MCP server to cloud instance metadata. MCP version bumped to 1.1.2 in every manifest (not published).
- Reliability: WebSocket spectators get a 4 KB inbound frame cap (the `ws` default was 100 MB), a connection cap (`MAX_SPECTATORS`, default 500), back-pressure (a reader more than 2 MB behind is dropped), and 30 s heartbeats. SIGTERM/SIGINT stop new payments, wait up to 100 s for a payment in flight, save the yield ledger, then close.
- Correctness: `toAtomic` refused nothing past 18 decimals; viem's parseUnits silently rounded `0.1234567890123456789`. It now rejects it.
- Tests: `test/usds.test.mjs` (exact conversion, 2000-case round-trip property test, Permit2 offer shape, yield accounting, APR maths with a fake chain) and `test/x402-offer.test.mjs` (every resident's route answers 402 with the right USDs offer, against a stand-in facilitator).
- CI: actions pinned to the v4 commit SHAs, 20-minute timeout. `.env.example` covers every variable, `.editorconfig` matches the code (tabs in `mcp/`), and the README config table is complete.
- DX: CHANGELOG.md (Keep a Changelog), reconstructed from git history and the v0.1.0 release.

## Verified
- `npm test`: all root and MCP tests pass (new: `test/server-config.test.mjs`, `test/hud-html.test.mjs`, `test/server.e2e.test.mjs`, which boots the real server, `mcp/test/world-server.test.mjs`).
- `npm audit --omit=dev`: 0 vulnerabilities in the root and in `mcp/`.
- `npm run build` succeeds.
- `MAX_PAYMENTS_PER_DAY=720/day node server/index.mjs` exits 1 with the problem listed. With defaults it starts in sim mode (~35 s on this box) and `/api/state` reports cap 720 and interval 120 s.

## Failed

## Skipped

## Awaiting owner
- Branch `player-mode` (pushed `e176a05`, plus 8 unpushed commits in the peer session's clone `~/usds-city`) has not been merged into main. Left untouched: it belongs to another session. Merge it, or delete it once its work has landed.

## Backlog

## Ideas for other repos
- `server/config.mjs` pattern: validate every numeric safety limit and fail fast; never `Number(env.X || default)`.
