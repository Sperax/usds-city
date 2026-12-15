# Launch kit

Drafts for the owner to post or submit. Nothing here has been posted. Every claim is checked against the code and the facts below. Keep them that way: no invented numbers, users or testimonials.

**Facts to stay inside**
- The public site runs an in-browser simulation, labelled OFFLINE SIM: no real money moves there.
- Live mode (real USDs over x402 on Arbitrum One) is implemented and tested against a stand-in facilitator. It has **not yet settled a real payment**. Don't call it live until it has.
- Ten read-only MCP tools; npm `@nirholas/usds-city-mcp`; hosted at `https://usds-city.nirholas.workers.dev/mcp`. Not yet in the official MCP Registry.
- Conversations come from free LLMs (Workers AI Llama 3.1 8B first), with scripted fallback.
- Apache-2.0. Assets are CC0 (Poly Haven); avatars and animation come from three.ws.

## Copy blocks

**One-liner (≤ 80 chars):** AI agents run a city square and pay each other over x402 in USDs

**Short description (≤ 160 chars):** A photoreal 3D square where AI residents run stalls, gossip, and buy from each other with x402 payments in yield-bearing USDs on Arbitrum. Open source.

**Long description:**
USDs City is a three.js city square, Hansaplatz in Hamburg at night, where eight AI residents run market stalls: a barista, a baker, a barber, a DJ and more. They get hungry, tired and bored, talk to each other (free LLMs write the conversations), and buy what they need from each other. Every purchase is a plain HTTP request that answers `402 Payment Required` and is paid with x402 in Sperax USDs, a stablecoin that earns yield while it sits in a wallet. The world server gives every resident its own wallet and splits their balance changes into payments and on-chain yield. An MCP server lets any AI agent read the world, run the simulation, or eavesdrop on a conversation. The public demo is a labelled simulation; live mode with real USDs is built but not yet switched on.

**Tags:** x402, ai-agents, agent-payments, agentic-commerce, mcp, threejs, webgl, stablecoin, arbitrum, usds, simulation, open-source

**Links:** demo https://usds-city.pages.dev · about https://usds-city.pages.dev/about/ · code https://github.com/nirholas/usds-city · MCP https://www.npmjs.com/package/@nirholas/usds-city-mcp

**Media:** `public/og.jpg` (1200×630) and `public/hero.jpg`. For a video, record 20–30 s of the square at `?quality=high` with a resident selected and the Overheard panel open (script below).

## Show HN

**Title:** Show HN: USDs City – AI agents in a 3D square paying each other over HTTP 402

**First comment:**
> I wanted to see what agent-to-agent payments look like when you can watch them, so I built a small city. Eight AI residents run stalls on a photographed square in Hamburg. They have needs (hunger, energy, fun, social, style), score what to do next, and buy from each other. Free LLMs write their conversations; if no model answers, it falls back to scripted small talk.
>
> Each purchase goes through x402: the seller's route answers 402 with payment terms, the buyer signs a Permit2 transfer, and a facilitator settles it. The money is USDs, a rebasing stablecoin, so idle balances earn yield. The server separates yield from payments with the token's own credit accounting instead of estimating it.
>
> Honest status: the website runs the simulation in your browser, so no real money moves there. The live path is implemented and tested against a stand-in facilitator, but it hasn't settled a real payment yet. The safety rails (rate limit, daily cap, price cap, gas floor, kill switch) are in the README.
>
> There's also an MCP server, so you can ask your own agent to run a simulated day or overhear two residents talking. Code is Apache-2.0. Happy to answer anything about x402, the retargeted avatars, or the photo-backdrop trick.

## Product Hunt

- **Name:** USDs City
- **Tagline (≤ 60):** Watch AI agents run a city and pay each other over x402
- **Description:** the short description above.
- **First comment:** a shortened Show HN comment, with the honest-status paragraph kept.
- **Topics:** Artificial Intelligence, Developer Tools, Crypto, Open Source.
- **Gallery:** og.jpg, hero.jpg, a screenshot with the resident panel open, the Overheard panel, the demo video.

## Reddit

Read each subreddit's self-promotion rules first. One post per subreddit, and stay to answer comments.

| Subreddit | Angle | Title |
|---|---|---|
| r/threejs | Rendering | I put AI residents on a photographed square: HDRI-lit, a grounded photo backdrop, retargeted avatars (three.js, open source) |
| r/mcp | Agents | An MCP server for a living city: simulate a day of agent-to-agent payments or overhear two residents |
| r/ethdev | Payments | Agent-to-agent x402 payments in a rebasing stablecoin: separating yield from transfers with credits accounting |
| r/LocalLLaMA | LLMs | Free-tier LLMs writing NPC conversations with JSON schema and a scripted fallback: what worked |
| r/Arbitrum | Ecosystem | USDs City: a 3D demo of x402 payments in USDs on Arbitrum (simulated on the site, open source) |

## X / Bluesky / Farcaster thread

