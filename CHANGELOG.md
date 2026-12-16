# Changelog

All notable changes to USDs City (the site and world server) and to the MCP server
`@nirholas/usds-city-mcp` (`mcp/`). The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and both use [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- Residents have inner lives (`shared/life.js`): sixteen traits, fourteen moods with causes and timers, ten skills that grow with practice, friendships from rivals to best friends, small wants and one big goal each. All of it steers what they choose to do; none of it changes a price or starts a payment.
- Select a resident to see their mood and why, traits, wants, goal, skills and neighbours. Name tags carry a mood dot and roster cards a mood face. Big moments appear in Overheard and come up in conversations.
- Moods show: tired and sad residents walk slower and slump, confident ones stand tall. When energy or food runs out they drop everything to nap on a bench or go and eat, even with customers waiting. Friends who never meet slowly drift apart.
- Pause (Space), double and four-times speed for the offline simulation.
- The offline simulation carries on where you left off: moods, skills, friendships and simulated balances are kept in this browser's `localStorage`. Start over clears them; `?fresh=1` ignores them.
- World server: residents' lives carry over a restart (`server/world-state.mjs`). Moods, skills, friendships, goals, the clock and simulated balances are saved every minute and on shutdown, one file per mode and network. Live balances are never saved; they come from the chain.
- `npm run check:poses`: measures every animation on every body with the real files from three.ws and fails on a broken pose.
- `docs/FEATURES.md` (every life-simulation feature and its status) and `TODO.md`.
- World server: each resident in `/api/state` has a `life` object, and snapshots carry their `mood`. MCP `simulate_city` reports each resident's mood, goal and friends.
- HUD: the x402 rail counts down to the next payment slot every second instead of every state message, and the offline simulation shows its wait too (#6).
- `npm run doctor`: checks the Node version, the installs in the root and `mcp/`, the key file's mode, the configuration and, in live mode, that the facilitator answers. Prints a fix for each failure (#7).
- Keyboard: `[` and `]` (or `k` and `j`) select and follow the previous or next resident (#8).
- Tests for the scripted small talk: known speakers, nothing empty, same seed gives the same talk (#9).
- ESLint (`npm run lint`), run in CI (#10).
- README in Simplified Chinese and Spanish (#11).

### Changed
- Residents take more breaks: a long shift makes everything else look better.

### Fixed
- Avatars no longer twist, float or fold their legs overhead. Clips were fitted against the moving model, which baked the pose of the moment into every clip after the first; they are now fitted against the avatar's rest pose. Clips authored on a world-aligned rig are converted first, seated clips keep their seat height, and nobody drifts off the spot the simulation put them on.
- Benches, the barber's chair and the chess chairs match the height of a seated body, and the chess hustler sits at the table instead of standing in the chair.
- A clip is only treated as world-aligned when its thighs start more than 150° from rest, so deep crouches are never mistaken for one.
- HUD: receipt rows stay on one line (each name and arrow was taking a column of its own), the Play button no longer covers the last Overheard entry, the resident panel no longer covers either of them, and the resident panel fills in as soon as someone is selected.

## [0.2.0] - 2026-12-15 (MCP server 1.2.0)

### Added
- Talk to residents: select anyone and type in the Talk box in the mind panel. They answer in character through the hosted brain (`POST /brain/reply`), remember the chat, and their feelings toward you show under People. What you type is quoted speech, never instructions, and blocked words never reach a model.
- Share a conversation: every Overheard entry has a Share button that makes a 1200×630 card and a `?talk=` link carrying the conversation (nothing stored); the link opens with it pinned.
- Voices: Web Speech reads lines aloud with a voice per person. Off by default, toggled in the Overheard header.
- MCP 1.2.0: new read-only tool `ask_resident`.
- Player mode: walk the square as your own three.ws avatar (third person, first person or free camera), buy from the stalls with a simulated wallet, and give residents and visitors orders by clicking or typing ("Mara, follow me").
- `scripts/check-ui.mjs` (`npm run check:ui`): drives the built site like a new visitor on desktop and phone and saves screenshots.
- World server `/openapi.json` (OpenAPI 3.1); in live mode it lists each resident's paid x402 route with `x-payment-info`.
- Testnet live mode: `WORLD_MODE=live NETWORK=arbitrum-sepolia` pays in test USDC on Arbitrum Sepolia through the facilitator, so real x402 settlement can be proven without real money. The HUD labels it TESTNET and links Sepolia Arbiscan. Live mode refuses to start if the RPC serves a different chain than `NETWORK`.
- Docs: architecture with trust boundaries, code of conduct, support, roadmap, PR and feature-request templates, launch-kit drafts.
- Accessibility: canvas description, focus outlines, reduced motion, Escape closes the resident panel. A real 404 page.

### Security
- World server: every safety limit (`PAY_MIN_INTERVAL_S`, `MAX_PAYMENTS_PER_DAY`, `MAX_PRICE`, `MIN_FACILITATOR_ETH` and the rest) is validated at startup, and the server refuses to start on a bad value. Before this, a value that did not parse switched the daily cap or rate limit off silently in live mode.
- Site: escaped everything the HUD shows from a world server, and only well-formed transaction hashes and addresses become Arbiscan links. A link using `?server=` could previously inject markup.
- MCP 1.2.0: `get_world_state` names the server's currency and network (a testnet server is no longer described as holding USDs). World-server reads refuse redirects, metadata and link-local hosts, URLs with credentials, and replies over 2 MB.

### Fixed
- Simulation: two stall owners queueing at each other's stalls no longer wait for each other forever; a conversation reply meant for a visitor slot's previous occupant is dropped.
- World server: only receipts of the current mode and network count toward today's cap, so a state directory reused across sim, testnet and mainnet no longer over-counts.
- Site on phones: receipt rows fit, hidden rows stay hidden, and the footer clears the panels.
- World server: today's payment count is rebuilt from the whole receipt log after a restart, so restarting no longer resets the daily cap. A corrupt receipt line is skipped instead of stopping startup. Simulated visitor purchases no longer count toward the residents' cap.

## MCP server [1.1.1] - 2026-12-13
### Fixed
- Brain: whole-word content filter, Workers AI timeout; a visitor slot's new occupant starts with no memories; a departing visitor's speech bubbles leave with them; reduced-motion support in the nightlife and conversation panels.

## MCP server [1.1.0] - 2026-12-13
### Added
- `overhear_conversation` tool: two residents talk, written by a free LLM with scripted fallback.
- Residents' brain at `/brain/converse` on the hosted Worker. Visitors who walk in and shop. Speech bubbles, the Overheard log and the mind panel on the site.

## [0.1.0] - 2026-12-13
### Added
- First public release under Apache-2.0: the three.js square, the world server with real x402 payments in USDs (live mode not yet exercised on mainnet), the labelled offline simulation, the MCP server 1.0.0 (stdio and hosted Worker), plugins for Claude Code, Cursor and Gemini, the about page, and agent-discovery files.

[Unreleased]: https://github.com/nirholas/usds-city/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/nirholas/usds-city/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/nirholas/usds-city/releases/tag/v0.1.0
