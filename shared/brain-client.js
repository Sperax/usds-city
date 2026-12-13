/**
 * The brain client: turns two sim agents into a conversation.
 *
 * It asks the brain endpoint (free LLMs behind the usds-city Worker) to write
 * what they say, remembers what each person lived through and how every pair
 * gets on, and falls back to scripted small talk whenever the LLM is busy,
 * rate-limited or unreachable. converse() never rejects, so a chat is never
 * silent. No DOM or Node dependencies: the browser and the world server both
 * use it.
 *
 *   const brain = createBrain();                       // default endpoint
 *   new CitySim({ ..., converse: brain.converse });
 */
import { smalltalk } from './smalltalk.js';

export const BRAIN_URL = 'https://usds-city.nirholas.workers.dev/brain';

/** Personalities for the residents. Visitors without one get a short generated sketch. */
export const PERSONAS = {
  mara: 'Barista, 29, quick-witted and a little sarcastic, knows everyone\'s order and everyone\'s secrets. Saving up to open a real café.',
  theo: 'Baker, 41, gentle giant, up since 4am, proud of his croissants, worries about his teenage daughter, laughs at his own jokes.',
  ines: 'Fruit seller, 34, sharp businesswoman from Lisbon, haggles for fun, very direct, secretly a romantic.',
  dario: 'Street barber, 38, smooth talker, judges everyone\'s hair, tells long stories about Naples, loves football.',
  kofi: 'Chess hustler, 45, calm and theatrical, never loses on purpose, quotes proverbs, a bit of a philosopher.',
  juno: 'DJ, 26, night owl, loud and generous, lives for the drop, always trying to get people dancing.',
  sol: 'Busker, 31, dreamy songwriter with a ukulele, broke but happy, writes songs about the people on the square.',
  lena: 'Florist, 36, warm matchmaker, notices who likes whom, gives flowers as gossip currency.',
};

const MEMORY = 12;
const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
// Visitor slots keep their id (v0, v1, …) for every new arrival and count arrivals in gen.
const genOf = (x) => x?.gen ?? 0;

