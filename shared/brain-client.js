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
 *   const r = await brain.reply(agent, 'Hi! What is good here?');   // someone talks to a resident
 */
import { smalltalk, smallreply } from './smalltalk.js';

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
const CHAT = 12; // turns kept per resident when someone talks to them
const YOU = 'you'; // the person at the screen (or an agent) talking to residents
// While someone is talking to a resident, the background chatter stays scripted so their replies get the LLM budget.
const REPLY_PRIORITY_MS = 25000;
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
  const chats = new Map(); // id → { token, turns: [{ who: 'you' | 'them', text }] }
  let inFlight = 0;
  let lastAsk = -Infinity;
  let lastReplyAt = -Infinity;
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
    chats.delete(id);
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

  /** POST to the brain; null on any failure. Background talk is paced; a reply to a person is not. */
  async function ask(body, path = 'converse') {
    if (!url || !doFetch) return null;
    const now = Date.now();
    if (now < backoffUntil) return null;
    if (path === 'converse' && (inFlight >= maxInFlight || now - lastAsk < minGapMs || now - lastReplyAt < REPLY_PRIORITY_MS)) return null;
    inFlight++;
    if (path === 'converse') lastAsk = now;
    // One deadline for the request and the body read.
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const res = await doFetch(`${url.replace(/\/$/, '')}/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        ...(ctrl ? { signal: ctrl.signal } : {}),
      });
      if (res.status === 429 || res.status >= 500) backoffUntil = Date.now() + (res.status === 429 ? 30000 : 10000);
      if (!res.ok) return null;
      const j = await res.json();
      if (path === 'reply') return typeof j?.text === 'string' && j.text ? j : null;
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
    // A host that keeps score itself (the simulation, for residents) says where the pair stands.
    if (Number.isFinite(ctx.affinity)) affinity.set(key, ctx.affinity);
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
    const delta = Number(conv.affinity) || 0;
    const result = (aff) => ({ delta, topic: conv.topic, lines: conv.lines, intents: conv.intents || [], thoughts: conv.thoughts || {}, affinity: aff, source: conv.source || 'llm' });

    // Someone left while the LLM was writing (their slot may already hold the next visitor):
    // the talk never happened, so nobody remembers it.
    if (genOf(a) !== gens[0] || genOf(b) !== gens[1]) return result(affinity.get(key) || 0);

    // Remember it on both sides, and let the pair's feelings move.
    const aff = Math.max(-100, Math.min(100, (affinity.get(key) || 0) + delta));
    affinity.set(key, aff);
    const last = (id) => conv.lines.filter((l) => l.speaker === id).at(-1)?.text;
    remember(a.id, `Talked with ${body.b.name} about ${conv.topic}${last(b.id) ? `; ${body.b.name} said "${last(b.id)}"` : ''}`);
    remember(b.id, `Talked with ${body.a.name} about ${conv.topic}${last(a.id) ? `; ${body.a.name} said "${last(a.id)}"` : ''}`);
    for (const [id, t] of Object.entries(conv.thoughts || {})) thoughts.set(id, t);
    recent.push(`${body.a.name} and ${body.b.name} talked about ${conv.topic}`);
    while (recent.length > 10) recent.shift();

    return result(aff);
  }

  /**
   * Someone talks to a resident, who answers in character. Never rejects: falls back to a
   * scripted answer when no LLM is free.
   *
   * @param {object} who  the sim agent, or a plain {id, name, role, needs?, act?, balance?}
   * @param {string} said  what they say (trimmed to 200 characters)
   * @param {object} [ctx]
   * @param {number} [ctx.hour]  sim hour, for the time of night
   * @param {string} [ctx.place]
   * @param {string[]} [ctx.stalls]
   * @param {string} [ctx.from]  how the resident sees the speaker, e.g. "a visitor called Sam"
   * @param {*} [ctx.token]  identity of whoever holds the id now (a visitor slot's info object); a new token starts a new chat
   * @returns {Promise<{text: string, emote: string, thought: string, delta: number, affinity: number, source: string, filtered?: boolean}>}
   */
  async function reply(who, said, ctx = {}) {
    const id = who?.id;
    const text = String(said ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!id || !text) return { text: '…', emote: 'shrug', thought: '', delta: 0, affinity: affinity.get(pairKey(id || '', YOU)) || 0, source: 'scripted' };
    // A sim agent (with gen) is tracked like in converse(); a plain object defers to what we already know.
    const seen = people.get(id);
    if (seen) current(id);
    else if (who.gen != null || who.def) track(who);
    const agent = people.get(id)?.ref || who;
    const gen = genOf(agent);
    let chat = chats.get(id);
    if (!chat || (ctx.token !== undefined && chat.token !== ctx.token)) {
      chat = { token: ctx.token, turns: [] };
      chats.set(id, chat);
    }
    const key = pairKey(id, YOU);
    const body = {
      to: person(agent),
      said: text,
      from: ctx.from || 'someone new on the square',
      history: chat.turns.slice(-6),
      time: hourText(ctx.hour),
      place: ctx.place || 'the square',
      stalls: ctx.stalls || [],
      affinity: affinity.get(key) || 0,
    };
    lastReplyAt = Date.now();
    let out = await ask(body, 'reply');
    if (!out) out = smallreply(body, rand);
    if (out.source === 'scripted') stats.scripted++;
    else stats.llm++;

    // They left while the resident was answering: nobody remembers this chat.
    if (genOf(agent) !== gen || chats.get(id) !== chat) {
      return { text: out.text, emote: out.emote || 'talk', thought: out.thought || '', delta: 0, affinity: affinity.get(key) || 0, source: out.source || 'llm', ...(out.filtered ? { filtered: true } : {}) };
    }
    // A filtered message is not repeated back, even into the chat log or the next prompt.
    chat.turns.push({ who: YOU, text: out.filtered ? '(something rude)' : text }, { who: 'them', text: out.text });
    while (chat.turns.length > CHAT) chat.turns.shift();
    const delta = Math.max(-5, Math.min(5, Math.round(Number(out.affinity) || 0)));
    const aff = Math.max(-100, Math.min(100, (affinity.get(key) || 0) + delta));
    affinity.set(key, aff);
    if (out.thought) thoughts.set(id, out.thought);
    // Only the resident's own words go into memory, so what a visitor types never reaches other prompts.
    if (chat.turns.length <= 2) remember(id, `A visitor came up to chat; I told them "${out.text}"`);
    return { text: out.text, emote: out.emote || 'talk', thought: out.thought || '', delta, affinity: aff, source: out.source || 'llm', ...(out.filtered ? { filtered: true } : {}) };
  }

  return {
    converse,
    reply,
    /** What someone and this resident have said to each other: [{who: 'you' | 'them', text}]. */
    chatOf: (id) => [...(chats.get(current(id))?.turns || [])],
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
