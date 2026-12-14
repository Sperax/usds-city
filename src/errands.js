/**
 * Daily errands for play mode: five small goals, the same for everyone on a
 * given UTC day, tracked from the simulation's own events (a purchase, a
 * treat, an order someone carried out). No DOM here, so the rules are tested
 * in Node; player.js draws the checklist.
 */

const you = (e) => e.type === 'pay:ok' && e.buyer === 'you' && e.service !== 'tip';
const did = (cmd) => (e) => (e.type === 'command' && e.cmd === cmd ? e.who : null);

/** Each errand counts distinct keys; it is done once it has `need` of them. */
export const ERRANDS = [
  { id: 'espresso', text: 'Buy an espresso from Mara', need: 1, key: (e) => (you(e) && e.stall === 'coffee' ? 'x' : null) },
  { id: 'croissant', text: 'Buy a croissant from Theo', need: 1, key: (e) => (you(e) && e.stall === 'bakery' ? 'x' : null) },
  { id: 'trim', text: 'Get a trim from Dario', need: 1, key: (e) => (you(e) && e.stall === 'barber' ? 'x' : null) },
  { id: 'bouquet', text: 'Buy a bouquet from Lena', need: 1, key: (e) => (you(e) && e.stall === 'florist' ? 'x' : null) },
  { id: 'three-stalls', text: 'Buy from three different stalls', need: 3, key: (e) => (you(e) ? e.stall : null) },
  { id: 'treat', text: 'Get someone to bring you a treat', need: 1, key: (e) => (e.type === 'treat' && e.to === 'you' ? 'x' : null) },
  { id: 'dance', text: 'Get three people dancing', need: 3, key: did('dance') },
  { id: 'fire', text: 'Send two people to the fire', need: 2, key: did('fire') },
  { id: 'parade', text: 'Have two people follow you', need: 2, key: did('follow') },
  { id: 'tip', text: 'Have someone tip a performer', need: 1, key: (e) => (did('tip')(e) ? 'x' : null) },
  { id: 'introduce', text: 'Introduce two people to each other', need: 1, key: (e) => (did('chat')(e) ? 'x' : null) },
  { id: 'errand-boy', text: 'Send someone shopping', need: 1, key: (e) => (did('buy')(e) ? 'x' : null) },
  { id: 'wave', text: 'Get three people to wave', need: 3, key: did('wave') },
];

export const PER_DAY = 5;

/** The UTC day as YYYY-MM-DD. */
export function dayOf(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

/** Today's errands: a stable shuffle of the pool seeded by the day. At most two purchases, so a 5 USDs wallet always covers them. */
export function errandsFor(day) {
  let h = 2166136261;
  for (const c of day) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const rand = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
  const pool = [...ERRANDS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const buys = new Set(['espresso', 'croissant', 'trim', 'bouquet', 'three-stalls']);
  const out = [];
  let spend = 0;
  for (const x of pool) {
    if (buys.has(x.id) && spend >= 2) continue;
    if (buys.has(x.id)) spend++;
    out.push(x);
    if (out.length === PER_DAY) break;
  }
  return out;
}

export class Errands {
  /**
   * @param {object} o
   * @param {string} [o.day]  YYYY-MM-DD, default today (UTC)
   * @param {{ get(): any, set(v: any): void }} [o.store]  where progress is kept
   */
  constructor({ day = dayOf(), store = null } = {}) {
    this.day = day;
    this.store = store;
    this.list = errandsFor(day);
    const saved = safe(() => store?.get());
    const prog = saved && saved.day === day && saved.progress && typeof saved.progress === 'object' ? saved.progress : {};
    this.progress = Object.fromEntries(this.list.map((x) => [x.id, new Set(Array.isArray(prog[x.id]) ? prog[x.id].slice(0, x.need) : [])]));
  }

  done(id) {
    const x = this.list.find((e) => e.id === id);
    return !!x && this.progress[id].size >= x.need;
  }

  get count() {
    return this.list.filter((x) => this.done(x.id)).length;
  }

  get complete() {
    return this.count === this.list.length;
  }

  /** Feed one simulation event. Returns the errands it finished (usually none). */
  record(e) {
    const finished = [];
    let changed = false;
    for (const x of this.list) {
      if (this.done(x.id)) continue;
      const k = safe(() => x.key(e));
      if (k == null || this.progress[x.id].has(String(k))) continue;
      this.progress[x.id].add(String(k));
      changed = true;
      if (this.done(x.id)) finished.push(x);
    }
    if (changed) this.save();
    return finished;
  }

  /** The checklist as plain rows: text, how far along, done. */
  rows() {
    return this.list.map((x) => ({ id: x.id, text: x.text, have: Math.min(this.progress[x.id].size, x.need), need: x.need, done: this.done(x.id) }));
  }

  save() {
    safe(() => this.store?.set({ day: this.day, progress: Object.fromEntries(Object.entries(this.progress).map(([k, v]) => [k, [...v]])) }));
  }
}

function safe(fn) {
  try {
    return fn();
  } catch {
    return undefined;
  }
}
