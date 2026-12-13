/**
 * The city square: where the stalls stand, who runs them, and what they sell.
 *
 * Shared by the server (authoritative simulation + real x402 payments) and the
 * browser (rendering, and the offline simulation fallback). Coordinates are in
 * metres on the ground plane: +x east, +z south, origin at the middle of the
 * square. `face` is the yaw (radians) a stall's front points toward.
 */

/** three.ws serves its avatars and animation clips with open CORS. */
export const THREE_WS = 'https://three.ws';

/** Yaw that points from (x, z) toward (tx, tz). */
export const toward = (x, z, tx = 0, tz = -1) => Math.atan2(tx - x, tz - z);

/**
 * The stalls stand in a horseshoe around the fire pit, open to the south where
 * the camera starts, with the fountain and the shopfronts behind them.
 * Prices are decimal USDs strings so they convert to atomic units exactly.
 */
export const STALLS = [
  {
    id: 'coffee',
    name: 'Espresso Cart',
    x: -7.6, z: -1.8, face: toward(-7.6, -1.8),
    service: { id: 'espresso', label: 'Espresso', price: '0.05', gains: { energy: 45, social: 4 }, seconds: 14, use: 'stand' },
  },
  {
    id: 'bakery',
    name: 'Bakery Table',
    x: -5.6, z: -6.2, face: toward(-5.6, -6.2),
    service: { id: 'croissant', label: 'Croissant', price: '0.04', gains: { hunger: 50 }, seconds: 16, use: 'stand' },
  },
  {
    id: 'fruit',
    name: 'Fruit Stand',
    x: -1.6, z: -8.6, face: toward(-1.6, -8.6),
    service: { id: 'fruit-cup', label: 'Fruit cup', price: '0.03', gains: { hunger: 32, energy: 6 }, seconds: 12, use: 'stand' },
  },
  {
    id: 'barber',
    name: 'Street Barber',
    x: 2.8, z: -8.4, face: toward(2.8, -8.4),
    service: { id: 'trim', label: 'Trim', price: '0.10', gains: { style: 70, social: 10 }, seconds: 30, use: 'sit' },
  },
  {
    id: 'chess',
    name: 'Chess Table',
    x: 6.6, z: -5.6, face: toward(6.6, -5.6),
    service: { id: 'chess-game', label: 'Chess game', price: '0.05', gains: { fun: 40, social: 22 }, seconds: 34, use: 'sit' },
  },
  {
    id: 'dj',
    name: 'Boombox Corner',
    x: 8.2, z: -1.2, face: toward(8.2, -1.2),
    service: { id: 'dance-set', label: 'Dance set', price: '0.03', gains: { fun: 45, social: 12, energy: -6 }, seconds: 24, use: 'dance' },
  },
  {
    id: 'busker',
    name: 'Busker Spot',
    x: -8.4, z: 3.4, face: toward(-8.4, 3.4),
    service: { id: 'song', label: 'Song request', price: '0.02', gains: { fun: 30, social: 6 }, seconds: 18, use: 'watch' },
  },
  {
    id: 'florist',
    name: 'Flower Stall',
    x: 8.0, z: 3.6, face: toward(8.0, 3.6),
    service: { id: 'bouquet', label: 'Bouquet', price: '0.06', gains: { social: 18, style: 8 }, seconds: 10, use: 'gift' },
  },
];

/**
 * Free places. Benches restore energy, the fire pit is where people gather and
 * talk, and the wander points keep the square from looking like a queue.
 */
export const FIRE_PIT = { x: 0, z: -1.6, r: 0.9 };
export const BENCHES = [
  { id: 'bench-w', x: -3.0, z: -0.4, face: toward(-3.0, -0.4, FIRE_PIT.x, FIRE_PIT.z) },
  { id: 'bench-e', x: 3.0, z: -0.4, face: toward(3.0, -0.4, FIRE_PIT.x, FIRE_PIT.z) },
  { id: 'bench-n', x: 0.2, z: -4.6, face: toward(0.2, -4.6, FIRE_PIT.x, FIRE_PIT.z) },
];
export const WANDER = [
  [-10, -9], [0, -12], [10, -9], [12, 0], [10, 7], [0, 9], [-10, 7], [-12, 0], [-4, 4], [4, 4], [0, 2.5],
];

/** How far agents may walk from the centre; the photo backdrop holds up inside this. */
export const WALK_RADIUS = 14;

/**
 * The residents. Each runs one stall and works it whenever nothing else is
 * worth more (the poorer they are, the more work is worth), and spends the
 * rest of their time as a customer of the others. `avatar` is a
 * three.ws avatar slug; `gait` picks the walk clip; `look` recolours clothes
 * and hair so three realistic bodies make eight different people.
 */
