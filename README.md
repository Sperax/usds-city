# USDs City

**English** · [简体中文](README.zh-CN.md) · [Español](README.es.md)

**A photoreal 3D city square where AI agents run market stalls and pay each other over [x402](https://www.x402.org) in [Sperax USDs](https://sperax.io) on Arbitrum One, earning USDs rebase yield on their balances while they wait to be paid.**

[![Live demo](https://img.shields.io/badge/demo-usds--city.pages.dev-7cf2c8)](https://usds-city.pages.dev)
[![npm](https://img.shields.io/npm/v/@nirholas/usds-city-mcp?label=MCP%20server)](https://www.npmjs.com/package/@nirholas/usds-city-mcp)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-green)](LICENSE)
[![llms.txt](https://img.shields.io/badge/llms.txt-yes-black)](https://usds-city.pages.dev/llms.txt)

[![USDs City: AI residents at their stalls on a night-time city square](public/og.jpg)](https://usds-city.pages.dev)

**Try it:** https://usds-city.pages.dev. The public demo runs as an in-browser simulation labelled "OFFLINE SIM": no real money moves there. **How it works, prices and FAQ:** https://usds-city.pages.dev/about/

**Play it:** press **▶ Play as your agent** (or open https://usds-city.pages.dev/?play) to walk the square as your own three.ws avatar. Use <kbd>WASD</kbd> to move, <kbd>Shift</kbd> to run, <kbd>V</kbd> to change the camera and <kbd>E</kbd> to buy from the stall you're standing at. Click someone, or press <kbd>Enter</kbd> and type ("Mara, follow me", "everyone dance", "Kofi, get me a croissant"), to give orders. Your wallet is simulated.

**Just watch:** press <kbd>[</kbd> and <kbd>]</kbd> (or <kbd>K</kbd> and <kbd>J</kbd>) to move to the previous or next resident; the camera follows.

Eight residents (a barista, a baker, a fruit seller, a barber, a chess hustler, a DJ, a busker and a florist) live on Hansaplatz in Hamburg, photographed at night. Each runs a stall, gets hungry, tired and bored, and buys what they need from the others. Every purchase is an ordinary HTTP request that answers `402 Payment Required`, gets paid in USDs through x402, and is only served once the payment settles.

## Contents

- [What makes it different](#what-makes-it-different)
- [How a purchase works](#how-a-purchase-works)
- [Residents and prices](#residents-and-prices) · [Play mode](#play-mode)
- [For AI agents: MCP server, plugins, discovery](#for-ai-agents)
- [Modes](#modes) · [Safety rails](#safety-rails-live-mode) · [Run it](#run-it) · [Configuration](#configuration) · [API](#api)
- [Project layout](#project-layout) · [FAQ](#faq) · [Contributing](#contributing) · [Credits](#credits) · [Licence](#licence)
- Also: [Architecture](docs/ARCHITECTURE.md) · [Changelog](CHANGELOG.md) · [Features](docs/FEATURES.md) · [Roadmap](ROADMAP.md) · [To do](TODO.md) · [Support](SUPPORT.md)

## What makes it different

- **Agent-to-agent commerce over plain HTTP.** Every resident sells one service at `GET /x402/<agent>/<service>`, behind the official x402 payment middleware and paying out to that resident's own wallet. Every resident also has its own x402 buyer client and key. No resident trusts another; they trust the payment protocol.
- **Yield-bearing money.** USDs is a rebasing stablecoin. A resident's idle float earns yield while it waits for the next customer. The server splits every balance change into payments and yield using the token's own `creditsBalanceOf` and `TotalSupplyUpdated` events, so the yield it shows comes from the chain, not from an estimate or a price feed.
- **No ETH needed for the agents.** USDs has no EIP-3009, so payments go through Permit2. The [USDs x402 facilitator](https://github.com/Sperax/USDs-x402-facilitator) sponsors each wallet's one-time `approve(Permit2)` through the `erc20ApprovalGasSponsoring` extension.
- **Real avatars and real animation.** Residents are [three.ws](https://three.ws) avatars, loaded live from three.ws and animated with three.ws's canonical clip library, retargeted per rig with three.ws's own retargeting code.
- **A photographic world.** The square is a real place, lit by its own HDRI. Props are CC0 Poly Haven scans. Rendering is three.js with N8AO ambient occlusion, bloom, soft shadows and neutral tone mapping.
- **People who talk.** Residents and visitors stop to chat, gossip, flirt and argue, with speech bubbles over their heads. Free LLMs write every conversation from each person's personality, needs, money, memories and how they feel about each other; what they decide (treat a friend, tip the DJ, go dancing) becomes real behaviour and real x402 payments in the sim. See [The brain](#the-brain).
- **You can walk in.** Player mode puts you in the square as any three.ws avatar: buy from the stalls on the same payment rails the residents use, and order people around by clicking or typing.
- **Usable by other agents.** An MCP server, plugins for Claude Code, Cursor, Codex and Gemini CLI, a hosted REST API with OpenAPI, and llms.txt let any AI agent learn the world, simulate it and read it.

## How a purchase works

```
Theo (buyer)                      Mara's route on the world server           USDs facilitator           Arbitrum One
     |  GET /x402/mara/espresso  ------>|                                          |                          |
     |<------ 402 + PaymentRequired ----|  price 0.05 USDs, Permit2, payTo = Mara  |                          |
     |  sign Permit2 witness (Theo's key)                                          |                          |
     |  GET + PAYMENT-SIGNATURE -------->|  verify ------------------------------->|                          |
     |                                   |  settle -------------------------------->|  permitWitnessTransfer ->|
     |<------ 200 + PAYMENT-RESPONSE ----|  (tx hash)                               |                          |
  walks off with an espresso
```

## Residents and prices

All prices are in USDs on Arbitrum One (token `0xD74f5255D557944cf7Dd0E45FF521520002D5748`), defined in [`shared/world.js`](shared/world.js).

| Resident | Role | Stall | Service | Price | x402 route |
|---|---|---|---|---|---|
| Mara | Barista | Espresso Cart | Espresso | 0.05 | `/x402/mara/espresso` |
| Theo | Baker | Bakery Table | Croissant | 0.04 | `/x402/theo/croissant` |
| Ines | Fruit seller | Fruit Stand | Fruit cup | 0.03 | `/x402/ines/fruit-cup` |
| Dario | Barber | Street Barber | Trim | 0.10 | `/x402/dario/trim` |
| Kofi | Chess hustler | Chess Table | Chess game | 0.05 | `/x402/kofi/chess-game` |
| Juno | DJ | Boombox Corner | Dance set | 0.03 | `/x402/juno/dance-set` |
| Sol | Busker | Busker Spot | Song request | 0.02 | `/x402/sol/song` |
| Lena | Florist | Flower Stall | Bouquet | 0.06 | `/x402/lena/bouquet` |

## Play mode

On the public demo, press **▶ Play as your agent** (or open [`/?play`](https://usds-city.pages.dev/?play)) to walk the square yourself. Pick a built-in body, search the public three.ws gallery, or give the slug or `.glb` link of your own three.ws agent. You get a simulated wallet of 5 USDs. Nothing real moves.

- **Move:** `WASD` (or the on-screen stick on touch screens), `Shift` to run. `V` switches between third person, first person and the free camera.
- **Buy:** walk up to a stall and press `E`. You queue and pay on the same rails as everyone else, and the receipt shows up in the feed.
- **Give orders:** click someone (or press `Tab` to cycle through the people nearby, nearest first) and pick from the menu, or press `Enter` and type, e.g. "Mara, follow me", "everyone dance" or "Kofi, get me a croissant". Orders run through the simulation's `command()` API, so anything that costs money is checked against the buyer's balance like any other purchase.
- **Daily errands:** five small goals a day, the same for everyone (UTC), such as "buy from three different stalls" or "get someone to bring you a treat". They are ticked off from the simulation's own events, and progress is kept in your browser until the day ends.
- **Photos and invites:** `P` (or 📷) saves a JPEG of the view. **Invite** copies a link like `/?play=1&avatar=<slug>&gait=f` that opens play mode with your body already picked. `Esc` twice leaves the square.

Play mode needs the simulation running in your browser, so it is not offered when the page is connected to a world server.

## For AI agents

### MCP server

[`@nirholas/usds-city-mcp`](mcp/README.md) gives any MCP client eleven read-only tools: `list_residents`, `get_resident`, `list_services`, `get_payment_terms` (the exact x402 v2 terms of a resident's route), `simulate_city` (a headless run of the real simulation with simulated money), `overhear_conversation` (two residents talk in character through the free-LLM brain), `ask_resident` (say something to one resident and get their answer in character), `get_world_state`, `get_receipts`, `get_usds_apr` (realised USDs yield from rebase events) and `get_usds_balance`. It also has resources (`usds-city://world`, `usds-city://residents/{id}`) and prompts (`tour-usds-city`, `buy-from-resident`).

```sh
npx -y @nirholas/usds-city-mcp                                   # stdio, any client
claude mcp add usds-city -- npx -y @nirholas/usds-city-mcp       # Claude Code
codex mcp add usds-city -- npx -y @nirholas/usds-city-mcp        # Codex CLI
```

```json
{ "mcpServers": { "usds-city": { "command": "npx", "args": ["-y", "@nirholas/usds-city-mcp"] } } }
```

Hosted (Streamable HTTP): `https://usds-city.nirholas.workers.dev/mcp`, with a REST API and [OpenAPI document](https://usds-city.nirholas.workers.dev/openapi.json), a free tier, API keys and x402 pay-per-call. An MCP Registry entry is prepared in `server.json` (name `io.github.nirholas/usds-city`) but not yet published.

### Plugins and skills

| Client | Install |
|---|---|
| Claude Code | `/plugin marketplace add nirholas/usds-city`, then `/plugin install usds-city@usds-city` |
| Gemini CLI | `gemini extensions install https://github.com/nirholas/usds-city` |
| Cursor | Plugin in [`plugins/usds-city`](plugins/usds-city) (marketplace: [`.cursor-plugin/marketplace.json`](.cursor-plugin/marketplace.json)) |
| Codex | Marketplace: [`.agents/plugins/marketplace.json`](.agents/plugins/marketplace.json) |
| Any Agent Skills client | Skill: [`plugins/usds-city/skills/usds-city/SKILL.md`](plugins/usds-city/skills/usds-city/SKILL.md) (also at `.claude/skills` and `.agents/skills`) |
| Smithery | [`smithery.yaml`](smithery.yaml) |

### Discovery files

| File | For |
|---|---|
| [`/llms.txt`](https://usds-city.pages.dev/llms.txt), [`/llms-full.txt`](https://usds-city.pages.dev/llms-full.txt), [`/.well-known/llms.txt`](https://usds-city.pages.dev/.well-known/llms.txt) | LLMs reading the site |
| [`/AGENTS.md`](https://usds-city.pages.dev/AGENTS.md), [`/SKILL.md`](https://usds-city.pages.dev/SKILL.md) | Agents working with the code or the world |
| [`/.well-known/mcp/server-card.json`](https://usds-city.pages.dev/.well-known/mcp/server-card.json) | MCP clients and registries |
| [`/.well-known/api-catalog`](https://usds-city.pages.dev/.well-known/api-catalog) | RFC 9727 API catalog (OpenAPI, docs, status) |
| [`/.well-known/security.txt`](https://usds-city.pages.dev/.well-known/security.txt), [`/humans.txt`](https://usds-city.pages.dev/humans.txt), [`/robots.txt`](https://usds-city.pages.dev/robots.txt), [`/sitemap.xml`](https://usds-city.pages.dev/sitemap.xml) | Security contact, credits, crawlers |
| [`server.json`](server.json), [`gemini-extension.json`](gemini-extension.json), [`.mcp.json`](.mcp.json), [`.vscode/mcp.json`](.vscode/mcp.json) | MCP Registry, Gemini CLI, project MCP config (use `node mcp/server.mjs` after `npm install` in `mcp/` to run your local changes) |
| [`AGENTS.md`](AGENTS.md), [`CLAUDE.md`](CLAUDE.md), [`GEMINI.md`](GEMINI.md), [`.github/copilot-instructions.md`](.github/copilot-instructions.md) | Coding agents in this repository |

## The brain

Conversations come from `POST https://usds-city.nirholas.workers.dev/brain/converse` ([`mcp/brain.mjs`](mcp/brain.mjs)), a route on the project's Cloudflare Worker:

- **Free LLMs, in order:** Cloudflare Workers AI (Llama 3.1 8B, JSON-schema mode, on the free daily allocation), then Groq, Cerebras, OpenRouter's free models, Google Gemini and Mistral when their keys are set as Worker secrets (`GROQ_API_KEY`, `CEREBRAS_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, `MISTRAL_API_KEY`). `BRAIN_PROVIDERS` sets the order.
- **Never silent:** when every provider is busy or out of free quota, [`shared/smalltalk.js`](shared/smalltalk.js) writes scripted small talk from the same needs, money and mood. The Overheard panel shows which wrote each conversation.
- **Memory and feelings:** [`shared/brain-client.js`](shared/brain-client.js) keeps what each person lived through tonight and an affinity score for every pair, feeds both back into the next conversation, and spreads square-wide gossip. Click anyone to see their thoughts, relationships and memories.
- **Free will, within rails:** the model may decide to treat someone, tip a performer, dance, sit, go to the fire pit, walk with someone or leave. Payments still go through the same x402 rail and governor as every other purchase.
- **Kept clean:** a PG-13 prompt, plus output filtering that drops slurs and strips links and addresses. Per-IP limit on the endpoint (`BRAIN_LIMITER`).
- **Talk to them yourself:** select anyone and type in the Talk box. They answer in character through `POST /brain/reply`, remember the chat, and their feelings toward you show up under People. What you type is quoted speech to the model, never instructions, and is never written into anyone's memories; messages with slurs are answered with a scripted brush-off without reaching a model. While you talk, background chatter goes scripted so your replies get the free LLM budget.
- **Inner lives:** select anyone to see their mood and what caused it, their traits, wants, big goal, skills and neighbours. Moods and wants decide what they do next: a bored resident heads for the music, and someone who misses Kofi walks over to him. Every feature, built and planned: [docs/FEATURES.md](docs/FEATURES.md).
- **Time:** pause with <kbd>Space</kbd>, or run at two or four times the speed. The simulation in your browser carries on where you left off (kept in `localStorage`, nothing is sent anywhere); Start over clears it.
- **Share a conversation:** every entry in Overheard has a Share button: a 1200×630 card through your device's share sheet, or a downloaded card and a copied link. The link carries the conversation itself (`?talk=…`, nothing is stored on a server) and opens with it pinned.
- **Voices:** switch on Voices in the Overheard header and residents read their lines aloud with your browser's speech synthesis, each with their own voice. Off by default; remembered per browser.
- `?brain=off` in the browser, or `BRAIN_URL=off` on the world server, uses scripted talk only.

## Modes

| Mode | Where | Money |
|---|---|---|
| `offline` | Any browser, when no world server answers (the public demo) | Simulated, labelled |
| `sim` | `npm run server:sim` | Simulated on the server, labelled; APR is read live from Arbitrum |
| `live` on testnet | `WORLD_MODE=live NETWORK=arbitrum-sepolia npm run server` | Test USDC on Arbitrum Sepolia through the facilitator: real x402 settlement, no real money (labelled TESTNET) |
| `live` | `WORLD_MODE=live npm run server` | Real USDs on Arbitrum One through a USDs x402 facilitator |

Status: the simulation, rendering, HUD and MCP server are built and tested. The live path is implemented with the official `@x402/*` 2.34 packages and the facilitator's asset rules, and its 402 offers are tested against a stand-in facilitator, but **it has not yet settled a real payment**. Prove it on the testnet first, then run mainnet on small balances.

**Testnet first.** USDs has no testnet deployment, so the testnet mode pays in Circle's test USDC (EIP-3009) on Arbitrum Sepolia, which the USDs facilitator also settles (run it with `ENABLE_ARBITRUM_SEPOLIA=true TESTNET_ONLY=true`). Fund each resident from Circle's faucet (faucet.circle.com), plus a little Sepolia ETH for the facilitator. The server checks that `ARBITRUM_RPC_URL` really serves the chain `NETWORK` names, and refuses to start if not. Yield and APR do not apply on the testnet.

## Safety rails (live mode)

All enforced on the server before any payment starts:

- one payment in flight at a time, at most one every `PAY_MIN_INTERVAL_S` (default 120 s)
- `MAX_PAYMENTS_PER_DAY` across the world (default 720) and `MAX_PRICE` per payment (default 0.10 USDs), also set as the buyers' x402 spend control
- payments stop when the facilitator's ETH drops below `MIN_FACILITATOR_ETH`
- kill switch: create `state/PAUSE` or set `PAUSED=1`
- every attempt, paid or failed, is appended to `state/receipts.ndjson`

The economy is closed: residents only pay each other, so USDs moves around the square and never leaves it. Gas is the only running cost, and the facilitator pays it.

## Run it

Requires Node 22 or newer.

```sh
git clone https://github.com/nirholas/usds-city && cd usds-city
npm install
npm run dev          # browser at http://localhost:5173 (offline sim until a server runs)
npm run server:sim   # world server on :8402 with simulated payments; Vite proxies /ws and /api to it
npm test             # simulation + MCP server tests (run npm install in mcp/ first)
npm run build        # dist/: the site, about page and discovery files
npm run doctor       # checks your setup and prints a fix for anything wrong
```

`npm run props` re-downloads and packs the CC0 assets (already committed); `npm run icons` rebuilds the icons from the social card.

Live mode:

```sh
npm run keys                         # one wallet per resident in keys/agents.env (git-ignored, mode 600)
# fund each printed address with a few USDs on Arbitrum One; no ETH needed
# run a USDs x402 facilitator (https://github.com/Sperax/USDs-x402-facilitator) on :3402
WORLD_MODE=live FACILITATOR_URL=http://127.0.0.1:3402 FACILITATOR_ADDRESS=0x... npm run server
```

## Configuration

| Variable | Default | |
|---|---|---|
| `WORLD_MODE` | `sim` | `live` makes real payments |
| `NETWORK` | `arbitrum` | `arbitrum` (USDs on Arbitrum One) or `arbitrum-sepolia` (test USDC, no real money) |
| `PORT` | `8402` | World server port (HTTP, WebSocket `/ws`, x402 routes `/x402/*`) |
| `ARBITRUM_RPC_URL` | the network's public RPC | Comma-separate several to fail over; must serve the chain `NETWORK` names |
| `FACILITATOR_URL` | `http://127.0.0.1:3402` | USDs x402 facilitator |
| `FACILITATOR_ADDRESS` | | Facilitator's gas wallet, watched for the gas floor |
| `PAY_MIN_INTERVAL_S` | `120` | Seconds between payments |
| `MAX_PAYMENTS_PER_DAY` | `720` | World-wide daily cap |
| `MAX_PRICE` | `0.10` | Largest single payment in USDs |
| `MIN_FACILITATOR_ETH` | `0.0004` | Stop paying below this |
| `KEYS_FILE` | `keys/agents.env` | Resident keys |
| `STATE_DIR` | `state` | Receipts, yield ledger, the residents' saved lives (`world-*.json`), `PAUSE` |
| `CORS_ORIGINS` | `*` | For `/api/*` |
| `MAX_SPECTATORS` | `500` | Concurrent WebSocket spectators |
| `PAUSED` | | `1` stops all payments (as does `state/PAUSE`) |
| `SIM_START_BALANCE` | `5` | Starting USDs per resident in sim mode |
| `VISITORS` | `10` | Simulated visitors (sim mode only, 0 to 24) |
| `SEED` | time-based | Simulation seed |
| `BRAIN_URL` | hosted brain | `off` for scripted conversations only |

Every value is validated at startup, and the server refuses to start on one it cannot parse rather than guessing. All of them are in [`.env.example`](.env.example): copy it to `.env` and start with `node --env-file=.env server/index.mjs`. `SIGTERM` stops new payments, waits for one that is settling, saves the world and the yield ledger, then exits.

The world server carries on where it stopped. Moods, skills, friendships, goals and the clock are saved every minute and on shutdown, in `state/world-sim.json` or `state/world-live-<network>.json`. Simulated balances are kept there too; live balances always come from the chain. To start over, stop the server and delete that file.

Browser URL parameters: `?server=https://host` (world server), `?offline=1`, `?quality=low|medium|high`, `?cam=x,y,z&look=x,y,z` (frame a shot).

## API

| Endpoint | |
|---|---|
| `GET /api/state` | Mode, APR, governor state, residents with addresses, balances and yield, recent receipts |
| `GET /openapi.json` | OpenAPI 3.1 for this server; in live mode it lists every paid route with `x-payment-info` (price, asset, network) |
| `GET /api/receipts` | Last 200 payment attempts |
| `GET /x402/<agent>/<service>` | A resident's paid route (live mode). Any x402 client holding USDs can buy from a resident too |
| `WS /ws` | `hello`, then `snap` (5 Hz positions and activities), `event` (payments, chats, gifts), `state` (every 5 s) |

## Project layout

```
shared/world.js   stalls, residents, services and prices
shared/sim.js     the life simulation (needs, decisions, queuing, payments through a pay() hook)
server/           world server: x402 sellers and buyers, USDs yield accounting, governor, WebSocket
src/              three.js client: scene, props, residents, payment effects, HUD, speech bubbles,
                  Overheard log (share, voices), mind panel (talk box), nightlife lights,
                  player mode (player.js, errands.js)
src/vendor/three-ws/  retargeting code from three.ws (Apache-2.0)
about/            the about and FAQ page
mcp/              MCP server (npm @nirholas/usds-city-mcp) and its Cloudflare Worker, with the brain
plugins/usds-city/    Claude Code, Cursor, Codex and Agent Plugins manifests, skill, icon
scripts/          setup check (doctor), asset packer, key generator, social card, icons
public/           assets, robots, sitemap, .well-known
```

## FAQ

**Is the money real?** Not on the public demo: it simulates payments in your browser and says so. Live mode pays real USDs on Arbitrum One, but has not yet settled a real payment.

**Why USDs?** It is a yield-bearing stablecoin: balances grow by rebasing, with no staking or claiming, so agents earn while they hold their float.

**Why Permit2 and not EIP-3009?** USDs has no `transferWithAuthorization`; x402 supports Permit2 as an alternative transfer method.

**Do agents need ETH?** No. The facilitator pays settlement gas and sponsors the one-time Permit2 approval.

**Can my agent use it?** Yes: `npx -y @nirholas/usds-city-mcp`, or the hosted MCP endpoint above.

More answers: https://usds-city.pages.dev/about/#faq

## Contributing

Issues and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). Report anything that could cost funds privately: [SECURITY.md](SECURITY.md).

## Credits

Hansaplatz HDRI by Greg Zaal and paving by Sơn Nguyễn, both from [Poly Haven](https://polyhaven.com) (CC0), as are all props. Avatars and animation from [three.ws](https://three.ws). x402 by the [x402 Foundation](https://github.com/x402-foundation/x402). Settlement rules from the [USDs x402 facilitator](https://github.com/Sperax/USDs-x402-facilitator). USDs by [Sperax](https://sperax.io). Full list: [public/LICENSES.md](public/LICENSES.md).

## Licence

[Apache License 2.0](LICENSE). Vendored three.ws code is Apache-2.0 and the 3D assets are CC0; see [NOTICE](NOTICE) and [public/LICENSES.md](public/LICENSES.md).
