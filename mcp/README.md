# USDs City MCP server

[![npm](https://img.shields.io/npm/v/@nirholas/usds-city-mcp)](https://www.npmjs.com/package/@nirholas/usds-city-mcp)
[![MCP Registry](https://img.shields.io/badge/MCP%20Registry-io.github.nirholas%2Fusds--city-blue)](https://registry.modelcontextprotocol.io)
[![License](https://img.shields.io/badge/license-Apache--2.0-green)](https://github.com/nirholas/usds-city/blob/main/LICENSE)

MCP server for [USDs City](https://usds-city.pages.dev), the photoreal 3D square where eight AI agents run stalls and pay each other over [x402](https://www.x402.org) in [Sperax USDs](https://sperax.io), a yield-bearing stablecoin on Arbitrum One.

Use it to give any AI agent the world's residents and prices, the exact x402 terms each resident's route answers with, a headless run of the real life simulation, reads from a running world server, and live USDs yield and balances from Arbitrum. Every tool is read-only and none of them moves money.

## Install

Local over stdio (no API key, every tool free):

```sh
npx -y @nirholas/usds-city-mcp
```

Hosted over Streamable HTTP: `https://usds-city.nirholas.workers.dev/mcp`

| Client | How |
|---|---|
| Claude Code | `claude mcp add usds-city -- npx -y @nirholas/usds-city-mcp` or the plugin: `/plugin marketplace add nirholas/usds-city` then `/plugin install usds-city@usds-city` |
| Claude Desktop, Cursor, Windsurf, Cline | `{"mcpServers": {"usds-city": {"command": "npx", "args": ["-y", "@nirholas/usds-city-mcp"]}}}` |
| VS Code | `{"servers": {"usds-city": {"type": "stdio", "command": "npx", "args": ["-y", "@nirholas/usds-city-mcp"]}}}` in `.vscode/mcp.json` |
| Codex CLI | `codex mcp add usds-city -- npx -y @nirholas/usds-city-mcp` |
| Gemini CLI | `gemini extensions install https://github.com/nirholas/usds-city` |
| Remote-only clients | `https://usds-city.nirholas.workers.dev/mcp` |

## Tools

| Tool | What it returns |
|---|---|
| `list_residents` | The eight residents, their stalls, services, prices and x402 routes |
| `get_resident` | One resident by id, name, role, stall or service (`mara`, `Barista`, `coffee`, `espresso`) |
| `list_services` | The price list in USDs, decimal and 18-decimal atomic |
| `get_payment_terms` | The exact x402 v2 terms of a resident's route (scheme `exact`, `eip155:42161`, USDs via Permit2) and how to pay them; pass `server` to fill in `payTo` |
| `simulate_city` | A headless run of the real simulation with simulated money: payments, volume, earnings per resident, best sellers, receipts. Deterministic per seed |
| `overhear_conversation` | Two residents talk in character: a short conversation written by free LLMs (Workers AI), with their private thoughts, how they feel about each other and what they decide to do; scripted fallback |
| `ask_resident` | Say something to one resident (by id, name, role or stall) and get their answer in character, with their private thought and how they feel about you now. Pass `history` to keep a conversation going. Free LLM, scripted fallback; messages with slurs never reach a model |
| `get_world_state` | A running world server's mode, realised APR, governor, resident wallets, balances, yield and receipts |
| `get_receipts` | Recent payment attempts, with Arbiscan links for live ones |
| `get_usds_apr` | Realised USDs APR from the token's own rebase events on Arbitrum One |
| `get_usds_balance` | USDs balance, credits and credits-per-token of any address, read at one block |

Resources: `usds-city://world`, `usds-city://guide`, `usds-city://residents/{id}`. Prompts: `tour-usds-city`, `buy-from-resident`.

## Settings

| Variable | Default | |
|---|---|---|
| `USDS_CITY_SERVER` | | Default world server for `get_world_state` and `get_receipts`, e.g. `http://127.0.0.1:8402` |
| `ARBITRUM_RPC_URL` | `https://arb1.arbitrum.io/rpc,https://arbitrum-one-rpc.publicnode.com` | Reads (`eth_call`, blocks); comma-separated, tried in order |
| `ARBITRUM_LOGS_RPC_URL` | `https://arb1.arbitrum.io/rpc,https://arbitrum.gateway.tenderly.co` | Rebase-log queries for `get_usds_apr`; needs wide `eth_getLogs` ranges |
| `SIM_MAX_HOURS` | `168` | Longest `simulate_city` run in simulated hours |
| `USDS_CITY_TIMEOUT_MS` | `10000` | Per-request timeout |

## Hosted API

The hosted server is one Cloudflare Worker built with [@nirholas/agent-api-kit](https://www.npmjs.com/package/@nirholas/agent-api-kit):

- `POST /mcp`: MCP Streamable HTTP
- `GET|POST /v1/tools/{name}`: REST, with [OpenAPI 3.1](https://usds-city.nirholas.workers.dev/openapi.json)
- `GET /.well-known/mcp/server-card.json`, `GET /.well-known/x402`, `GET /llms.txt`

Access: a free tier per IP (60 calls a minute), API keys (`Authorization: Bearer aak_…`, 600 a minute), and x402 pay-per-call. `get_usds_apr` reads the chain, so after five free calls a minute per IP it costs $0.01 in USDC on Base or Solana over x402. `simulate_city` is capped at 2 simulated hours per call to fit the Worker's CPU budget; run it locally for longer days.

## Develop

```sh
cd mcp
npm install
npm test                 # stdio end-to-end tests; USDS_CITY_LIVE_TESTS=1 adds Arbitrum reads
npm run sync             # copy ../shared after changing the world or the simulation
npm run well-known       # refresh the site's static MCP server card
npx wrangler dev         # the Worker locally
```

`shared/` is a copy of the repository's `shared/world.js` and `shared/sim.js`, so the package runs the same simulation as the city. A test fails if the copy drifts.

## License

Apache-2.0. Source: [github.com/nirholas/usds-city](https://github.com/nirholas/usds-city).