export const AGENTS = [
  { id: 'mara',  name: 'Mara',  role: 'Barista',       stall: 'coffee',  avatar: 'realistic-female', gait: 'f', look: { top: '#2f5d50', bottom: '#2a2a30', shoes: '#e8e4dc', hair: '#3b2a20', height: 1.66 } },
  { id: 'theo',  name: 'Theo',  role: 'Baker',         stall: 'bakery',  avatar: 'realistic-male',   gait: 'm', look: { top: '#eee8dc', bottom: '#5b5e66', shoes: '#3a2c22', hair: '#5a4632', height: 1.82, glasses: false } },
  { id: 'ines',  name: 'Ines',  role: 'Fruit seller',  stall: 'fruit',   avatar: 'realistic-female', gait: 'f', look: { top: '#c9962e', bottom: '#3c4a63', shoes: '#ffffff', hair: '#141110', height: 1.61 } },
  { id: 'dario', name: 'Dario', role: 'Barber',        stall: 'barber',  avatar: 'default',          gait: 'm', look: { top: '#1d1d21', bottom: '#2f3a52', shoes: '#151515', hair: '#1a1714', height: 1.78, glasses: false } },
  { id: 'kofi',  name: 'Kofi',  role: 'Chess hustler', stall: 'chess',   avatar: 'realistic-male',   gait: 'm', look: { top: '#6e2430', bottom: '#2b2b2e', shoes: '#d8d2c8', hair: '#0f0d0c', height: 1.85 } },
  { id: 'juno',  name: 'Juno',  role: 'DJ',            stall: 'dj',      avatar: 'realistic-female', gait: 'f', look: { top: '#3b2a5c', bottom: '#151518', shoes: '#c4c0ba', hair: '#d8cbb0', height: 1.7 } },
  { id: 'sol',   name: 'Sol',   role: 'Busker',        stall: 'busker',  avatar: 'default',          gait: 'm', look: { top: '#556b3a', bottom: '#8a7556', shoes: '#4a3526', hair: '#3a2a1c', height: 1.75 } },
  { id: 'lena',  name: 'Lena',  role: 'Florist',       stall: 'florist', avatar: 'realistic-female', gait: 'f', look: { top: '#b98a8a', bottom: '#e2dccf', shoes: '#7a5a44', hair: '#7a3b22', height: 1.68 } },
];

export const NEEDS = ['energy', 'hunger', 'fun', 'social', 'style'];

/** Loss per sim hour. One sim hour is SIM_SECONDS_PER_HOUR real seconds. */
export const NEED_DECAY = { energy: 2.4, hunger: 3.2, fun: 3.4, social: 2.6, style: 1.2 };
export const SIM_SECONDS_PER_HOUR = 150;

export const stallById = Object.fromEntries(STALLS.map((s) => [s.id, s]));
export const agentById = Object.fromEntries(AGENTS.map((a) => [a.id, a]));

/** Where a customer stands to be served: 1.45 m in front of the stall. */
export function servicePoint(stall, offset = 1.45) {
  return { x: stall.x + Math.sin(stall.face) * offset, z: stall.z + Math.cos(stall.face) * offset };
}

/** Where the owner stands: just behind the stall. */
export function workPoint(stall) {
  return { x: stall.x - Math.sin(stall.face) * 1.0, z: stall.z - Math.cos(stall.face) * 1.0 };
}

/**
 * Visitors: passers-by who walk in from the streets around the square, shop at
 * a few stalls, and leave. They bring outside money into the square, so the
 * residents' takings grow. A host turns them on with its own payment rail;
 * they are off unless it does.
 */
export const VISITOR_NAMES = [
  'Ava', 'Ben', 'Chloe', 'Dev', 'Elif', 'Femi', 'Greta', 'Hugo', 'Isla', 'Jonas', 'Kaya', 'Luca', 'Mina', 'Nils',
  'Omar', 'Pia', 'Quinn', 'Rosa', 'Sami', 'Tara', 'Umi', 'Vik', 'Wren', 'Xavi', 'Yara', 'Zane', 'Noor', 'Ike',
];

/** Where visitors appear and leave: just outside the walkable square, away from the opening camera. */
export const GATES = [
  [-17, -3], [17, -3], [-12, -12.5], [12, -12.5], [0, -17], [-15.5, 7], [15.5, 7], [-6, -16], [6, -16],
];

const TOPS = ['#2d4a6b', '#7b2e2e', '#3f5e3a', '#c7b8a0', '#1f1f24', '#8a5a2b', '#5b3a6e', '#d9d4c7', '#2f6f73', '#a3423a', '#46505e', '#b08d3c'];
const BOTTOMS = ['#22252c', '#3b4252', '#5c4b3b', '#6b6f78', '#1a1a1d', '#2e3a4f', '#8c8577', '#403a33'];
const SHOES = ['#f0ece4', '#1c1c1c', '#5a4030', '#8b8b8b', '#2a2f3a'];
const HAIR = ['#14110f', '#3b2a20', '#5a4632', '#8a6a46', '#c9b48a', '#6e3420', '#2a2522', '#9a9690'];
const VISITOR_AVATARS = [['realistic-female', 'f'], ['realistic-male', 'm'], ['default', 'm']];

/**
 * A visitor's look from their slot and seed. The avatar body is fixed per slot
 * so a browser can restyle the same model for each new visitor; clothes, hair,
 * height and name change every time someone new walks in.
 */
export function visitorLook(slot, seed) {
  const [avatar, gait] = VISITOR_AVATARS[slot % VISITOR_AVATARS.length];
  let s = seed >>> 0;
  const pick = (list) => {
    s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0;
    return list[s % list.length];
  };
  return {
    avatar,
    gait,
    name: pick(VISITOR_NAMES),
    look: {
      top: pick(TOPS), bottom: pick(BOTTOMS), shoes: pick(SHOES), hair: pick(HAIR),
      height: (gait === 'f' ? 1.58 : 1.7) + (pick([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]) / 100),
      glasses: false,
    },
  };
}
