# Architecture

USDs City has four moving parts: a shared simulation, a world server that runs it and makes the payments, a browser client that only watches, and an MCP server / Cloudflare Worker that lets other agents use the world and writes the residents' conversations.

```mermaid
flowchart LR
  subgraph Browser["Browser (usds-city.pages.dev)"]
    C[three.js client<br/>src/]
    OS[offline CitySim<br/>simulated money]
  end
  subgraph WS["World server (server/)"]
    SIM[CitySim<br/>shared/sim.js]
    GOV[governor<br/>rate · daily cap · price cap · gas floor · PAUSE]
    SELL[x402 seller routes<br/>GET /x402/agent/service]
    BUY[x402 buyer clients<br/>one key per resident]
    Y[yield ledger<br/>credits accounting]
  end
  F[USDs x402 facilitator]
  ARB[(Arbitrum One<br/>USDs, Permit2)]
  subgraph CF["Cloudflare Worker (mcp/)"]
    MCP[MCP tools<br/>read-only]
    BRAIN[/brain/converse<br/>free LLMs/]
  end
  AG[Other AI agents]

  C -- "WS /ws: hello, snap, event, state" --> SIM
  C -. "no server answers" .-> OS
  SIM -- "canPay()" --> GOV
  SIM -- "pay()" --> BUY
  BUY -- "402 → Permit2 signature → retry" --> SELL
  SELL -- "verify / settle" --> F
  F -- "permitWitnessTransfer" --> ARB
  Y -- "creditsBalanceOf, TotalSupplyUpdated" --> ARB
  SIM -- "converse()" --> BRAIN
  OS -- "converse()" --> BRAIN
  AG -- "MCP / REST" --> MCP
  MCP -- "GET /api/state, /api/receipts" --> WS
  MCP -- "eth_call, eth_getLogs" --> ARB
```

## The simulation (`shared/`)

`CitySim` is a seeded, deterministic state machine with no DOM, Node or chain imports, so the same code runs on the server, in the browser and inside the MCP server (`mcp/shared/` is a synced copy; a test catches drift).

- Each resident has five needs (energy, hunger, fun, social, style) that decay every simulated hour. One simulated hour is 150 real seconds.
- When idle, a resident scores every option (buy a service, sit on a bench, chat, warm up at the fire pit, watch a performer, wander, or go back to work) and picks the best. The poorer they are, the more working is worth.
- Buying means walking to the stall, joining its line, and calling the host's `canPay(agent, price, phase)` then `pay(buyer, seller, service)`. The service only happens after `pay()` resolves. A failed payment means no service.
- Visitors (sim mode only) walk in from the streets, shop and leave. They pay on a separate simulated rail and never touch the residents' wallets.
- Conversations come from a `converse` hook (`shared/brain-client.js`), which keeps memories and affinities and falls back to `shared/smalltalk.js` when no LLM answers.

## The world server (`server/`)

- `config.mjs` validates every setting at startup and refuses to start on a bad one.
- `index.mjs` ticks the simulation at 10 Hz, streams snapshots at 5 Hz and events as they happen, and serves `/api/state`, `/api/receipts` and `/health`.
- The governor allows one payment in flight, at most one every `PAY_MIN_INTERVAL_S`, at most `MAX_PAYMENTS_PER_DAY` (counted from the whole receipt log, so restarts don't reset it), none above `MAX_PRICE`, none while the facilitator's gas is below `MIN_FACILITATOR_ETH`, and none while `state/PAUSE` exists.
- `x402.mjs` mounts each resident's paid route with `@x402/hono` and gives each resident an `@x402/fetch` buyer signing with its own key. A live purchase is a real HTTP round trip to the server's own seller route.
- `usds.mjs` prices routes in USDs via Permit2 and splits balance changes into flow and yield. A rebasing account's balance is `credits / creditsPerToken`: credits change only on transfers, and `creditsPerToken` only on rebases.
- `receipts.mjs` appends every attempt to `state/receipts.ndjson`.
- `world-state.mjs` keeps the residents' lives between restarts, one file per mode and network. Live balances are never saved: the chain is the only record of them.
- On `SIGTERM`, the server stops taking payments, waits for one in flight, saves the yield ledger and exits.

## The client (`src/`)

- `scene.js`: renderer, the Hansaplatz HDRI for lighting, the tonemapped photo as a grounded skybox, PBR paving blended into the photo, N8AO, bloom and SMAA.
- `props.js`: CC0 Poly Haven props per stall. `residents.js`: three.ws avatars loaded from three.ws, clips retargeted with three.ws's own code (`src/vendor/three-ws/`), outfits recoloured per resident.
- `net.js`: connects to `/ws` (or `?server=`), and falls back to a local simulation after 5 s.
- `hud.js` + `hud-html.js`: status, roster, receipts and the resident panel. Everything from a server is escaped or validated, because `?server=` can point anywhere.
- `bubbles.js`, `overheard.js`, `mind.js`, `nightlife.js`: conversations on screen.

## The Worker and MCP server (`mcp/`)

- `definition.mjs`: eleven read-only tools, resources and prompts, served over stdio (`server.mjs`) and hosted (`worker.mjs`, built on `@nirholas/agent-api-kit`: Streamable HTTP MCP, REST with OpenAPI, a free tier, API keys and x402 pay-per-call).
- `city.mjs`: the world catalogue, the headless simulation, x402 terms, raw JSON-RPC reads of USDs on Arbitrum, and world-server reads that refuse redirects and metadata hosts.
- `brain.mjs`: `/brain/converse`. Builds the prompt, tries free providers in order, forces JSON, and cleans every line before it can be shown.

## Trust boundaries

| Input | From | Handling |
|---|---|---|
| Environment | Operator | Validated at startup (`server/config.mjs`) |
| WebSocket frames | Anyone | Ignored; frames over 4 KB close the socket; at most `MAX_SPECTATORS` spectators; slow readers dropped |
| World-server JSON | Whatever `?server=` names | Escaped and validated before rendering (`src/hud-html.js`) |
| `server` argument to MCP tools | Any agent | http(s) only; no credentials, metadata or link-local hosts; redirects refused; replies capped at 2 MB |
| `/brain/converse` body | Anyone | Rate-limited per IP; 16 KB cap; every field clipped; output schema-forced and filtered |
| x402 payments to residents | Anyone | Verified and settled by the facilitator; a resident can only be paid, never charged |
