/**
 * The life simulation. Plain JS with no rendering or chain dependencies, so the
 * same code runs on the server (authoritative, real payments) and in the
 * browser (offline fallback, simulated payments).
 *
 * Each resident has needs that decay over time. When idle they score the
 * things they could do (buy a service from another resident, sit on a bench,
 * talk at the fire pit, watch the DJ, wander) and pick the best. Buying means
 * walking to the stall, waiting for its owner, and paying through the `pay`
 * hook the host supplies; the service only happens once payment settles.
 *
 * Each stall keeps a line. Optionally, visitors walk in from the streets,
 * join those lines, pay through their own rail (the host's `visitors.pay`),
 * and walk off again. Without a `visitors` option there are none.
 */
import { Life, paceOf } from './life.js';
import {
  AGENTS, BENCHES, FIRE_PIT, GATES, NEEDS, NEED_DECAY, SIM_SECONDS_PER_HOUR, STALLS, WALK_RADIUS, WANDER,
  agentById, servicePoint, stallById, visitorLook, workPoint,
} from './world.js';

const WALK_SPEED = 1.25;
const ARRIVE = 0.12;
const QUEUE_PATIENCE = 170;
const VISITOR_PATIENCE = 75;
/** People a stall's line holds, not counting whoever is being served. */
const MAX_LINE = 3;
const COUNTER = 1.45;
const LINE_GAP = 0.8;
/** Added to anything that fixes a need that has run out: more than any line of customers is worth. */
const BREAKING_PULL = 60;
/** Emotes a conversation may carry, as animation names the client knows. */
const EMOTE_ANIM = { talk: 'chat', laugh: 'laugh', nod: 'nod', shrug: 'shrug', wave: 'wave', point: 'point', think: 'think', cheer: 'cheer', facepalm: 'facepalm', dance: 'dance', phone: 'phone', sigh: 'sigh' };
/** How an owner holds themselves at their stall, where it isn't simply standing there. */
const WORKING = { dj: 'dj', busker: 'play', chess: 'sit' };
const SERVING = { barber: 'cut', chess: 'sit', dj: 'dj', busker: 'play' };
/** How much visitors favour each stall when they write their shopping list. */
const VISITOR_TASTE = { coffee: 3, bakery: 3, fruit: 2, florist: 2, busker: 1.5, dj: 1.5, barber: 1, chess: 1 };

