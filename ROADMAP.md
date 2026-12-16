# Roadmap

What is planned, roughly in order. Nothing here is promised by a date. Every life-simulation feature, built or not, is listed in [docs/FEATURES.md](docs/FEATURES.md); the next concrete tasks are in [TODO.md](TODO.md).

## Now: people worth watching
The base that later features build on. Done:
- Moods with causes, traits, skills, friendships, small wants and big goals.
- Breaking points when energy or food runs out, moods you can see in how people walk, and friendships that fade.
- Pause and speed controls, and progress that carries on between visits.
- Avatars that stand, sit and dance properly, checked by `npm run check:poses`.

Left:
- First real x402 settlement on Arbitrum Sepolia with the testnet mode (`NETWORK=arbitrum-sepolia`, test USDC), then on Arbitrum One with small USDs balances.

## Next: a day in their life
- Day and night from the clock, sleep, opening hours, and quiet and busy times.
- Choosing how to talk, and group conversations.
- Cups, bread and flowers in people's hands.
- Orders in a queue, a story log for each resident, and helping someone's wish come true.

## After that: shape the square
- A resident creator, and residents and stalls from data files.
- Build mode with shareable layouts.
- Parties, contests, reviews and a business panel.
- Regular visitors who come back, and may move in.

## Later: a bigger world
- Weather, seasons, a calendar and festivals.
- Homes, households and gentle romance for adults.
- Pets, more hobbies, careers and places to go.
- A hosted world server, so the public site can show a server simulation (and later live payments) instead of only the in-browser simulation.
- Publish the MCP server to the official MCP Registry (`server.json` is ready).
- Shareable replays of a simulated night (the simulation is seeded and deterministic).

Ideas and votes are welcome in [issues](https://github.com/nirholas/usds-city/issues).
