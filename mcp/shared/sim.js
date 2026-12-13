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
/** How much visitors favour each stall when they write their shopping list. */
/** Emotes a conversation may carry, as animation names the client knows. */
const EMOTE_ANIM = { talk: 'chat', laugh: 'laugh', nod: 'nod', shrug: 'shrug', wave: 'wave', point: 'point', think: 'think', cheer: 'cheer', facepalm: 'facepalm', dance: 'dance', phone: 'phone', sigh: 'sigh' };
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
  constructor({ pay, canPay, seed = 402, startHour = 17.5, visitors = null, converse = null }) {
    this.pay = pay;
    this.converse = converse;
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
    this.people = this.visitors.length ? [...this.agents, ...this.visitors.filter((v) => v.active)] : this.agents;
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
      for (const n of NEEDS) a.needs[n] = clamp(a.needs[n] - NEED_DECAY[n] * hourDt, 0, 100);
      this.step(a, dt);
    }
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
    // Steer: straight at the target, pushed sideways around obstacles and away from people.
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
    const step = Math.min(WALK_SPEED * dt, d);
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
    if (a.customer) return; // serving: the customer's flow drives the animations
    const waiting = this.lines[stall.id].length;
    a.anim = stall.id === 'dj' ? 'dj' : stall.id === 'busker' ? 'play' : 'work';
    a.act = waiting ? `Running the ${stall.name} (${waiting} in line)` : `Running the ${stall.name}`;
    a.workTime = (a.workTime || 0) + dt;
    // Every few seconds, ask whether something is worth more than staying open.
    // Nobody walks away from a line.
    if (!waiting && a.workTime > 20 && Math.floor(a.workTime / 6) !== Math.floor((a.workTime - dt) / 6)) {
      if (this.bestOption(a).score > this.workValue(a) + 6) {
        a.workTime = 0;
        a.state = 'decide';
        a.act = 'Closing up for a moment';
      }
    }
  }

  /** How much a resident wants to be at their stall: more when money is short. */
  workValue(a) {
    return 22 + (a.balance < 2 ? 18 : a.balance < 4 ? 8 : 0) + this.lines[a.def.stall].length * 14;
  }

  // ── Decisions ─────────────────────────────────────────────────

  decide(a) {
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
    const deficit = (gains) =>
      Object.entries(gains).reduce((s, [n, g]) => s + (g > 0 ? ((100 - a.needs[n]) / 100) ** 2 * Math.min(g, 100 - a.needs[n]) : g * 0.2), 0);

    for (const s of STALLS) {
      if (s.id === a.def.stall) continue;
      const owner = this.isOpen(s);
      if (!owner) continue;
      const price = Number(s.service.price);
      const gate = this.canPay(a, price, 'plan');
      if (!gate.ok) continue;
      const value = deficit(s.service.gains);
      const score = value * 1.15 - price * 40 - dist(a, s) * 0.35;
      options.push({ score, run: () => this.buy(a, s) });
    }

    const bench = BENCHES.filter((b) => !this.agents.some((x) => x !== a && x.seat === b.id))
      .sort((p, q) => dist(a, p) - dist(a, q))[0];
    if (bench) options.push({ score: deficit({ energy: 30 }) * 0.9 - dist(a, bench) * 0.3, run: () => this.sit(a, bench) });

    const friend = this.agents.find((x) => x !== a && (x.state === 'watch' || x.state === 'pause') && !x.partner && !x.stall && dist(a, x) < 9);
    if (friend) options.push({ score: deficit({ social: 26, fun: 6 }) * 0.95 - dist(a, friend) * 0.25, run: () => this.chat(a, friend) });

    options.push({ score: deficit({ social: 12, fun: 6 }) * 0.7 - dist(a, FIRE_PIT) * 0.2, run: () => this.firePit(a) });

    const show = ['dj', 'busker'].map((id) => stallById[id]).find((s) => this.agents.some((x) => x.def.stall === s.id && x.state === 'work'));
    if (show) options.push({ score: deficit({ fun: 14 }) * 0.8 - dist(a, show) * 0.25, run: () => this.watch(a, show) });

    options.push({ score: 2 + this.rand() * 4, run: () => this.wander(a) });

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
        () => (a.seat = null));
    }, 'Looking for a seat');
  }

  chat(a, b) {
    a.partner = b.id;
    b.partner = a.id;
    const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    const ang = yawTo(a, b);
    const pa = { x: mid.x - Math.sin(ang) * 0.55, z: mid.z - Math.cos(ang) * 0.55 };
    const pb = { x: mid.x + Math.sin(ang) * 0.55, z: mid.z + Math.cos(ang) * 0.55 };
    const secs = 16 + this.rand() * 14;
    const talk = (x, y, p) => {
      x.ry = yawTo(x, y);
      this.wait(x, 'chat', secs, 'chat', `Talking with ${y.def.name}`,
        (dt) => (x.needs.social = clamp(x.needs.social + dt * 1.4, 0, 100)),
        () => (x.partner = null));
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
        talk(b, a, pb);
      }
    };
    this.emit('chat', { a: a.id, b: b.id });
    if (this.converse) this.talk(a, b);
  }

  /** Ask the host what the pair says, and keep them talking long enough to say it. */
  talk(a, b) {
    const place = a.stall ? stallById[a.stall]?.name : dist(a, FIRE_PIT) < 3 ? 'the fire pit' : 'the square';
    const ctx = { place, hour: Math.round(this.hour * 100) / 100, needs: { [a.id]: { ...a.needs }, [b.id]: { ...b.needs } } };
    Promise.resolve()
      .then(() => this.converse(a, b, ctx))
      .then((res) => {
        const lines = Array.isArray(res?.lines) ? res.lines.slice(0, 8).filter((l) => l && typeof l.text === 'string') : [];
        if (!lines.length || a.partner !== b.id || b.partner !== a.id) return;
        const clean = lines.map((l) => ({ speaker: String(l.speaker), text: l.text.slice(0, 240), emote: l.emote ? String(l.emote) : undefined }));
        const { lines: _l, ...extra } = res;
        this.emit('talk', { ...extra, a: a.id, b: b.id, lines: clean });
        // Pace: about 1.2 s + 0.06 s a character per line, as the speech bubbles show them.
        let at = 0;
        const script = clean.map((l) => {
          const len = 1.2 + 0.06 * l.text.length;
          const step = { at, until: at + len, speaker: l.speaker, anim: EMOTE_ANIM[l.emote] || 'chat' };
          at += len;
          return step;
        });
        for (const x of [a, b]) {
          if (x.state !== 'chat' && x.state !== 'pause') continue;
          x.script = { t: 0, steps: script };
          if (x.timer < at + 1) x.timer = at + 1;
        }
      })
      .catch(() => {});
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
        });
    }, 'Walking to the fire pit');
  }

  watch(a, stall) {
    const ang = stall.face + (this.rand() - 0.5) * 1.6;
    const p = { x: stall.x + Math.sin(ang) * 3.2, z: stall.z + Math.cos(ang) * 3.2 };
    this.goTo(a, p, () => {
      a.ry = yawTo(a, stall);
      this.wait(a, 'watch', 16 + this.rand() * 12, stall.id === 'dj' ? 'groove' : 'idle', `Watching the ${stall.name}`,
        (dt) => (a.needs.fun = clamp(a.needs.fun + dt * 0.45, 0, 100)));
    }, `Drifting toward the ${stall.name}`);
  }

  wander(a) {
    const [x, z] = WANDER[Math.floor(this.rand() * WANDER.length)];
    this.goTo(a, { x: x + this.rand() - 0.5, z: z + this.rand() - 0.5 }, () => {
      this.wait(a, 'pause', 4 + this.rand() * 6, 'idle', 'Looking around');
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
        if (owner.state === 'work') owner.anim = 'work';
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
    a.queueTime += dt;
    const patience = a.visitor ? VISITOR_PATIENCE : QUEUE_PATIENCE;
    const giveUp = () => {
      this.release(a);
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
    owner.anim = 'serve';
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
    const apply = () => {
      for (const [n, g] of Object.entries(svc.gains)) a.needs[n] = clamp(a.needs[n] + g, 0, 100);
    };
    owner.act = `Serving ${a.def.name}: ${svc.label} (paid)`;
    owner.anim = stall.id === 'barber' ? 'cut' : stall.id === 'chess' ? 'sit' : stall.id === 'dj' ? 'dj' : stall.id === 'busker' ? 'play' : 'serve';
    const finish = () => {
      this.release(a);
    };

    if (svc.use === 'sit') {
      const seat = stall.id === 'barber' ? { x: stall.x, z: stall.z } : servicePoint(stall, 1.0);
      a.x = seat.x;
      a.z = seat.z;
      a.ry = stall.id === 'barber' ? stall.face : stall.face + Math.PI;
      this.wait(a, 'use', svc.seconds, stall.id === 'chess' ? 'sit-think' : 'sit', `${svc.label} with ${owner.def.name}`, null, () => {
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
      const friend = this.agents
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
        this.wait(a, 'pause', 4, 'wave', `Gave ${friend.def.name} a bouquet`);
      }, `Taking flowers to ${friend.def.name}`);
    }
    // stand / watch
    this.wait(a, 'use', svc.seconds, svc.use === 'watch' ? 'groove' : 'idle', `${svc.label} from ${owner.def.name}`, null, () => {
      apply();
      finish();
    });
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