function hourText(h) {
  if (h == null || !Number.isFinite(Number(h))) return '';
  const hh = Math.floor(Number(h)) % 24;
  const mm = Math.floor((Number(h) - Math.floor(Number(h))) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/**
 * @param {object} [opts]
 * @param {string|null} [opts.url]  brain endpoint; null for scripted talk only
 * @param {typeof fetch} [opts.fetch]
 * @param {number} [opts.timeoutMs]
 * @param {number} [opts.minGapMs]  least time between LLM requests from this client
 * @param {number} [opts.maxInFlight]
 * @param {() => number} [opts.rand]
 */
export function createBrain(opts = {}) {
  const url = opts.url === undefined ? BRAIN_URL : opts.url;
  const doFetch = opts.fetch || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  const timeoutMs = opts.timeoutMs ?? 15000;
  const minGapMs = opts.minGapMs ?? 3500;
  const maxInFlight = opts.maxInFlight ?? 2;
  const rand = opts.rand || Math.random;

  const memories = new Map(); // id → [string]
  const thoughts = new Map(); // id → string
  const affinity = new Map(); // pair → number
  const recent = []; // square-wide happenings
  const people = new Map(); // id → { ref, gen }: the sim agent last seen under this id
  let inFlight = 0;
  let lastAsk = -Infinity;
  let backoffUntil = 0;
  const stats = { llm: 0, scripted: 0, source: null };

  const remember = (id, text) => {
    const list = memories.get(id) || [];
    list.push(text);
    while (list.length > MEMORY) list.shift();
    memories.set(id, list);
  };

  /** Drop everything known about whoever held this id: their memories, thought and relationships. */
  function forget(id) {
    memories.delete(id);
    thoughts.delete(id);
    for (const k of [...affinity.keys()]) {
      const [x, y] = k.split('|');
      if (x === id || y === id) affinity.delete(k);
    }
    people.delete(id);
  }

  /** A new person under a known id (a visitor slot's next arrival) starts with a blank slate. */
  function track(x) {
    const seen = people.get(x.id);
    if (seen && seen.gen !== genOf(x)) forget(x.id);
    people.set(x.id, { ref: x, gen: genOf(x) });
  }

  /** Before reading by id: the agent object is updated in place, so a changed gen means a new arrival. */
  function current(id) {
    const seen = people.get(id);
    if (seen && genOf(seen.ref) !== seen.gen) forget(id);
    return id;
  }

  function person(x) {
    const def = x.def || x;
    return {
      id: x.id,
      name: def.name || x.name || x.id,
      role: def.role || x.role || (def.visitor ? 'out for the night' : 'local'),
      persona: def.persona || PERSONAS[x.id] || (def.visitor ? `Visitor out for the evening, ${def.role || 'curious and chatty'}.` : ''),
      mood: x.mood || '',
      doing: x.act || '',
      balance: Number.isFinite(Number(x.balance)) ? Number(x.balance) : null,
      needs: x.needs || null,
      memories: (memories.get(x.id) || []).slice(-5),
    };
  }

  async function ask(body) {
    if (!url || !doFetch) return null;
    const now = Date.now();
    if (inFlight >= maxInFlight || now - lastAsk < minGapMs || now < backoffUntil) return null;
    inFlight++;
    lastAsk = now;
    // One deadline for the request and the body read.
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const res = await doFetch(`${url.replace(/\/$/, '')}/converse`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        ...(ctrl ? { signal: ctrl.signal } : {}),
      });
      if (res.status === 429 || res.status >= 500) backoffUntil = Date.now() + (res.status === 429 ? 30000 : 10000);
      if (!res.ok) return null;
      const j = await res.json();
      return Array.isArray(j?.lines) && j.lines.length ? j : null;
    } catch {
      backoffUntil = Date.now() + 8000;
      return null;
    } finally {
      if (timer) clearTimeout(timer);
      inFlight--;
    }
  }

  /** Write a conversation between sim agents a and b. Never rejects. */
  async function converse(a, b, ctx = {}) {
    track(a);
    track(b);
    const gens = [genOf(a), genOf(b)];
    const key = pairKey(a.id, b.id);
    const body = {
      a: person(a),
      b: person(b),
      time: hourText(ctx.hour),
      place: ctx.place || 'the square',
      affinity: affinity.get(key) || 0,
      nearby: ctx.nearby || [],
      recent: [...recent.slice(-3), ...(ctx.recent || [])].slice(-5),
      stalls: ctx.stalls || [],
    };
    let conv = await ask(body);
    if (conv) stats.llm++;
    else {
      conv = smalltalk(body, rand);
      stats.scripted++;
    }
    stats.source = conv.source || 'llm';
    const result = (aff) => ({ topic: conv.topic, lines: conv.lines, intents: conv.intents || [], thoughts: conv.thoughts || {}, affinity: aff, source: conv.source || 'llm' });

    // Someone left while the LLM was writing (their slot may already hold the next visitor):
    // the talk never happened, so nobody remembers it.
    if (genOf(a) !== gens[0] || genOf(b) !== gens[1]) return result(affinity.get(key) || 0);

    // Remember it on both sides, and let the pair's feelings move.
    const aff = Math.max(-100, Math.min(100, (affinity.get(key) || 0) + (Number(conv.affinity) || 0)));
    affinity.set(key, aff);
    const last = (id) => conv.lines.filter((l) => l.speaker === id).at(-1)?.text;
    remember(a.id, `Talked with ${body.b.name} about ${conv.topic}${last(b.id) ? `; ${body.b.name} said "${last(b.id)}"` : ''}`);
    remember(b.id, `Talked with ${body.a.name} about ${conv.topic}${last(a.id) ? `; ${body.a.name} said "${last(a.id)}"` : ''}`);
    for (const [id, t] of Object.entries(conv.thoughts || {})) thoughts.set(id, t);
    recent.push(`${body.a.name} and ${body.b.name} talked about ${conv.topic}`);
    while (recent.length > 10) recent.shift();

    return result(aff);
  }

  return {
    converse,
    /** Note something that happened, for memories and square-wide gossip. */
    note(text, ids = []) {
      for (const id of ids) remember(id, text);
      recent.push(text);
      while (recent.length > 10) recent.shift();
    },
    forget,
    memoriesOf: (id) => [...(memories.get(current(id)) || [])],
    thoughtOf: (id) => thoughts.get(current(id)) || null,
    affinityOf: (a, b) => affinity.get(pairKey(current(a), current(b))) || 0,
    relationshipsOf(id) {
      current(id);
      for (const other of [...people.keys()]) current(other);
      const out = [];
      for (const [k, v] of affinity) {
        const [x, y] = k.split('|');
        if (x === id || y === id) out.push({ with: x === id ? y : x, affinity: v });
      }
      return out.sort((p, q) => q.affinity - p.affinity);
    },
    stats: () => ({ ...stats }),
  };
}
