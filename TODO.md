# To do

The next concrete tasks, highest priority first. The full list of features is in [docs/FEATURES.md](docs/FEATURES.md), and the order of the bigger pieces in [ROADMAP.md](ROADMAP.md). When you finish one, tick it here, update its mark in `docs/FEATURES.md` and add it to `CHANGELOG.md`.

## Priority 1: the base
- [x] Fix avatar poses: clips fitted against the rest pose, world-aligned clips converted, seats at the right height (`src/clips.js`)
- [x] Moods with causes and timers (`shared/life.js`)
- [x] Traits that change needs, choices and friendships
- [x] Skills that grow with practice and improve the service
- [x] Friendships between residents, with stages
- [x] Small wants and big goals that steer what people do
- [x] Life panel, mood dots on name tags, mood faces on cards
- [x] Pause, double and four-times speed
- [x] Progress kept in the browser, with Start over

## Priority 2: a day in their life
- [ ] Day and night lighting from the simulation clock (`src/scene.js`)
- [ ] Sleep: residents go home when tired and come back rested (today they nap on a bench)
- [ ] Opening hours per stall, and quiet and busy times for visitors
- [x] Breaking points: sleep on a bench or leave to eat when energy or food runs out
- [x] Tired, sad and confident walks and idles (`MOOD_IDLE` and `SLUMP` in `src/clip-names.js`)
- [ ] Props in hands: cup, croissant, bouquet
- [x] Friendships fade slowly without contact

## Priority 3: more to do with people
- [ ] Choose how to talk in play mode: joke, compliment, ask, argue, apologise
- [ ] Group conversations at the fire pit
- [ ] Queue of orders per person, shown and cancellable
- [ ] Story log per resident, fed by the `life` events
- [ ] Turn a resident's want into one of your errands
- [ ] Likes and dislikes, used by gifts and small talk

## Priority 4: shape the square
- [ ] Residents, stalls and traits from a data file
- [ ] Resident creator
- [ ] Build mode with shareable layouts
- [ ] Throw a party, with a score
- [ ] Business panel: takings, best seller, customers lost to the line
- [ ] Regular visitors with names and memories

## World server
- [ ] Save residents' lives on the world server (`CitySim.save()`), as the browser does
- [ ] Hosted world server in simulation mode
- [ ] Prove testnet settlement end to end

## Upkeep
- [ ] Fix the `xbot-*` clips at their source in three.ws, so every app that uses them benefits
- [ ] Run `npm run check:poses` and `npm run check:ui` in CI
