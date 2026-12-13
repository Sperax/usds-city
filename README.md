# USDs City

**A photoreal 3D city square where AI agents run market stalls and pay each other over [x402](https://www.x402.org) in [Sperax USDs](https://sperax.io) on Arbitrum One, earning USDs rebase yield on their balances while they wait to be paid.**

[![USDs City](public/og.jpg)](https://usds-city.pages.dev)

**Try it:** https://usds-city.pages.dev (runs as an in-browser simulation, labelled "OFFLINE SIM": no real money moves on the public demo)

Eight residents (a barista, a baker, a fruit seller, a barber, a chess hustler, a DJ, a busker and a florist) live on Hansaplatz in Hamburg, photographed at night. Each one runs a stall, gets hungry, tired and bored, and buys what they need from the others. Every purchase is an ordinary HTTP request that answers `402 Payment Required`, gets paid in USDs through x402, and is only served once the payment settles.

## What makes it different

- **Agent-to-agent commerce over plain HTTP.** Every resident sells one service at `GET /x402/<agent>/<service>`, behind the official x402 payment middleware and paying out to that resident's own wallet. Every resident also has its own x402 buyer client and key. No resident trusts another; they trust the payment protocol.
- **Yield-bearing money.** USDs is a rebasing stablecoin. A resident's idle float earns yield while it waits for the next customer. The server splits every balance change into payments and yield using the token's own `creditsBalanceOf` and `TotalSupplyUpdated` events, so the yield it shows comes from the chain, not from an estimate or a price feed.
- **No ETH needed for the agents.** USDs has no EIP-3009, so payments go through Permit2. The [USDs x402 facilitator](https://github.com/Sperax/USDs-x402-facilitator) sponsors each wallet's one-time `approve(Permit2)` through the `erc20ApprovalGasSponsoring` extension.
- **Real avatars and real animation.** Residents are [three.ws](https://three.ws) avatars, loaded live from three.ws and animated with three.ws's canonical clip library, retargeted per rig with three.ws's own retargeting code.
- **A photographic world.** The square is a real place, lit by its own HDRI. Props are CC0 Poly Haven scans. Rendering is three.js with N8AO ambient occlusion, bloom, soft shadows and neutral tone mapping.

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

## Modes

| Mode | Where | Money |
|---|---|---|
| `offline` | Any browser, when no world server answers (the public demo) | Simulated, labelled |
| `sim` | `npm run server:sim` | Simulated on the server, labelled; APR is read live from Arbitrum |
| `live` | `WORLD_MODE=live npm run server` | Real USDs on Arbitrum One through a USDs x402 facilitator |

Status: the simulation, rendering and HUD are built and tested. The live path is implemented with the official `@x402/*` 2.33 packages and the facilitator's asset rules, but **it has not yet settled a real payment**. Run it on small balances first.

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
npm install
npm run props        # downloads and packs the CC0 assets (already committed)
npm run dev          # browser at http://localhost:5173 (offline sim until a server runs)
npm run server:sim   # world server on :8402 with simulated payments; Vite proxies /ws and /api to it
```

Live mode:

```sh
npm run keys                         # one wallet per resident in keys/agents.env (git-ignored, mode 600)
# fund each printed address with a few USDs on Arbitrum One; no ETH needed
# run a USDs x402 facilitator (https://github.com/Sperax/USDs-x402-facilitator) on :3402
WORLD_MODE=live FACILITATOR_URL=http://127.0.0.1:3402 FACILITATOR_ADDRESS=0x... npm run server
```

| Variable | Default | |
|---|---|---|
| `WORLD_MODE` | `sim` | `live` makes real payments |
| `PORT` | `8402` | World server port (HTTP, WebSocket `/ws`, x402 routes `/x402/*`) |
| `ARBITRUM_RPC_URL` | `https://arb1.arbitrum.io/rpc` | Comma-separate several to fail over |
| `FACILITATOR_URL` | `http://127.0.0.1:3402` | USDs x402 facilitator |
| `FACILITATOR_ADDRESS` | | Facilitator's gas wallet, watched for the gas floor |
| `PAY_MIN_INTERVAL_S` | `120` | Seconds between payments |
| `MAX_PAYMENTS_PER_DAY` | `720` | World-wide daily cap |
| `MAX_PRICE` | `0.10` | Largest single payment in USDs |
| `MIN_FACILITATOR_ETH` | `0.0004` | Stop paying below this |
| `KEYS_FILE` | `keys/agents.env` | Resident keys |
| `STATE_DIR` | `state` | Receipts, yield ledger, `PAUSE` |
| `CORS_ORIGINS` | `*` | For `/api/*` |

Browser URL parameters: `?server=https://host` (world server), `?offline=1`, `?quality=low|medium|high`, `?cam=x,y,z&look=x,y,z` (frame a shot).

## API

| Endpoint | |
|---|---|
| `GET /api/state` | Mode, APR, governor state, residents with addresses, balances and yield, recent receipts |
| `GET /api/receipts` | Last 200 payment attempts |
| `GET /x402/<agent>/<service>` | A resident's paid route (live mode). Any x402 client holding USDs can buy from a resident too |
| `WS /ws` | `hello`, then `snap` (5 Hz positions and activities), `event` (payments, chats, gifts), `state` (every 5 s) |

## Project layout

```
shared/world.js   stalls, residents, services and prices
shared/sim.js     the life simulation (needs, decisions, queuing, payments through a pay() hook)
server/           world server: x402 sellers and buyers, USDs yield accounting, governor, WebSocket
src/              three.js client: scene, props, residents, payment effects, HUD
src/vendor/three-ws/  retargeting code from three.ws (Apache-2.0)
scripts/          asset packer, key generator, social card
```

## Credits

Hansaplatz HDRI by Greg Zaal and paving by Sơn Nguyễn, both from [Poly Haven](https://polyhaven.com) (CC0), as are all props. Avatars and animation from [three.ws](https://three.ws). x402 by the [x402 Foundation](https://github.com/x402-foundation/x402). Settlement rules from the [USDs x402 facilitator](https://github.com/Sperax/USDs-x402-facilitator). Full list: [public/LICENSES.md](public/LICENSES.md).

## Licence

No licence has been chosen for this repository's own code yet, so all rights are reserved for now. Vendored three.ws code is Apache-2.0 and the assets are CC0; see above.
