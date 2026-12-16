# usds-city — agent ledger
Last run: 2026-12-15 · Status: done; publish/deploys await owner

## Project
USDs City is a three.js web app plus a Node world server. AI residents of a photographed Hamburg square run stalls and pay each other over x402 in Sperax USDs on Arbitrum One. A separate MCP server package (`mcp/`, npm `@nirholas/usds-city-mcp`) also runs as a Cloudflare Worker, which hosts the LLM "brain". The site is static on Cloudflare Pages and runs a labelled in-browser simulation. Stack: Node ≥ 22, Vite 8, three 0.187, `@x402/*` 2.34, viem, Hono, ws. Build: `npm ci && (cd mcp && npm ci) && npm test && npm run build`. Run: `npm run dev` + `npm run server:sim`. Live: `WORLD_MODE=live [NETWORK=arbitrum-sepolia] npm run server` with `keys/agents.env` and a USDs x402 facilitator.

## Done
- Security (5ea5217): server config is validated at startup (`server/config.mjs`). A safety limit that didn't parse (`MAX_PAYMENTS_PER_DAY=720/day`) used to become NaN and silently switch off the daily cap or rate limit in live mode. Unknown `WORLD_MODE` values are rejected, and every problem is listed in one error.
- Correctness (5ea5217): on restart, today's payment count is rebuilt from the whole receipt log (`server/receipts.mjs`), not the last 200 lines, so restarts no longer reset the daily cap. Corrupt lines are skipped instead of crashing startup, and simulated visitor purchases don't count toward the residents' cap.
- Security (5ea5217): fixed XSS in the HUD. `?server=` can point the page at any world server, and receipt hashes, wallet addresses, ids and need values reached `innerHTML`/`style` unescaped. Rendering now goes through `src/hud-html.js`, and DOM lookups no longer build CSS selectors from server data.
- Security (106cd70): MCP world-server reads refuse redirects, metadata and link-local hosts, URLs with credentials, and replies over 2 MB, which closes an SSRF path to cloud instance metadata from local installs. MCP 1.1.2 in every manifest (unpublished).
- Reliability (106cd70): WebSocket frame cap of 4 KB (the `ws` default was 100 MB), `MAX_SPECTATORS`, slow readers dropped past 2 MB buffered, 30 s heartbeats. Graceful SIGTERM/SIGINT: no new payments, wait for one in flight, save the yield ledger, exit.
- CI/DX (2a4d8be): actions pinned to v4 commit SHAs, job timeout, complete `.env.example`, `.editorconfig` matching the code, full README config table. CHANGELOG.md (106cd70).
- Correctness + tests (483baa4): `toAtomic` rejects amounts past the token's decimals (viem rounded them silently). New tests: exact conversion, a 2000-case round-trip property test, the Permit2 offer shape, yield accounting, APR maths, and every resident's real 402 offer against a stand-in facilitator.
- SEO (967a726): one h1 per page (the noscript fallback duplicated it), a real `404.html` (Pages was answering every unknown path with the home page and a 200), and removed a false "MCP Registry" badge (not listed there yet). Tests for each.
- Accessibility (ee15d52): canvas `role=img` with a description, a polite live region for receipts, `aria-expanded` on the feed toggle, visible focus outlines, reduced motion, Escape closes the resident panel.
- Docs (1ad662b): `docs/ARCHITECTURE.md` (mermaid flow, components, trust-boundary table), CODE_OF_CONDUCT, SUPPORT, ROADMAP, PR template, feature-request form, `.cursor/rules/agents.mdc`; AGENTS.md updated.
- Launch (13f578f): `docs/launch/LAUNCH_KIT.md` (copy blocks, Show HN, Product Hunt, Reddit, thread, LinkedIn, article outlines, video script, entries for five verified awesome-lists, directory submissions, checklist) and `docs/launch/good-first-issues.md` (six real issues). Nothing posted.
- Feature (cc3abf8): testnet live mode. `NETWORK=arbitrum-sepolia` pays in Circle's test USDC (EIP-3009) on Arbitrum Sepolia through the USDs facilitator, so real x402 settlement can be proven without real money. Live mode checks the RPC's chain id against `NETWORK` and refuses to start on a mismatch. The HUD shows TESTNET and links only to allowlisted explorers. `/api/state` names the network and currency.
- MCP (this commit): `get_world_state` reports the server's currency and network instead of always saying USDs.

- API: the world server serves `/openapi.json` (OpenAPI 3.1). In live mode it lists every paid x402 route with `x-payment-info` (price, asset, network), the field x402 registries read. Tested in sim mode (e2e) and live mode (unit).

- UI (13a8181 + this commit): `[hidden]` always wins; compact footer and feed header on phones; receipt rows switch to two columns under 900 px. `scripts/check-ui.mjs` (`npm run check:ui`) reruns the browser checks; Playwright stays optional.