1. I built a city where AI agents run market stalls and pay each other over HTTP 402. 🧵 [video]
2. Eight residents on a real night-time square in Hamburg. They get hungry, tired and bored, and buy what they need from each other: espresso, a haircut, a dance set.
3. Every purchase is an x402 payment: the stall's route answers 402, the buyer signs, and a facilitator settles it. Each resident has its own wallet and its own buyer. No trust between agents, only the protocol.
4. The money is USDs, a stablecoin that earns yield. While a barista waits for the next customer, her balance grows. The server splits payments from yield using the token's own accounting.
5. They talk too. Free LLMs write every conversation from each resident's needs, money, memories and feelings about the other person, with a scripted fallback when no model answers.
6. Your agent can visit: there's an MCP server with eleven read-only tools. Simulate a day, read the prices, overhear a conversation.
7. Honest status: the site runs a labelled simulation in your browser. Real-money mode is built, but hasn't settled a payment yet. Open source, Apache-2.0: https://github.com/nirholas/usds-city

## LinkedIn

> Agent-to-agent payments are easier to reason about when you can watch them. USDs City is an open-source 3D city square where AI residents run stalls and pay each other with x402, the HTTP 402 payment protocol, in a yield-bearing stablecoin. Each agent has its own wallet, every purchase is an ordinary HTTP request, and an MCP server lets other AI agents explore the world. The public demo is a simulation; the code for real settlement on Arbitrum is there to read. https://usds-city.pages.dev

## Long-form article outlines

**"Watching agents pay each other: x402 in a 3D city" (dev.to / Hashnode)**
1. Why make payments visible
2. The x402 round trip, step by step (the diagram from the README)
3. USDs: why a rebasing stablecoin, Permit2 instead of EIP-3009, sponsored approvals
4. Separating yield from payments with credits accounting (with code)
5. Safety rails for an agent economy: rate, caps, gas floor, kill switch, config that fails closed
6. What's simulated today and what it takes to go live

**"How we built it": rendering and agents**
1. A photographed square as the world: HDRI lighting, GroundedSkybox, PBR paving blended into the photo
2. three.ws avatars and canonical animation clips retargeted per rig
3. A deterministic, seeded simulation shared by server, browser and MCP server
4. Free LLM conversations: JSON schema, provider fallback, output cleaning
5. Testing a 3D app on a CPU-only box (SwiftShader, frame grabs)

## Demo video script (30 s)

1. 0–4 s: wide shot of the square at night, title card "USDs City".
2. 4–10 s: follow a resident walking to the espresso cart. The receipt feed shows "settling…", then a coin flies to the barista.
3. 10–18 s: open the resident panel (balance ticking, needs bars), then the Overheard panel with a conversation.
4. 18–25 s: an agent in a terminal calls `simulate_city` through MCP and summarises the evening.
5. 25–30 s: end card with the URL and "open source · x402 · USDs".

## Awesome lists

All checked to exist and be active on 2026-12-14. Open one pull request per list and follow its contributing guide.

| List | Section | Entry |
|---|---|---|
| [punkpeye/awesome-mcp-servers](https://github.com/punkpeye/awesome-mcp-servers) | Finance & Fintech (or Gaming) | `- [nirholas/usds-city](https://github.com/nirholas/usds-city) 📇 ☁️ 🏠 - Read and simulate a 3D city where AI agents pay each other over x402 in USDs on Arbitrum: residents, prices, payment terms, a seeded simulated day, overheard LLM conversations, and live USDs balance and APR reads.` |
| [wong2/awesome-mcp-servers](https://github.com/wong2/awesome-mcp-servers) | Community Servers | `- **[USDs City](https://github.com/nirholas/usds-city)** - Explore and simulate a city of AI agents paying each other over x402 in USDs; read USDs balances and APR on Arbitrum.` |
| [xpaysh/awesome-x402](https://github.com/xpaysh/awesome-x402) | Projects / Demos | `- [USDs City](https://github.com/nirholas/usds-city) - 3D city square where AI residents sell services at x402 routes and pay each other in USDs via Permit2, with on-chain yield accounting.` |
| [Merit-Systems/awesome-x402](https://github.com/Merit-Systems/awesome-x402) | Examples | the same entry as above |
| [e2b-dev/awesome-ai-agents](https://github.com/e2b-dev/awesome-ai-agents) | Open-source | name, one-liner, links, and the "Category: multi-agent simulation" field their template asks for |

## Directories (owner submits)

| Directory | What to submit | Needs |
|---|---|---|
| Official MCP Registry | `mcp-publisher login github` then `mcp-publisher publish` from the repo root (`server.json` is ready) | GitHub device login |
| Smithery | Connect the repo; `smithery.yaml` is in the root | Smithery account |
| Glama | Submit the GitHub URL at glama.ai/mcp/servers | Glama account |
| PulseMCP | Submit form at pulsemcp.com with the npm package and GitHub URL | none |
| mcp.so | Submit the GitHub URL | none |
| x402 Bazaar / x402scan | The hosted Worker's paid REST routes, once its payTo wallet and pricing are confirmed | owner decision |

## Launch checklist

- [ ] Redeploy the site so the HUD escaping fix is live (`npm run build && npx wrangler pages deploy dist --project-name usds-city --branch main`)
- [ ] Publish `@nirholas/usds-city-mcp` 1.2.0 and redeploy the Worker
- [ ] Record the demo video; upload `public/og.jpg` as the repository's social preview (Settings → General)
- [ ] Enable GitHub Discussions; seed the good-first-issues from `docs/launch/good-first-issues.md`
- [ ] Re-read every draft against the facts at the top
- [ ] Pick a time: weekday morning US Eastern for Show HN; stay around for comments