/** Small seeded RNG so a world can be replayed from its seed. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const yawTo = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);

const OBSTACLES = [
  ...STALLS.map((s) => ({ x: s.x, z: s.z, r: 1.05 })),
  ...BENCHES.map((b) => ({ x: b.x, z: b.z, r: 0.75 })),
  { x: FIRE_PIT.x, z: FIRE_PIT.z, r: FIRE_PIT.r + 0.35 },
];

export class CitySim {
  /**
   * @param {object} opts
   * @param {(buyer, seller, service) => Promise<{tx: string, amount: string}>} opts.pay
   * @param {(buyer, price: number, phase: 'plan' | 'counter') => {ok: boolean, reason?: string}} opts.canPay
   *   'plan' checks balance and caps; 'counter' also checks the payment-rate governor.
   * @param {number} [opts.seed]
   * @param {number} [opts.startHour]
   * @param {object} [opts.visitors] passers-by with their own payment rail; omitted means none.
   * @param {number} opts.visitors.count how many can be in the square at once
   * @param {(visitor, price: number, phase) => {ok: boolean, reason?: string}} opts.visitors.canPay
   * @param {(visitor, seller, service) => Promise<{tx: string}>} opts.visitors.pay
   * @param {() => number} [opts.visitors.budget] USDs a new visitor arrives with
   * @param {(a, b, ctx) => Promise<{lines: {speaker: string, text: string, emote?: string}[], intents?: object[]}>} [opts.converse]
   *   Optional: what two residents say when they stop to talk. The lines come back as a 'talk' event;
   *   a failure or no hook leaves the chat silent. Intents are not acted on: money only moves through pay().
   */
  constructor({ pay, canPay, seed = 402, startHour = 17.5, visitors = null, converse = null, tips = false }) {
    this.pay = pay;
    this.converse = converse;
    this.tips = tips;
    this.player = null;
    this.recent = [];
    this.canPay = canPay;
    this.rand = mulberry32(seed);
    this.simSeconds = startHour * SIM_SECONDS_PER_HOUR;
    this.events = [];
    this.agents = AGENTS.map((def, i) => {
      const stall = stallById[def.stall];
      const start = workPoint(stall);
      return {
        id: def.id,
        def,
        x: start.x + (this.rand() - 0.5),
        z: start.z + (this.rand() - 0.5),
        ry: stall.face + Math.PI,
        anim: 'idle',
        act: 'Arriving',
        state: 'decide',
        timer: 0,
        target: null,
        plan: null,
        partner: null,
        customer: null,
        needs: Object.fromEntries(NEEDS.map((n) => [n, 55 + this.rand() * 40])),
        balance: 0,
        busyUntil: 0,
        phase: i * 0.37,
      };
    });
    this.byId = Object.fromEntries(this.agents.map((a) => [a.id, a]));
    this.life = new Life({
      agents: this.agents,
      rand: mulberry32(seed ^ 0x11fe),
      now: () => this.simSeconds,
      emit: (type, data) => this.emit(type, data),
      note: (text) => this.note(text),
    });
    this.owners = Object.fromEntries(this.agents.map((a) => [a.def.stall, a]));
    this.lines = Object.fromEntries(STALLS.map((s) => [s.id, []]));
    this.visitorRail = visitors;
    this.visitors = [];
    this.people = this.agents;
    if (visitors?.count > 0) {
      for (let slot = 0; slot < visitors.count; slot++) {
        const v = { slot, id: `v${slot}`, visitor: true, active: false, gen: 0, respawn: 2 + this.rand() * 40, needs: {}, balance: 0 };
        this.visitors.push(v);
        // Half the crowd is already about when the square opens.
        if (slot % 2 === 0) this.spawnVisitor(v, true);
      }
      this.refreshPeople();
    }
  }

  refreshPeople() {
    const extra = [...this.visitors.filter((v) => v.active), ...(this.player ? [this.player] : [])];
    this.people = extra.length ? [...this.agents, ...extra] : this.agents;
  }

  person(id) {
    if (id === 'you') return this.player;
    return this.byId[id] || this.visitors.find((v) => v.id === id && v.active) || null;
  }

  /** Remember a few square-wide happenings, for conversations. */
  note(text) {
    this.recent.push(text);
    if (this.recent.length > 6) this.recent.shift();
  }

  get hour() {
    return (this.simSeconds / SIM_SECONDS_PER_HOUR) % 24;
  }

  setBalance(id, usds) {
    const a = this.byId[id];
    if (a) a.balance = usds;
  }

  emit(type, data) {
    this.events.push({ type, t: Date.now(), ...data });
  }

  drainEvents() {
    const out = this.events;
    this.events = [];
    return out;
  }

  tick(dt) {
    this.simSeconds += dt;
    const hourDt = dt / SIM_SECONDS_PER_HOUR;
    for (const a of this.agents) {
      for (const n of NEEDS) a.needs[n] = clamp(a.needs[n] - NEED_DECAY[n] * this.life.decay(a, n) * hourDt, 0, 100);
      this.step(a, dt);
    }
    this.life.tick(dt);
    if (!this.visitors.length) return;
    for (const v of this.visitors) {
      if (v.active) this.step(v, dt);
      else if ((v.respawn -= dt) <= 0) {
        this.spawnVisitor(v, false);
        this.refreshPeople();
      }
    }
  }

  // ── State machine ─────────────────────────────────────────────

  step(a, dt) {
    switch (a.state) {
      case 'decide':
        return a.visitor ? this.visitorNext(a) : this.decide(a);
      case 'walk':
        return this.walk(a, dt);
      case 'work':
        return this.work(a, dt);
      case 'queue':
        return this.queue(a, dt);
      case 'pay':
        return; // waiting on the payment promise
      case 'follow':
        return this.follow(a, dt);
      case 'use':
      case 'sit':
      case 'chat':
      case 'watch':
      case 'pause':
        return this.timed(a, dt);
      default:
        a.state = 'decide';
    }
  }

  goTo(a, point, plan, act, offstage = false) {
    const r = Math.hypot(point.x, point.z);
    const k = !offstage && r > WALK_RADIUS - 0.5 ? (WALK_RADIUS - 0.5) / r : 1;
    a.target = { x: point.x * k, z: point.z * k };
    a.walkTime = 0;
    a.plan = plan;
    a.state = 'walk';
    a.anim = 'walk';
    a.act = act;
  }

  walk(a, dt) {
    const t = a.target;
    const d = dist(a, t);
    a.walkTime += dt;
    if (a.walkTime > 45) {
      // Wedged against something: give up on this errand.
      a.plan = null;
      a.target = null;
      if (a.stall) this.release(a);
      a.seat = null;
      a.state = 'decide';
      return;
    }
    if (d < ARRIVE) {
      a.x = t.x;
      a.z = t.z;
      const plan = a.plan;
      a.plan = null;
      a.target = null;
      return plan ? plan() : (a.state = 'decide');
    }
    this.move(a, t, d, dt, WALK_SPEED * (a.life ? paceOf(a.life.mood) : 1));
  }

  /** One step toward t (d away): straight at it, pushed sideways around obstacles and away from people. */
  move(a, t, d, dt, speed) {
    let vx = (t.x - a.x) / d;
    let vz = (t.z - a.z) / d;
    for (const o of OBSTACLES) {
      const ox = a.x - o.x;
      const oz = a.z - o.z;
      const od = Math.hypot(ox, oz);
      const reach = o.r + 0.55;
      if (od < reach && od > 1e-3 && d > 0.8 && dist(o, t) > reach + 0.1) {
        const w = (reach - od) / reach;
        vx += (ox / od) * w * 2.2 + (-oz / od) * w * 1.2;
        vz += (oz / od) * w * 2.2 + (ox / od) * w * 1.2;
      }
    }
    for (const b of this.people) {
      if (b === a) continue;
      const bx = a.x - b.x;
      const bz = a.z - b.z;
      const bd = Math.hypot(bx, bz);
      if (bd < 0.7 && bd > 1e-3 && d > 0.9) {
        vx += (bx / bd) * (0.7 - bd) * 1.6;
        vz += (bz / bd) * (0.7 - bd) * 1.6;
      }
    }
    const vl = Math.hypot(vx, vz) || 1;
    const step = Math.min(speed * dt, d);
    a.x += (vx / vl) * step;
    a.z += (vz / vl) * step;
    const r = Math.hypot(a.x, a.z);
    if (a.offstage) {
      // Visitors walk in from (and out to) the streets beyond the square.
      if (r < WALK_RADIUS - 0.6 && !a.leaving) a.offstage = false;
    } else if (r > WALK_RADIUS) {
      a.x *= WALK_RADIUS / r;
      a.z *= WALK_RADIUS / r;
    }
    a.ry = turn(a.ry, Math.atan2(vx, vz), dt * 6);
  }

  timed(a, dt) {
    a.timer -= dt;
    if (a.script && a.state === 'chat') {
      // Whoever is speaking plays their line's emote; the listener listens.
      const s = a.script;
      s.t += dt;
      const line = s.steps.find((x) => s.t >= x.at && s.t < x.until);
      a.anim = line ? (line.speaker === a.id ? line.anim : 'idle') : 'chat';
    }
    if (a.onTick) a.onTick(dt);
    if (a.timer <= 0) {
      const done = a.onDone;
      a.onTick = null;
      a.onDone = null;
      a.script = null;
      a.state = 'decide';
      if (done) done();
    }
  }

  wait(a, state, seconds, anim, act, onTick, onDone) {
    a.state = state;
    a.timer = seconds;
    a.anim = anim;
    a.act = act;
    a.onTick = onTick || null;
    a.onDone = onDone || null;
  }

  // ── Work ──────────────────────────────────────────────────────

  /** The stall's owner if they are at it and its line has room. */
  isOpen(stall) {
    const owner = this.owners[stall.id];
    return owner && owner.state === 'work' && this.lines[stall.id].length < MAX_LINE ? owner : null;
  }

  work(a, dt) {
    const stall = stallById[a.def.stall];
    a.ry = turn(a.ry, stall.face, dt * 4);
    if (a.customer === 'you' && a.serveUntil && this.simSeconds >= a.serveUntil) {
      a.customer = null;
      a.serveUntil = 0;
    }
    if (a.customer) return; // serving: the customer's flow drives the animations
    const waiting = this.lines[stall.id].length;
    a.anim = WORKING[stall.id] || 'work';
    a.act = waiting ? `Running the ${stall.name} (${waiting} in line)` : `Running the ${stall.name}`;
    a.workTime = (a.workTime || 0) + dt;
    // Every few seconds, ask whether something is worth more than staying open.
    // Nobody walks away from a line, unless they are asleep on their feet or starving.
    if ((!waiting || this.life.breaking(a)) && a.workTime > 20 && Math.floor(a.workTime / 6) !== Math.floor((a.workTime - dt) / 6)) {
      if (this.bestOption(a).score > this.workValue(a) + 3) {
        a.workTime = 0;
        a.state = 'decide';
        a.act = 'Closing up for a moment';
      }
    }
  }

  /** How much a resident wants to be at their stall: more when money is short, less when they are down or have been at it for hours. */
  workValue(a) {
    return 22 + (a.balance < 2 ? 18 : a.balance < 4 ? 8 : 0) + this.lines[a.def.stall].length * 14 + this.life.pull(a, 'work')
      - Math.min(12, ((a.workTime || 0) / SIM_SECONDS_PER_HOUR) * 5);
  }

  // ── Decisions ─────────────────────────────────────────────────

  decide(a) {
    if (a.intent && this.takeIntent(a)) return;
    const best = this.bestOption(a);
    const stall = stallById[a.def.stall];
    if (best.score <= this.workValue(a)) {
      const wp = workPoint(stall);
      if (dist(a, wp) < 0.3) {
        a.state = 'work';
        a.workTime = 0;
        return;
      }
      return this.goTo(a, wp, () => {
        a.state = 'work';
        a.workTime = 0;
      }, `Heading to work at the ${stall.name}`);
    }
    best.run();
  }

  /** Score everything a resident could do right now and return the best. */
  bestOption(a) {
    const options = [];
    const breaking = this.life.breaking(a);
    const deficit = (gains) => {
      let sum = 0;
      for (const n in gains) {
        const g = gains[n];
        const short = 100 - a.needs[n];
        sum += g > 0 ? (short / 100) ** 2 * Math.min(g, short) : g * 0.2;
      }
      return sum;
    };

    for (const s of STALLS) {
      if (s.id === a.def.stall) continue;
      const owner = this.isOpen(s);
      if (!owner) continue;
      const price = Number(s.service.price);
      const gate = this.canPay(a, price, 'plan');
      if (!gate.ok) continue;
      const value = deficit(s.service.gains);
      const score = value * 1.15 - price * 40 - dist(a, s) * 0.35 + this.life.pull(a, 'buy', { stall: s.id }) + (s.service.gains[breaking] > 0 ? BREAKING_PULL : 0);
      options.push({ score, run: () => this.buy(a, s) });
    }

    const bench = BENCHES.filter((b) => !this.agents.some((x) => x !== a && x.seat === b.id))
      .sort((p, q) => dist(a, p) - dist(a, q))[0];
    if (bench) options.push({ score: deficit({ energy: 30 }) * 0.9 - dist(a, bench) * 0.3 + this.life.pull(a, 'sit') + (breaking === 'energy' ? BREAKING_PULL * 1.5 : 0), run: () => (breaking === 'energy' ? this.nap(a, bench) : this.sit(a, bench)) });

    const free = (x) => x && x !== a && !x.player && (x.state === 'watch' || x.state === 'pause') && !x.partner && !x.stall && !x.leaving;
    // Someone they have been meaning to talk to is worth crossing the square for, even to their (quiet) stall.
    const wanted = this.byId[this.life.wantsPerson(a, 'talk') || this.life.wantsPerson(a, 'befriend')];
    const quiet = (x) => x?.state === 'work' && !x.customer && !this.lines[x.def.stall].length;
    const friend = free(wanted) || quiet(wanted) ? wanted : this.people.find((x) => free(x) && dist(a, x) < 9);
    if (friend) options.push({ score: deficit({ social: 26, fun: 6 }) * (this.converse ? 1.8 : 0.95) + (this.converse ? 5 : 0) - dist(a, friend) * 0.25 + this.life.pull(a, 'chat', { person: friend.id }), run: () => this.chat(a, friend) });

    options.push({ score: deficit({ social: 12, fun: 6 }) * 0.7 - dist(a, FIRE_PIT) * 0.2 + this.life.pull(a, 'fire'), run: () => this.firePit(a) });

    const show = ['dj', 'busker'].map((id) => stallById[id]).find((s) => this.agents.some((x) => x.def.stall === s.id && x.state === 'work'));
    if (show) options.push({ score: deficit({ fun: 14 }) * 0.8 - dist(a, show) * 0.25 + this.life.pull(a, 'watch', { stall: show.id }), run: () => this.watch(a, show) });

    options.push({ score: 2 + this.rand() * 4 + this.life.pull(a, 'wander'), run: () => this.wander(a) });

    for (const o of options) o.score += this.rand() * 3;
    options.sort((p, q) => q.score - p.score);
    return options[0];
  }

  // ── Free activities ───────────────────────────────────────────

  sit(a, bench) {
    a.seat = bench.id;
    this.goTo(a, bench, () => {
      a.ry = bench.face;
      this.wait(a, 'sit', 25 + this.rand() * 25, 'sit', 'Resting on a bench',
        (dt) => (a.needs.energy = clamp(a.needs.energy + dt * 1.1, 0, 100)),
        () => {
          a.seat = null;
          this.life.did(a, 'rest');
        });
    }, 'Looking for a seat');
  }

  /** Too tired to stand: sleep it off on a bench. */
  nap(a, bench) {
    a.seat = bench.id;
    this.goTo(a, bench, () => {
      a.ry = bench.face;
      this.emit('life', { who: a.id, kind: 'nap', text: `${a.def.name} fell asleep on a bench` });
      this.note(`${a.def.name} fell asleep on a bench`);
      this.wait(a, 'sit', 70, 'sleep', 'Fast asleep on a bench',
        (dt) => (a.needs.energy = clamp(a.needs.energy + dt, 0, 100)),
        () => {
          a.seat = null;
          this.life.did(a, 'nap');
        });
    }, 'Barely awake, looking for a bench');
  }

  chat(a, b) {
    a.partner = b.id;
    b.partner = a.id;
    const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    const ang = yawTo(a, b);
    const pa = { x: mid.x - Math.sin(ang) * 0.55, z: mid.z - Math.cos(ang) * 0.55 };
    const pb = { x: mid.x + Math.sin(ang) * 0.55, z: mid.z + Math.cos(ang) * 0.55 };
    const secs = 16 + this.rand() * 14;
    const talk = (x, y) => {
      x.ry = yawTo(x, y);
      this.wait(x, 'chat', secs, 'chat', `Talking with ${y.def.name}`,
        (dt) => (x.needs.social = clamp(x.needs.social + dt * 1.4, 0, 100)),
        () => {
          x.partner = null;
          // With a conversation writer, what was said decides how it went (see talk()).
          if (x === a && !this.converse) this.life.talked(a, b, 3);
        });
    };
    this.goTo(a, pa, () => talk(a, b), `Going over to ${b.def.name}`);
    b.state = 'pause';
    b.timer = 30;
    b.anim = 'idle';
    b.act = `Waiting for ${a.def.name}`;
    b.onDone = () => (b.partner = null);
    b.onTick = () => {
      if (a.state === 'chat' && b.state === 'pause') {
        b.x = pb.x;
        b.z = pb.z;
        talk(b, a);
      }
    };
    this.emit('chat', { a: a.id, b: b.id });
    if (this.converse) this.talk(a, b);
  }

  /** Ask the host what the pair says, and keep them talking long enough to say it. */
  talk(a, b, { counter = false } = {}) {
    const place = a.stall ? stallById[a.stall]?.name : dist(a, FIRE_PIT) < 3 ? 'the fire pit' : 'the square';
    const ctx = {
      place,
      hour: Math.round(this.hour * 100) / 100,
      needs: { [a.id]: { ...a.needs }, [b.id]: { ...b.needs } },
      nearby: this.people.filter((x) => x !== a && x !== b && dist(a, x) < 6).slice(0, 5).map((x) => x.def.name),
      recent: this.recent.slice(-3),
      stalls: STALLS.filter((st) => this.owners[st.id]?.state === 'work').map((st) => `${st.service.label} ${st.service.price} USDs at ${this.owners[st.id].def.name}'s ${st.name}`),
    };
    // Between residents the simulation keeps the score, and the writer is told where it stands.
    if (a.life && b.life) ctx.affinity = Math.round(this.life.between(a.id, b.id));
    // A visitor's slot may go to someone new before the reply lands: then it is not theirs to say.
    const gens = [a.gen, b.gen];
    const same = () => a.gen === gens[0] && b.gen === gens[1] && (!a.visitor || a.active) && (!b.visitor || b.active);
    Promise.resolve()
      .then(() => this.converse(a, b, ctx))
      .then((res) => {
        const lines = Array.isArray(res?.lines) ? res.lines.slice(0, 8).filter((l) => l && typeof l.text === 'string') : [];
        if (!lines.length || !same()) return;
        if (!counter && (a.partner !== b.id || b.partner !== a.id)) return;
        const clean = lines.map((l) => ({ speaker: String(l.speaker), text: l.text.slice(0, 240), emote: l.emote ? String(l.emote) : undefined }));
        const { lines: _l, ...extra } = res;
        this.emit('talk', { ...extra, a: a.id, b: b.id, lines: clean });
        this.life.talked(a, b, Number.isFinite(res.delta) ? clamp(res.delta, -10, 10) : 3);
        // Pace: about 1.2 s + 0.06 s a character per line, as the speech bubbles show them.
        let at = 0;
        const script = clean.map((l) => {
          const len = 1.2 + 0.06 * l.text.length;
          const step = { at, until: at + len, speaker: l.speaker, anim: EMOTE_ANIM[l.emote] || 'chat' };
          at += len;
          return step;
        });
        if (counter) {
          this.emit('talk:counter', { a: a.id, b: b.id });
        } else {
          for (const x of [a, b]) {
            if (x.state !== 'chat' && x.state !== 'pause') continue;
            x.script = { t: 0, steps: script };
            if (x.timer < at + 1) x.timer = at + 1;
          }
        }
        if (Array.isArray(res.intents)) for (const it of res.intents.slice(0, 2)) this.intend(it, a, b);
      })
      .catch(() => {});
  }

  // ── Intents (suggestions from conversations) ──────────────────

  /** Queue an intent for the person's next decision. Anything that would pay is checked then. */
  intend(it, a, b) {
    if (!it || typeof it.do !== 'string') return;
    const who = it.who === a.id ? a : it.who === b.id ? b : null;
    if (!who || who.player) return;
    const target = it.target ? this.person(String(it.target)) : who === a ? b : a;
    who.intent = { do: it.do, target: target?.id || null, item: it.item ? String(it.item) : null, stall: it.stall ? String(it.stall) : null, amount: it.amount };
  }

  /** Act on a pending intent, if it still makes sense. Returns true when it started something. */
  takeIntent(a) {
    const it = a.intent;
    a.intent = null;
    if (!it) return false;
    const target = it.target ? this.person(it.target) : null;
    switch (it.do) {
      case 'dance': {
        const dj = stallById.dj;
        if (this.owners.dj.state !== 'work') return false;
        this.watch(a, dj);
        return true;
      }
      case 'sit': {
        const bench = BENCHES.find((bb) => !this.people.some((x) => x !== a && x.seat === bb.id));
        if (!bench) return false;
        this.sit(a, bench);
        return true;
      }
      case 'fire-pit':
        this.firePit(a);
        return true;
      case 'leave':
        if (a.visitor) a.todo = [];
        return false;
      case 'walk-together': {
        if (!target || target.player || target.state === 'pay' || target.state === 'use' || target.customer) return false;
        const [x, z] = WANDER[Math.floor(this.rand() * WANDER.length)];
        this.goTo(a, { x, z }, () => this.wait(a, 'pause', 6, 'chat', `Walking with ${target.def.name}`), `Walking with ${target.def.name}`);
        if (target.state === 'watch' || target.state === 'pause' || target.state === 'decide') {
          this.interrupt(target);
          this.goTo(target, { x: x + 0.7, z: z + 0.4 }, () => this.wait(target, 'pause', 6, 'chat', `Walking with ${a.def.name}`), `Walking with ${a.def.name}`);
        }
        return true;
      }
      case 'treat': {
        if (!target) return false;
        const stall = this.stallFor(it, target, a);
        if (!stall) return false;
        return this.treat(a, target, stall);
      }
      case 'tip':
        return this.tip(a, target, it.amount);
      default:
        return false;
    }
  }

  /** Which stall a treat means: the one named, or whose label matches the item, or what the target needs most. */
  stallFor(it, target, buyer) {
    if (it.stall && stallById[it.stall]) return stallById[it.stall];
    const item = (it.item || '').toLowerCase();
    const named = item && STALLS.find((st) => item.includes(st.service.label.toLowerCase()) || st.service.label.toLowerCase().includes(item) || item.includes(st.id));
    if (named) return named;
    const low = NEEDS.reduce((m, n) => ((target.needs?.[n] ?? 100) < (target.needs?.[m] ?? 100) ? n : m), NEEDS[0]);
    return STALLS.filter((st) => st.id !== buyer.def.stall && (st.service.gains[low] || 0) > 0 && this.owners[st.id].state === 'work')
      .sort((p, q) => q.service.gains[low] - p.service.gains[low])[0] || null;
  }

  /** a buys at the stall for target; the target gets what it does for them. */
  treat(a, target, stall) {
    if (stall.id === a.def.stall || this.lines[stall.id].length >= MAX_LINE) return false;
    if (!this.gate(a, Number(stall.service.price), 'plan').ok) return false;
    a.treatFor = target.id;
    this.joinLine(a, stall, `Getting ${target.def.name} a ${stall.service.label.toLowerCase()}`);
    return true;
  }

  /** A small tip to a performer or vendor, paid on the tipper's own rail. Only when the host allows tips. */
  tip(a, target, amount) {
    if (!this.tips) return false;
    if (!target || target.visitor || target.player) {
      target = ['dj', 'busker'].map((id) => this.owners[id]).filter((o) => o.state === 'work').sort((p, q) => dist(a, p) - dist(a, q))[0];
    }
    if (!target || target === a) return false;
    const price = ['0.01', '0.02', '0.05'].includes(String(amount)) ? String(amount) : '0.01';
    if (!this.gate(a, Number(price), 'plan').ok) return false;
    const stall = stallById[target.def.stall];
    const spot = servicePoint(stall, 2.4);
    this.goTo(a, spot, () => {
      a.ry = yawTo(a, target);
      if (!this.gate(a, Number(price), 'counter').ok) return this.wait(a, 'pause', 2, 'shrug', 'Could not tip right now');
      this.payTip(a, target, price);
    }, `Going to tip ${target.def.name}`);
    return true;
  }

  payTip(a, target, price) {
    const service = { id: 'tip', label: 'Tip', price };
    const who = a.visitor || a.player ? { visitor: !a.player, player: !!a.player, buyerName: a.def.name } : {};
    const base = { buyer: a.id, seller: target.id, stall: target.def.stall, service: 'tip', label: 'Tip', price, ...who };
    a.state = 'pay';
    a.anim = 'pay';
    a.act = `Tipping ${target.def.name} ${price} USDs`;
    this.emit('pay:start', base);
    const pay = a.player ? this.playerRail.pay : a.visitor ? this.visitorRail.pay : this.pay;
    return pay(a, target, service).then(
      (r) => {
        this.emit('pay:ok', { ...base, ...r });
        this.note(`${a.def.name} tipped ${target.def.name}`);
        this.life.tipped(a, target);
        if (!a.player) this.wait(a, 'pause', 3, 'cheer', `Tipped ${target.def.name}`);
      },
      (err) => {
        this.emit('pay:fail', { ...base, error: String(err?.message || err).slice(0, 200) });
        if (!a.player) this.wait(a, 'pause', 3, 'shrug', 'The tip did not go through');
      },
    );
  }

  firePit(a) {
    const ang = this.rand() * Math.PI * 2;
    const p = { x: FIRE_PIT.x + Math.sin(ang) * 1.7, z: FIRE_PIT.z + Math.cos(ang) * 1.7 };
    this.goTo(a, p, () => {
      a.ry = yawTo(a, FIRE_PIT);
      this.wait(a, 'watch', 18 + this.rand() * 16, 'idle', 'Warming up by the fire',
        (dt) => {
          a.needs.social = clamp(a.needs.social + dt * 0.5, 0, 100);
          a.needs.fun = clamp(a.needs.fun + dt * 0.2, 0, 100);
        },
        () => this.life.did(a, 'fire'));
    }, 'Walking to the fire pit');
  }

  watch(a, stall) {
    const ang = stall.face + (this.rand() - 0.5) * 1.6;
    const p = { x: stall.x + Math.sin(ang) * 3.2, z: stall.z + Math.cos(ang) * 3.2 };
    this.goTo(a, p, () => {
      a.ry = yawTo(a, stall);
      this.wait(a, 'watch', 16 + this.rand() * 12, stall.id === 'dj' ? 'groove' : 'idle', `Watching the ${stall.name}`,
        (dt) => (a.needs.fun = clamp(a.needs.fun + dt * 0.45, 0, 100)),
        () => this.life.did(a, 'watch', stall.id));
    }, `Drifting toward the ${stall.name}`);
  }

  wander(a) {
    const [x, z] = WANDER[Math.floor(this.rand() * WANDER.length)];
    this.goTo(a, { x: x + this.rand() - 0.5, z: z + this.rand() - 0.5 }, () => {
      this.wait(a, 'pause', 4 + this.rand() * 6, 'idle', 'Looking around', null, () => this.life.did(a, 'walk'));
    }, 'Taking a walk');
  }

  // ── Buying ────────────────────────────────────────────────────

  buy(a, stall) {
    const owner = this.isOpen(stall);
    if (!owner) return this.wander(a);
    this.joinLine(a, stall, `Going to ${owner.def.name}'s ${stall.name} for a ${stall.service.label.toLowerCase()}`);
  }

  /** Take a place in a stall's line now, and walk to it. */
  joinLine(a, stall, act) {
    const line = this.lines[stall.id];
    line.push(a);
    a.queueTime = 0;
    a.stall = stall.id;
    this.goTo(a, this.linePoint(stall, line.length - 1), () => {
      a.ry = stall.face + Math.PI;
      a.state = 'queue';
      a.anim = 'idle';
    }, act);
  }

  /** Where the i-th person waiting stands: behind the counter spot, out from the stall. */
  linePoint(stall, i) {
    return servicePoint(stall, COUNTER + (i + (this.owners[stall.id]?.customer ? 1 : 0)) * LINE_GAP);
  }

  /** Leave whatever line or counter this person is at. */
  release(a) {
    a.readyToPay = false;
    const stall = stallById[a.stall];
    if (stall) {
      const line = this.lines[stall.id];
      const i = line.indexOf(a);
      if (i >= 0) line.splice(i, 1);
      const owner = this.owners[stall.id];
      if (owner && owner.customer === a.id) {
        owner.customer = null;
        if (owner.state === 'work') owner.anim = WORKING[stall.id] || 'work';
      }
    }
    a.stall = null;
  }

  gate(a, price, phase) {
    return a.visitor ? this.visitorRail.canPay(a, price, phase) : this.canPay(a, price, phase);
  }

  queue(a, dt) {
    const stall = stallById[a.stall];
    const line = stall && this.lines[stall.id];
    const idx = line ? line.indexOf(a) : -1;
    if (idx < 0) {
      this.release(a);
      a.state = 'decide';
      return;
    }
    const owner = this.owners[stall.id];
    // A resident with customers at their own stall goes back to serve them,
    // unless they are about to be served here. (Two owners each waiting in the
    // other's line would otherwise wait for each other.)
    if (!a.visitor && this.lines[a.def.stall].length && (owner.state !== 'work' || idx > 0)) {
      this.release(a);
      a.treatFor = null;
      a.state = 'decide';
      a.act = 'Customers waiting at my stall';
      return;
    }
    a.queueTime += dt;
    const patience = a.visitor ? VISITOR_PATIENCE : QUEUE_PATIENCE;
    const giveUp = () => {
      this.release(a);
      this.life.gaveUp(a, stall);
      this.wait(a, 'pause', 3, 'shrug', 'Gave up waiting');
    };

    // Shuffle up as the line moves.
    const spot = this.linePoint(stall, idx);
    const d = dist(a, spot);
    if (d > 0.06) {
      const step = Math.min(WALK_SPEED * 0.8 * dt, d);
      a.x += ((spot.x - a.x) / d) * step;
      a.z += ((spot.z - a.z) / d) * step;
      if (d > 0.3) {
        a.anim = 'walk';
        a.ry = turn(a.ry, yawTo(a, spot), dt * 6);
        return;
      }
    }
    a.anim = 'idle';
    a.ry = turn(a.ry, stall.face + Math.PI, dt * 5);

    const price = Number(stall.service.price);
    if (owner.state !== 'work' || owner.customer) {
      a.readyToPay = false;
      a.act = owner.state !== 'work' ? `Waiting for ${owner.def.name} to come back` : `In line at ${owner.def.name}'s ${stall.name}`;
      if (a.queueTime > patience) giveUp();
      return;
    }

    // Whoever is first in line and able to pay goes next.
    const before = line.slice(0, idx).find((x) => x.state === 'queue' && this.gate(x, Number(stall.service.price), 'counter').ok);
    if (before) {
      a.readyToPay = false;
      a.act = `In line behind ${before.def.name}`;
      if (a.queueTime > patience) giveUp();
      return;
    }

    const gate = this.gate(a, price, 'counter');
    if (!gate.ok) {
      a.readyToPay = !a.visitor;
      a.act = `Waiting to pay ${owner.def.name}: ${gate.reason}`;
      if (a.queueTime > patience) giveUp();
      return;
    }

    // One resident payment slot at a time goes to whoever has waited longest.
    if (!a.visitor) {
      const ahead = this.agents.find((x) => x !== a && x.state === 'queue' && x.queueTime > a.queueTime && x.readyToPay);
      a.readyToPay = true;
      if (ahead) {
        a.act = `Waiting to pay ${owner.def.name}: ${ahead.def.name} is paying first`;
        return;
      }
    }
    a.readyToPay = false;
    line.splice(idx, 1);
    owner.customer = a.id;
    const counter = servicePoint(stall);
    a.x = counter.x;
    a.z = counter.z;
    a.ry = stall.face + Math.PI;
    a.state = 'pay';
    a.anim = 'pay';
    a.act = `Paying ${owner.def.name} ${stall.service.price} USDs over x402`;
    owner.anim = SERVING[stall.id] || 'serve';
    owner.act = `Waiting to be paid ${stall.service.price} USDs by ${a.def.name}`;
    const who = a.visitor ? { visitor: true, buyerName: a.def.name } : {};
    this.emit('pay:start', { buyer: a.id, seller: owner.id, stall: stall.id, service: stall.service.id, price: stall.service.price, ...who });

    const pay = a.visitor ? this.visitorRail.pay : this.pay;
    pay(a, owner, stall.service).then(
      (receipt) => {
        this.emit('pay:ok', { buyer: a.id, seller: owner.id, stall: stall.id, service: stall.service.id, price: stall.service.price, ...who, ...receipt });
        this.serve(a, owner, stall);
      },
      (err) => {
        this.emit('pay:fail', { buyer: a.id, seller: owner.id, stall: stall.id, service: stall.service.id, price: stall.service.price, ...who, error: String(err?.message || err).slice(0, 200) });
        this.release(a);
        this.life.couldNotPay(a);
        this.wait(a, 'pause', 4, 'shrug', 'Payment did not go through');
      },
    );
  }

  // ── Visitors ──────────────────────────────────────────────────

  spawnVisitor(v, inSquare) {
    v.gen++;
    v.seed = Math.floor(this.rand() * 2 ** 31);
    const look = visitorLook(v.slot, v.seed);
    v.def = { id: v.id, name: look.name, role: 'Visitor', avatar: look.avatar, gait: look.gait, look: look.look };
    v.active = true;
    v.leaving = false;
    v.needs = Object.fromEntries(NEEDS.map((n) => [n, 40 + this.rand() * 40]));
    v.balance = this.visitorRail.budget ? this.visitorRail.budget() : 0.3 + this.rand() * 1.2;
    v.partner = null;
    v.stall = null;
    v.plan = null;
    v.onTick = null;
    v.onDone = null;
    if (inSquare) {
      const [x, z] = WANDER[Math.floor(this.rand() * WANDER.length)];
      v.x = x + this.rand() - 0.5;
      v.z = z + this.rand() - 0.5;
      v.offstage = false;
    } else {
      const [x, z] = GATES[Math.floor(this.rand() * GATES.length)];
      v.x = x;
      v.z = z;
      v.offstage = true;
    }
    v.ry = yawTo(v, { x: 0, z: 0 });

    // A short shopping list, weighted by taste, sometimes with a stop to watch a show or warm up.
    const pool = STALLS.map((s) => s.id);
    const todo = [];
    for (let n = 1 + Math.floor(this.rand() * 3); n > 0 && pool.length; n--) {
      const total = pool.reduce((t, id) => t + VISITOR_TASTE[id], 0);
      let r = this.rand() * total;
      const i = pool.findIndex((id) => (r -= VISITOR_TASTE[id]) <= 0);
      todo.push(pool.splice(i < 0 ? 0 : i, 1)[0]);
    }
    if (this.rand() < 0.35) todo.splice(Math.floor(this.rand() * (todo.length + 1)), 0, this.rand() < 0.5 ? 'fire' : 'show');
    v.todo = todo;
    v.anim = 'idle';
    v.act = 'Arriving';
    v.state = 'decide';
  }

  visitorNext(v) {
    if (v.intent && this.takeIntent(v)) return;
    while (v.todo.length) {
      const item = v.todo.shift();
      if (item === 'fire') return this.firePit(v);
      if (item === 'show') {
        const show = ['dj', 'busker'].map((id) => stallById[id]).find((s) => this.owners[s.id]?.state === 'work');
        if (show) return this.watch(v, show);
        continue;
      }
      const stall = stallById[item];
      if (!this.visitorRail.canPay(v, Number(stall.service.price), 'plan').ok) continue;
      if (this.lines[stall.id].length >= MAX_LINE) continue;
      return this.joinLine(v, stall, `Heading to ${this.owners[stall.id].def.name}'s ${stall.name} for a ${stall.service.label.toLowerCase()}`);
    }
    // Done shopping: out by the nearest street.
    const gate = GATES.map(([x, z]) => ({ x, z })).sort((p, q) => dist(v, p) - dist(v, q))[Math.floor(this.rand() * 2)];
    v.leaving = true;
    v.offstage = true;
    this.goTo(v, gate, () => this.despawn(v), 'Heading home', true);
  }

  despawn(v) {
    this.release(v);
    v.active = false;
    v.state = 'gone';
    v.respawn = 3 + this.rand() * 14;
    this.refreshPeople();
  }

  serve(a, owner, stall) {
    const svc = stall.service;
    this.note(`${a.def.name} bought a ${svc.label.toLowerCase()} from ${owner.def.name}`);
    // Better hands make a better coffee: the service does more for the buyer. The price never changes.
    const quality = this.life.quality(owner);
    this.life.bought(a, owner, stall);
    // Some purchases come with small talk at the counter.
    if (this.converse && this.rand() < 0.3) this.talk(a, owner, { counter: true });
    const treatFor = a.treatFor ? this.person(a.treatFor) : null;
    a.treatFor = null;
    if (treatFor) return this.deliver(a, owner, stall, treatFor);
    const apply = () => {
      for (const [n, g] of Object.entries(svc.gains)) a.needs[n] = clamp(a.needs[n] + (g > 0 ? g * quality : g), 0, 100);
    };
    owner.act = `Serving ${a.def.name}: ${svc.label} (paid)`;
    owner.anim = SERVING[stall.id] || 'serve';
    const finish = () => {
      this.release(a);
    };

    if (svc.use === 'sit') {
      const seat = stall.id === 'barber' ? { x: stall.x, z: stall.z } : servicePoint(stall, 1.0);
      a.x = seat.x;
      a.z = seat.z;
      a.ry = stall.id === 'barber' ? stall.face : stall.face + Math.PI;
      this.wait(a, 'use', svc.seconds, stall.id === 'chess' ? 'sit-think' : 'sit-high', `${svc.label} with ${owner.def.name}`, null, () => {
        apply();
        finish();
        this.wait(a, 'pause', 2.5, 'cheer', 'Happy with that');
      });
      return;
    }
    if (svc.use === 'dance') {
      const ang = stall.face + (this.rand() - 0.5) * 1.2;
      a.x = stall.x + Math.sin(ang) * 2.2;
      a.z = stall.z + Math.cos(ang) * 2.2;
      a.ry = yawTo(a, stall);
      this.wait(a, 'use', svc.seconds, 'dance', `Dancing to ${owner.def.name}'s set`, null, () => { apply(); finish(); });
      return;
    }
    if (svc.use === 'gift' && a.visitor) {
      finish();
      apply();
      return this.wait(a, 'pause', 3, 'cheer', 'Bought a bouquet');
    }
    if (svc.use === 'gift') {
      finish();
      const meant = this.byId[this.life.wantsPerson(a, 'give')];
      const friend = meant && !meant.partner ? meant : this.agents
        .filter((x) => x !== a && !x.partner)
        .sort((p, q) => p.needs.social - q.needs.social)[0];
      if (!friend) {
        apply();
        return this.wait(a, 'pause', 3, 'cheer', 'Bought flowers');
      }
      const p = { x: friend.x + 0.6, z: friend.z + 0.6 };
      return this.goTo(a, p, () => {
        a.ry = yawTo(a, friend);
        apply();
        friend.needs.social = clamp(friend.needs.social + 25, 0, 100);
        this.emit('gift', { from: a.id, to: friend.id });
        this.life.gave(a, friend, 'bouquet');
        this.wait(a, 'pause', 4, 'wave', `Gave ${friend.def.name} a bouquet`);
      }, `Taking flowers to ${friend.def.name}`);
    }
    // stand / watch
    this.wait(a, 'use', svc.seconds, svc.use === 'watch' ? 'groove' : 'idle', `${svc.label} from ${owner.def.name}`, null, () => {
      apply();
      finish();
    });
  }

  /** A treat: take what was bought over to the person it is for. */
  deliver(a, owner, stall, to) {
    const svc = stall.service;
    owner.anim = SERVING[stall.id] || 'serve';
    owner.act = `Serving ${a.def.name}: ${svc.label} for ${to.def.name} (paid)`;
    this.release(a);
    if (to.player) {
      // The player keeps moving: chase them down and hand it over.
      a.state = 'follow';
      a.followId = 'you';
      a.timer = 75;
      a.delivery = { service: svc.id, label: svc.label, price: svc.price };
      a.act = `Bringing ${to.def.name} a ${svc.label.toLowerCase()}`;
      return;
    }
    const p = { x: to.x + 0.6, z: to.z + 0.6 };
    this.goTo(a, p, () => {
      a.ry = yawTo(a, to);
      if (to.needs) for (const [n, g] of Object.entries(svc.gains)) to.needs[n] = clamp((to.needs[n] ?? 50) + g, 0, 100);
      this.emit('treat', { from: a.id, to: to.id, service: svc.id, label: svc.label, price: svc.price, fromName: a.def.name, toName: to.def.name });
      this.life.gave(a, to, svc.label.toLowerCase());
      this.note(`${a.def.name} treated ${to.def.name} to a ${svc.label.toLowerCase()}`);
      this.wait(a, 'pause', 4, 'wave', `Gave ${to.def.name} a ${svc.label.toLowerCase()}`);
    }, `Taking a ${svc.label.toLowerCase()} to ${to.def.name}`);
  }

  // ── The player ────────────────────────────────────────────────

  /**
   * Put the viewer in the square as a person (or take them out with null).
   * The host moves them; the sim only knows where they are, so residents
   * step around them, follow them, and bring them things.
   */
  setPlayer(info, rail = null) {
    if (!info) {
      for (const a of this.people) if (a.followId === 'you') a.timer = 0;
      this.player = null;
      this.refreshPeople();
      return;
    }
    if (!this.player) {
      this.player = { id: 'you', player: true, def: { id: 'you', name: info.name || 'You', role: 'You' }, needs: Object.fromEntries(NEEDS.map((n) => [n, 60])), balance: info.balance ?? 5, state: 'player', x: info.x, z: info.z, ry: info.ry || 0 };
      this.playerRail = rail;
      this.refreshPeople();
    }
    const p = this.player;
    p.x = info.x;
    p.z = info.z;
    p.ry = info.ry ?? p.ry;
    if (info.name) p.def.name = info.name;
  }

  /** The stall the player is standing at, if any. */
  stallNearPlayer(reach = 2.4) {
    if (!this.player) return null;
    return STALLS.map((st) => ({ st, d: dist(this.player, servicePoint(st)) })).filter((x) => x.d < reach).sort((p, q) => p.d - q.d)[0]?.st || null;
  }

  /** The player buys at the stall they stand at, through the player's rail. */
  playerBuy(stallId) {
    const p = this.player;
    const stall = stallById[stallId] || this.stallNearPlayer();
    if (!p || !this.playerRail) return { ok: false, reason: 'You have no wallet here' };
    if (!stall) return { ok: false, reason: 'Walk up to a stall first' };
    const owner = this.owners[stall.id];
    if (dist(p, servicePoint(stall)) > 3) return { ok: false, reason: `Get closer to the ${stall.name}` };
    if (owner.state !== 'work') return { ok: false, reason: `${owner.def.name} is away from the ${stall.name}` };
    if (owner.customer) return { ok: false, reason: `${owner.def.name} is serving someone` };
    if (p.paying) return { ok: false, reason: 'Your last payment is still settling' };
    const price = Number(stall.service.price);
    const gate = this.playerRail.canPay(p, price, 'counter');
    if (!gate.ok) return { ok: false, reason: gate.reason };
    owner.customer = 'you';
    p.paying = true;
    owner.anim = SERVING[stall.id] || 'serve';
    owner.act = `Waiting to be paid ${stall.service.price} USDs by ${p.def.name}`;
    const base = { buyer: 'you', seller: owner.id, stall: stall.id, service: stall.service.id, label: stall.service.label, price: stall.service.price, player: true, buyerName: p.def.name };
    this.emit('pay:start', base);
    this.playerRail.pay(p, owner, stall.service).then(
      (r) => {
        p.paying = false;
        this.emit('pay:ok', { ...base, ...r });
        this.note(`${p.def.name} bought a ${stall.service.label.toLowerCase()} from ${owner.def.name}`);
        this.life.bought(p, owner, stall);
        if (this.converse && this.rand() < 0.5) this.talk(p, owner, { counter: true });
        owner.act = `Serving ${p.def.name}: ${stall.service.label} (paid)`;
        owner.anim = SERVING[stall.id] || 'serve';
        owner.serveUntil = this.simSeconds + Math.min(stall.service.seconds, 12);
      },
      (err) => {
        p.paying = false;
        if (owner.customer === 'you') owner.customer = null;
        this.emit('pay:fail', { ...base, error: String(err?.message || err).slice(0, 200) });
      },
    );
    return { ok: true, stall: stall.id, price: stall.service.price };
  }

  /** Stop whatever someone is doing so they can take an order. */
  interrupt(a) {
    if (a.stall) this.release(a);
    if (a.partner) {
      const b = this.person(a.partner);
      if (b && b.partner === a.id) {
        b.partner = null;
        if (b.state === 'chat' || b.state === 'pause') b.timer = Math.min(b.timer, 0.5);
      }
      a.partner = null;
    }
    a.seat = null;
    a.plan = null;
    a.target = null;
    a.onTick = null;
    a.onDone = null;
    a.script = null;
    a.followId = null;
    a.workTime = 0;
  }

  /**
   * The player gives someone an order. Returns {ok, reason?}. Orders that
   * would spend money go through the same rails and checks as everything else.
   */
  command(id, cmd, arg) {
    const a = this.person(id);
    if (!a || a.player) return { ok: false, reason: 'Nobody there' };
    if (!this.player) return { ok: false, reason: 'Step into the square first' };
    if (a.state === 'pay') return { ok: false, reason: `${a.def.name} is in the middle of paying` };
    if (a.customer) return { ok: false, reason: `${a.def.name} is serving a customer` };
    if (a.state === 'use') return { ok: false, reason: `${a.def.name} is being served` };
    const p = this.player;
    const name = a.def.name;
    const near = (r = 1.1) => {
      const ang = yawTo(p, a);
      return { x: p.x + Math.sin(ang) * r, z: p.z + Math.cos(ang) * r };
    };
    let ok = true;
    let reason;
    const run = () => {
      switch (cmd) {
        case 'come':
          this.interrupt(a);
          return this.goTo(a, near(), () => {
            a.ry = yawTo(a, p);
            this.wait(a, 'pause', 8, 'wave', `Here for ${p.def.name}`);
          }, `Coming over to ${p.def.name}`);
        case 'follow':
          this.interrupt(a);
          a.state = 'follow';
          a.followId = 'you';
          a.timer = 90;
          a.act = `Following ${p.def.name}`;
          return;
        case 'wait':
          this.interrupt(a);
          return this.wait(a, 'pause', 30, 'idle', `Waiting, as ${p.def.name} asked`);
        case 'dance':
          this.interrupt(a);
          return this.wait(a, 'pause', 20, 'dance', `Dancing for ${p.def.name}`);
        case 'wave': case 'cheer': case 'laugh': case 'think': case 'point': case 'shrug': case 'nod': case 'facepalm':
          this.interrupt(a);
          a.ry = yawTo(a, p);
          return this.wait(a, 'pause', 4, cmd, `${name} ${cmd === 'think' ? 'thinks about it' : cmd + 's'}`);
        case 'sit': {
          const bench = BENCHES.filter((bb) => !this.people.some((x) => x !== a && x.seat === bb.id)).sort((q, r) => dist(a, q) - dist(a, r))[0];
          if (!bench) { ok = false; reason = 'Every bench is taken'; return; }
          this.interrupt(a);
          return this.sit(a, bench);
        }
        case 'fire':
          this.interrupt(a);
          return this.firePit(a);
        case 'work':
          if (a.visitor) { ok = false; reason = `${name} is a visitor and has no stall`; return; }
          this.interrupt(a);
          a.state = 'decide';
          a.intent = null;
          return this.goTo(a, workPoint(stallById[a.def.stall]), () => { a.state = 'work'; a.workTime = 0; }, `Back to the ${stallById[a.def.stall].name}`);
        case 'buy': {
          const stall = stallById[arg];
          if (!stall) { ok = false; reason = 'Which stall?'; return; }
          if (stall.id === a.def.stall) { ok = false; reason = `${name} runs that stall`; return; }
          if (this.lines[stall.id].length >= MAX_LINE) { ok = false; reason = `The line at the ${stall.name} is full`; return; }
          if (!this.gate(a, Number(stall.service.price), 'plan').ok) { ok = false; reason = `${name} cannot afford a ${stall.service.label.toLowerCase()}`; return; }
          this.interrupt(a);
          return this.joinLine(a, stall, `Buying a ${stall.service.label.toLowerCase()} because ${p.def.name} said so`);
        }
        case 'treat': {
          const stall = stallById[arg];
          if (!stall) { ok = false; reason = 'Treat you to what?'; return; }
          if (stall.id === a.def.stall) { ok = false; reason = `${name} runs that stall`; return; }
          this.interrupt(a);
          if (!this.treat(a, p, stall)) { ok = false; reason = `${name} cannot get you a ${stall.service.label.toLowerCase()} right now`; a.state = 'decide'; }
          return;
        }
        case 'tip': {
          const target = arg ? this.person(arg) : null;
          this.interrupt(a);
          if (!this.tip(a, target, '0.01')) { ok = false; reason = this.tips ? `${name} cannot tip right now` : 'Tips are off here'; a.state = 'decide'; }
          return;
        }
        case 'chat': {
          const b = this.person(arg);
          if (!b || b === a || b.player) { ok = false; reason = 'Chat with whom?'; return; }
          if (b.state === 'pay' || b.state === 'use' || b.customer) { ok = false; reason = `${b.def.name} is busy`; return; }
          this.interrupt(a);
          this.interrupt(b);
          return this.chat(a, b);
        }
        case 'leave':
          if (!a.visitor) { ok = false; reason = `${name} lives here`; return; }
          this.interrupt(a);
          a.todo = [];
          a.state = 'decide';
          return;
        default:
          ok = false;
          reason = 'Unknown order';
      }
    };
    run();
    if (ok) this.emit('command', { who: a.id, name, cmd, arg: arg || null });
    return ok ? { ok } : { ok, reason };
  }

  follow(a, dt) {
    const p = this.player;
    a.timer -= dt;
    if (!p || a.timer <= 0) {
      a.followId = null;
      a.delivery = null;
      a.state = 'decide';
      return;
    }
    const d = dist(a, p);
    if (d <= 1.7 && a.delivery) {
      const dv = a.delivery;
      a.delivery = null;
      a.followId = null;
      a.ry = yawTo(a, p);
      this.emit('treat', { from: a.id, to: 'you', service: dv.service, label: dv.label, price: dv.price, fromName: a.def.name, toName: p.def.name });
      this.life.gave(a, p, dv.label.toLowerCase());
      this.note(`${a.def.name} treated ${p.def.name} to a ${dv.label.toLowerCase()}`);
      return this.wait(a, 'pause', 4, 'wave', `Gave ${p.def.name} a ${dv.label.toLowerCase()}`);
    }
    if (d > 1.7) {
      const speed = d > 4 ? 3.2 : WALK_SPEED * 1.2;
      a.anim = d > 4 ? 'run' : 'walk';
      this.move(a, p, d, dt, speed);
    } else {
      a.anim = 'idle';
      a.ry = turn(a.ry, yawTo(a, p), dt * 5);
    }
  }

  // ── Saves and views ───────────────────────────────────────────

  /** One resident's traits, mood, wants, goal, skills and friends, for a panel or an API. */
  lifeOf(id) {
    const a = this.byId[id];
    return a ? this.life.view(a) : null;
  }

  /** What a host should keep to carry the residents' lives on later. Balances belong to the host. */
  save() {
    return { v: 1, simSeconds: Math.round(this.simSeconds), life: this.life.save() };
  }

  /** Carry on from save(). Returns false, changing nothing, when it isn't one. */
  load(data) {
    if (data?.v !== 1 || !Number.isFinite(data.simSeconds) || data.simSeconds < 0 || data.simSeconds > 1e9) return false;
    this.simSeconds = data.simSeconds;
    this.life.load(data.life);
    return true;
  }

  // ── Wire format ───────────────────────────────────────────────

  snapshot() {
    return {
      hour: Math.round(this.hour * 100) / 100,
      agents: this.agents.map((a) => ({
        id: a.id,
        x: Math.round(a.x * 100) / 100,
        z: Math.round(a.z * 100) / 100,
        ry: Math.round(a.ry * 100) / 100,
        anim: a.anim,
        act: a.act,
        state: a.state,
        mood: a.life.mood,
        needs: Object.fromEntries(NEEDS.map((n) => [n, Math.round(a.needs[n])])),
      })),
      ...(this.visitors.length && {
        visitors: this.visitors.filter((v) => v.active).map((v) => ({
          id: v.id,
          slot: v.slot,
          seed: v.seed,
          name: v.def.name,
          x: Math.round(v.x * 100) / 100,
          z: Math.round(v.z * 100) / 100,
          ry: Math.round(v.ry * 100) / 100,
          anim: v.anim,
          act: v.act,
          state: v.state,
        })),
      }),
    };
  }
}

function turn(from, to, k) {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return from + d * Math.min(1, k);
}

export { agentById, stallById };