- Release prep (0d0a933): CHANGELOG `[0.2.0] - 2026-12-15 (MCP server 1.2.0)`, package.json/lockfile/CITATION at 0.2.0. Not tagged: the release waits for the npm publish below.
- Player mode merged (5c7b097): `src/player.js` from branch `player-mode` (walk the square as a three.ws avatar, typed and clicked orders). It also brought two sim fixes: owners queueing at each other's stalls deadlocked, and a reply meant for a visitor slot's previous occupant was still shown. Its markup escapes names and labels; it only attaches to the offline sim. Documented in README, AGENTS.md, llms.txt (4c488fe).
- Daily cap (5e3da13): only receipts of the current mode and network count toward today's cap (backlog item 6), with a test.
- Repo: Discussions enabled; good-first-issues posted as #6–#11 and linked from `docs/launch/good-first-issues.md`.
- Dependencies: merged Dependabot #3 (`@x402/*` 2.34 and the minor/patch group) and #5 (n8ao 2.1.1). Closed #4 (hono 5): `@x402/hono` 2.34 declares `hono <5`, so it would run the payment middleware outside its supported range. #1/#2 (actions v7) stay open while Actions is billing-locked.
- Merged branch `talk-share-voices` (another session's, 0701db9): Talk box, shareable `?talk=` cards, voices, MCP `ask_resident`. Reviewed before merging: shared-link fields are clipped and escaped (speaker index forced to 0/1); `/brain/reply` shares the converse route's per-IP limiter, caps input at 200 chars and 6 history turns, never sends blocked words to a model, and filters replies with the same `cleanLine`. MCP version unified at 1.2.0 (1.1.2 was never published); kept main's MCP lockfile (agent-api-kit 0.4.0).
- GPC: no analytics, ads or trackers anywhere in the site, so nothing to gate (clean under the 2026-12-15 GPC sweep spec).

- Issues #6 to #11 (2026-12-16): rail countdown and `[` `]` keys (`src/hud.js`, `test/hud.test.mjs`), offline governor text (`src/net.js`), `npm run doctor`, smalltalk tests, ESLint in CI, README in zh-CN and es. #1 and #2 (actions v7) are merged.

## Verified
- 2026-12-16: lint clean, `npm test` passes, build succeeds. In a real browser, with the real page, HUD and offline sim but without the 3D scene: the countdown ticked once a second through four payments without jumping back, and `[` `]` `j` `k` worked, staying inert in a text field or with a dialog open. On the full page (drawing turned off, because this box renders too slowly) the camera moved to the selected resident on every `[` and `]` press. CI itself stays unproven while Actions is billing-locked.
- 2026-12-15 with the dependency upgrades: `npm test` 54 root + 13 MCP pass (2 MCP tests skip: they need live Arbitrum RPC); `npm run build` succeeds; no peer-dependency overrides.
- `npm test`: 52 root tests + 13 MCP tests pass. New suites: `test/server-config.test.mjs`, `test/hud-html.test.mjs`, `test/server.e2e.test.mjs` (boots the real server: hello frame, 1009 on oversize frames, 1013 past the spectator cap, clean SIGTERM, bad config exits 1), `test/usds.test.mjs`, `test/x402-offer.test.mjs`, `test/networks.test.mjs` (including a live-mode wrong-chain refusal against a fake RPC), `mcp/test/world-server.test.mjs`.
- `npm audit --omit=dev`: 0 vulnerabilities in the root and in `mcp/`.
- `npm run build` succeeds, and `dist/` contains 404.html and every discovery file.
- With defaults the server starts in sim mode (~35 s on this box) and `/api/state` reports cap 720 and interval 120 s. A real Arbitrum read returned APR 3.11 %.
- Browser (`scripts/check-ui.mjs`, Playwright + SwiftShader, against `vite preview`): 13/13 checks pass. Loading clears, OFFLINE SIM badge, 8 resident cards, clicking a card opens Mara's panel, Escape closes it, feed toggle reports aria-expanded, the about page has one h1, no horizontal overflow at 390 px, no console errors on any page. The screenshots showed two layout bugs, both fixed in 13a8181: the facilitator-gas row was visible outside live mode (a class display beat `[hidden]`), and on phones the footer ran into the panels. A follow-up DOM measurement at 390 px confirmed the gas row is hidden, the footer is one line, and receipt rows lay out in two columns with nothing overflowing.

## Failed
- First two browser runs: headless Chromium under SwiftShader, at a load average of 50 to 80 from other sessions, could not screenshot the WebGL page within 4 to 5 minutes (one was killed with SIGKILL when the session ended). Fixed by freezing the render loop before each screenshot (`?capture=1` hook); the third run passed.
- Not run: a real testnet settlement. It needs funded test wallets and a running facilitator (see Awaiting owner).

## Skipped
- Smart-contract checks → no contracts in this repo.
- CLI checklist → no CLI beyond npm scripts.
- i18n of the app and PWA offline → low value for a live-data 3D demo; `site.webmanifest` already exists.
- Major upgrades of GitHub Actions (v4 → v7) → first declined because CI can't run while Actions is billing-locked; merged on 2026-12-16 at the owner's request (checkout 7.0.1, setup-node 7.2.0, pinned by SHA). Still unproven until CI runs.
- Telemetry/analytics → not added: owner decision.
- FUNDING.yml → not added: owner decision (GitHub Sponsors or not).

## Awaiting owner
1. **Redeploy the site.** The HUD XSS fix, player mode and Talk/Share aren't live until then (the Talk box needs item 2's Worker for LLM replies; it falls back to scripted answers). Needs the Cloudflare token in `~/.config/forklift-simulator/cloudflare.env`:
   `cd <repo> && npm ci && npm run build && set -a && . ~/.config/forklift-simulator/cloudflare.env && set +a && npx wrangler@4 pages deploy dist --project-name usds-city --branch main`
