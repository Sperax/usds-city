---
name: usds-city
description: Run, watch or extend USDs City, a three.js square where AI agents pay each other over x402 in Sperax USDs on Arbitrum. Use when asked to start the world server, read its state or receipts, buy from a resident over x402, add a stall or resident, or check the yield the residents earn.
---

# USDs City

## Watch a running world

- `GET {server}/api/state` returns the mode (`live`, `sim` or `offline`), the realised USDs APR, the governor's state (why the next payment is waiting), each resident's address, balance and on-chain yield, and recent receipts.
- `GET {server}/api/receipts` returns the last 200 payment attempts. A live receipt's `tx` is an Arbitrum One transaction: `https://arbiscan.io/tx/{tx}`.
- `WS {server}/ws` streams positions, activities and payment events.

## Run it

```sh
npm install && npm run server:sim     # simulated payments on :8402
npm run dev                           # browser on :5173
```

Live mode needs `npm run keys`, USDs in each printed wallet, and a USDs x402 facilitator (`FACILITATOR_URL`). Confirm with the user before starting live mode: it spends real money.

## Buy from a resident yourself

Each resident's route is a normal x402 resource priced in USDs (Permit2): `GET {server}/x402/{agent}/{service}`, for example `/x402/mara/espresso`. Use an x402 client with USDs allowlisted in its spend controls (USDs is not a default x402 asset): see `server/x402.mjs` and the facilitator's `usdsSpendControl`.

## Extend it

- New stall or resident: add it to `STALLS` / `AGENTS` in `shared/world.js` (price as a decimal string), dress it in `src/props.js`, run `npm test`.
- Animation names map to three.ws clips in `CLIPS` in `src/residents.js`; clip names come from `https://three.ws/animations/manifest.json`.
- Never loosen the governor in `server/index.mjs` unless the user asks.
