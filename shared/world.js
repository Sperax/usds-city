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

/** Prices are decimal USDs strings so they convert to atomic units exactly. */
export const STALLS = [
  {
    id: 'coffee',
    name: 'Espresso Cart',
    x: -7.2, z: -2.6, face: 1.25,
    service: { id: 'espresso', label: 'Espresso', price: '0.05', gains: { energy: 45, social: 4 }, seconds: 14, use: 'stand' },
  },
  {
    id: 'bakery',
    name: 'Bakery Table',
    x: -3.6, z: -7.4, face: 0.45,
    service: { id: 'croissant', label: 'Croissant', price: '0.04', gains: { hunger: 50 }, seconds: 16, use: 'stand' },
  },
  {
    id: 'fruit',
    name: 'Fruit Stand',
    x: 2.6, z: -8.0, face: -0.3,
    service: { id: 'fruit-cup', label: 'Fruit cup', price: '0.03', gains: { hunger: 32, energy: 6 }, seconds: 12, use: 'stand' },
  },
  {
    id: 'barber',
    name: 'Street Barber',
    x: 7.6, z: -4.4, face: -1.05,
    service: { id: 'trim', label: 'Trim', price: '0.10', gains: { style: 70, social: 10 }, seconds: 30, use: 'sit' },
  },
  {
    id: 'chess',
    name: 'Chess Table',
    x: 8.2, z: 2.8, face: -1.9,
    service: { id: 'chess-game', label: 'Chess game', price: '0.05', gains: { fun: 40, social: 22 }, seconds: 34, use: 'sit' },
  },
  {
    id: 'dj',
    name: 'Boombox Corner',
    x: 3.8, z: 8.2, face: -2.75,
    service: { id: 'dance-set', label: 'Dance set', price: '0.03', gains: { fun: 45, social: 12, energy: -6 }, seconds: 24, use: 'dance' },
  },
  {
    id: 'busker',
    name: 'Busker Spot',
    x: -3.4, z: 8.0, face: 2.8,
    service: { id: 'song', label: 'Song request', price: '0.02', gains: { fun: 30, social: 6 }, seconds: 18, use: 'watch' },
  },
  {
    id: 'florist',
    name: 'Flower Stall',
    x: -8.0, z: 4.0, face: 2.05,
    service: { id: 'bouquet', label: 'Bouquet', price: '0.06', gains: { social: 18, style: 8 }, seconds: 10, use: 'gift' },
  },
];

/**
 * Free places. Benches restore energy, the fire pit is where people gather and
 * talk, and the wander points keep the square from looking like a queue.
 */
export const BENCHES = [
  { id: 'bench-w', x: -3.2, z: -1.6, face: 0.9 },
  { id: 'bench-e', x: 3.4, z: -1.2, face: -1.2 },
  { id: 'bench-s', x: 0.4, z: 4.4, face: 3.1 },
];
export const FIRE_PIT = { x: 0, z: 0.6, r: 0.9 };
export const WANDER = [
  [-11, -9], [0, -12], [11, -9], [12, 0], [11, 9], [0, 12], [-11, 9], [-12, 0], [-5, 3], [5, 3], [0, -4],
];

/** How far agents may walk from the centre; the photo backdrop holds up inside this. */
export const WALK_RADIUS = 14;

/**
 * The residents. Each runs one stall and works it whenever nothing else is
 * worth more (the poorer they are, the more work is worth), and spends the
 * rest of their time as a customer of the others. `avatar` is a
 * three.ws avatar slug; `gait` picks the walk clip.
 */
export const AGENTS = [
  { id: 'mara',  name: 'Mara',  role: 'Barista',     stall: 'coffee',  avatar: 'realistic-female', gait: 'f' },
  { id: 'theo',  name: 'Theo',  role: 'Baker',       stall: 'bakery',  avatar: 'realistic-male',   gait: 'm' },
  { id: 'ines',  name: 'Ines',  role: 'Fruit seller', stall: 'fruit',  avatar: 'michelle',         gait: 'f' },
  { id: 'dario', name: 'Dario', role: 'Barber',      stall: 'barber',  avatar: 'default',          gait: 'm' },
  { id: 'kofi',  name: 'Kofi',  role: 'Chess hustler', stall: 'chess', avatar: 'realistic-male',   gait: 'm' },
  { id: 'juno',  name: 'Juno',  role: 'DJ',          stall: 'dj',      avatar: 'selfie-girl',      gait: 'f' },
  { id: 'sol',   name: 'Sol',   role: 'Busker',      stall: 'busker',  avatar: 'default',          gait: 'm' },
  { id: 'lena',  name: 'Lena',  role: 'Florist',     stall: 'florist', avatar: 'studio',           gait: 'f' },
];

export const NEEDS = ['energy', 'hunger', 'fun', 'social', 'style'];

/** Loss per sim hour. One sim hour is SIM_SECONDS_PER_HOUR real seconds. */
export const NEED_DECAY = { energy: 2.4, hunger: 3.2, fun: 3.4, social: 2.6, style: 1.2 };
export const SIM_SECONDS_PER_HOUR = 150;

export const stallById = Object.fromEntries(STALLS.map((s) => [s.id, s]));
export const agentById = Object.fromEntries(AGENTS.map((a) => [a.id, a]));

/** Where a customer stands to be served: 1.3 m in front of the stall. */
export function servicePoint(stall, offset = 1.3) {
  return { x: stall.x + Math.sin(stall.face) * offset, z: stall.z + Math.cos(stall.face) * offset };
}

/** Where the owner stands: just behind the stall. */
export function workPoint(stall) {
  return { x: stall.x - Math.sin(stall.face) * 0.75, z: stall.z - Math.cos(stall.face) * 0.75 };
}