2. **Publish MCP 1.2.0 and redeploy the Worker** (SSRF hardening, currency in `get_world_state`, `ask_resident`, `/brain/reply` for the Talk box): `cd mcp && npm publish --access public && npx wrangler deploy`. Needs npm login as nirholas and the Cloudflare token.
3. **MCP Registry:** `mcp-publisher login github` (device code), then `mcp-publisher publish` from the repo root.
4. **First real settlement, on testnet:** run the USDs facilitator with `ENABLE_ARBITRUM_SEPOLIA=true TESTNET_ONLY=true` and a Sepolia-ETH-funded key; `npm run keys`; fund each resident at faucet.circle.com (Arbitrum Sepolia USDC); then `WORLD_MODE=live NETWORK=arbitrum-sepolia FACILITATOR_URL=http://127.0.0.1:3402 npm run server`. Needs test funds only.
5. **Social preview:** upload `public/og.jpg` in Settings → General (there's no API for it). Discussions and the issues are done.
6. **Launch posts and listings:** everything in `docs/launch/LAUNCH_KIT.md` (Show HN, Product Hunt, Reddit, X/Bluesky/Farcaster, awesome-list PRs, Smithery/Glama/PulseMCP/mcp.so).
7. **Release v0.2.0** once 1 and 2 are done (CHANGELOG already has the `[0.2.0]` section): `git tag v0.2.0 && git push origin v0.2.0 && gh release create v0.2.0 --title v0.2.0 --notes "$(awk '/^## \[0.2.0\]/{f=1;next} /^## /{f=0} f' CHANGELOG.md)"`.
8. **The facilitator itself** (`x402.sperax.io`) was down as of 2026-12-13: it runs on Cloud Run and GCP is gone. Live mode needs a reachable facilitator. A Cloudflare Worker port exists in three.ws `cloudflare/x402-facilitator`.
9. **Delete merged branches** (the classifier blocked the agent): `git push origin --delete player-mode talk-share-voices`. Both are merged into main (5c7b097, d4d591f).
10. **Auto-mode classifier** blocked `npm publish` from the agent on 2026-12-15, so items 1, 2, 3 and 7 have to be run by the owner (or approved). The MCP Registry step needs npm 1.2.0 published first.
11. **Browser check of n8ao 2.1.1, player mode and Talk/Share:** tests and build pass, but repeated machine restarts killed every SwiftShader run before it finished. Run `npm run build && npx vite preview --port 4173 & npm run check:ui` on a machine with a GPU before redeploying.

## Backlog
Ranked by impact/effort.
1. (High/Med) Prove testnet settlement end to end in CI against an Arbitrum Sepolia fork (needs Foundry anvil; installing it was blocked by the permission classifier on this box).
2. (High/Low) Hosted world server in sim mode, so the public site shows a server simulation and other agents can use `get_world_state` without running anything.
5. (Med/Med) Run `scripts/check-ui.mjs` in CI once Actions is available, and keep its screenshots as visual-regression baselines.

## Ideas for other repos
- `server/config.mjs` pattern: validate every numeric safety limit and fail fast; never `Number(env.X || default)`.
- `src/hud-html.js` pattern: pure HTML builders for anything a remote server can influence, with an XSS regression test that feeds hostile values.
- `mcp/city.mjs` `getJson`: `redirect: 'manual'`, a metadata/link-local host denylist and a reply-size cap for any tool that fetches a user-supplied URL.
- Chain-id guard at startup for anything with mainnet/testnet modes.
- Tests that boot the real server as a child process (`test/server.e2e.test.mjs`) catch wiring bugs unit tests miss.
