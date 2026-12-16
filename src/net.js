/**
 * Connect to the world server, or fall back to a local simulation.
 *
 * Live: the server runs the world and settles real x402 payments; the browser
 * only watches. Offline: the browser runs the same simulation itself and every
 * payment is simulated, and the HUD says so.
 */
import { CitySim } from '../shared/sim.js';
import { createBrain } from '../shared/brain-client.js';
import { AGENTS, stallById } from '../shared/world.js';

const params = new URLSearchParams(location.search);

function serverUrl() {
  const explicit = params.get('server') || import.meta.env.VITE_WORLD_URL;
  if (explicit) return explicit.replace(/^http/, 'ws').replace(/\/$/, '') + '/ws';
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
}

export function connect(handlers) {
  if (params.get('offline') === '1') return startOffline(handlers);
  let settled = false;
  let ws;
  try {
    ws = new WebSocket(serverUrl());
  } catch {
    return startOffline(handlers);
  }
  const fallback = setTimeout(() => {
    if (!settled) {
      settled = true;
      ws.close();
      startOffline(handlers);
    }
  }, 5000);
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.type === 'hello') {
      settled = true;
      clearTimeout(fallback);
      handlers.onHello(msg.state, msg.snap);
    } else if (msg.type === 'snap') handlers.onSnap(msg.snap);
    else if (msg.type === 'event') handlers.onEvent(msg.event);
    else if (msg.type === 'state') handlers.onState(msg.state);
  };
  ws.onerror = () => {
    if (!settled) {
      settled = true;
      clearTimeout(fallback);
      startOffline(handlers);
    }
  };
  ws.onclose = () => {
    if (settled && ws.readyState === WebSocket.CLOSED && !handlers._offline) {
      handlers.onDisconnect?.();
      setTimeout(() => connect(handlers), 4000);
    }
  };
}

const SAVE = 'usds-city:world';

/** localStorage may be blocked or full: then the square simply starts afresh each time. */
function readSave() {
  try {
    const v = JSON.parse(localStorage.getItem(SAVE) || 'null');
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}

function writeSave(v) {
  try {
    if (v) localStorage.setItem(SAVE, JSON.stringify(v));
    else localStorage.removeItem(SAVE);
  } catch {
    /* nothing to do: see readSave() */
  }
}

function startOffline(handlers) {
  handlers._offline = true;
  const START = 5;
  const INTERVAL = 25;
  const VISITORS = handlers.visitors ?? 10;
  const balances = Object.fromEntries(AGENTS.map((a) => [a.id, START]));
  const receipts = [];
  let residentPays = 0;
  let visitorPays = 0;
  let lastPay = -1e9; // in simulation seconds, so the slot keeps pace with the clock's speed
  let speed = 1;
  let inFlight = false;

  /** Why the next payment has to wait, or null when the slot is open. */
  const slotWait = () => {
    const wait = (INTERVAL - (sim.simSeconds - lastPay)) / (speed || 1);
    return wait > 0 ? `next payment slot in ${Math.ceil(wait)}s` : null;
  };

  const state = () => ({
    mode: 'offline',
    note: `No world server reachable: this browser is running the simulation itself. No real money moves.${VISITORS ? ' Visitors walk in with simulated USDs and shop at the stalls.' : ''}`,
    payIntervalS: INTERVAL / (speed || 1),
    paymentsToday: residentPays,
    visitorPaymentsToday: visitorPays,
    governor: speed === 0 ? 'paused' : inFlight ? 'another payment is settling' : slotWait(),
    chain: { apr: null },
    agents: AGENTS.map((a) => ({
      id: a.id, name: a.name, role: a.role, stall: a.stall, avatar: a.avatar, gait: a.gait, address: null,
      balance: balances[a.id].toFixed(6), yieldEarned: '0', service: stallById[a.stall].service, life: sim.lifeOf(a.id),
    })),
    receipts: receipts.slice(-40),
  });

  // Conversations come from the brain (free LLMs, scripted fallback); ?brain=off keeps it scripted.
  const brain = createBrain(params.get('brain') === 'off' ? { url: null } : {});
  const sim = new CitySim({
    seed: Math.floor(Math.random() * 1e9),
    converse: brain.converse,
    tips: true,
    canPay: (a, price, phase) => {
      if (a.balance < price) return { ok: false, reason: 'not enough USDs' };
      if (phase !== 'counter') return { ok: true };
      if (inFlight) return { ok: false, reason: 'another payment is settling' };
      const reason = slotWait();
      return reason ? { ok: false, reason } : { ok: true };
    },
    pay: async (buyer, seller, svc) => {
      inFlight = true;
      lastPay = sim.simSeconds;
      await new Promise((r) => setTimeout(r, (1800 + Math.random() * 1400) / (speed || 1)));
      const p = Number(svc.price);
      balances[buyer.id] -= p;
      balances[seller.id] += p;
      sim.setBalance(buyer.id, balances[buyer.id]);
      sim.setBalance(seller.id, balances[seller.id]);
      receipts.push({ buyer: buyer.id, seller: seller.id, service: svc.id, label: svc.label, price: svc.price, ok: true, tx: null, mode: 'offline', at: new Date().toISOString() });
      residentPays++;
      inFlight = false;
      return { tx: null };
    },
    // Visitors pay on their own simulated rail, so the residents' rail keeps its pace.
    visitors: VISITORS > 0 && {
      count: VISITORS,
      canPay: (v, price) => (v.balance >= price ? { ok: true } : { ok: false, reason: 'out of USDs' }),
      pay: async (v, seller, svc) => {
        await new Promise((r) => setTimeout(r, (1200 + Math.random() * 1200) / (speed || 1)));
        const p = Number(svc.price);
        v.balance -= p;
        balances[seller.id] += p;
        sim.setBalance(seller.id, balances[seller.id]);
        receipts.push({ buyer: v.id, buyerName: v.def.name, visitor: true, seller: seller.id, service: svc.id, label: svc.label, price: svc.price, ok: true, tx: null, mode: 'offline', at: new Date().toISOString() });
        if (receipts.length > 200) receipts.shift();
        visitorPays++;
        return { tx: null };
      },
    },
  });
  // Carry on from the last visit: moods, skills, friendships and simulated balances, kept in this browser only.
  const saved = params.get('fresh') === '1' ? null : readSave();
  if (saved && sim.load(saved.sim)) {
    for (const a of AGENTS) {
      const b = saved.balances?.[a.id];
      if (Number.isFinite(b) && b >= 0 && b < 1e6) balances[a.id] = b;
    }
  }
  let keep = true;
  const save = () => {
    if (keep) writeSave({ at: new Date().toISOString(), balances: Object.fromEntries(AGENTS.map((a) => [a.id, Math.round(balances[a.id] * 1e6) / 1e6])), sim: sim.save() });
  };
  addEventListener('pagehide', save);
  for (const a of AGENTS) sim.setBalance(a.id, balances[a.id]);

  // The viewer's own wallet when they step into the square: simulated, like everything offline.
  const playerRail = {
    canPay: (p, price) => (p.balance >= price ? { ok: true } : { ok: false, reason: 'Your wallet is empty' }),
    pay: async (p, seller, svc) => {
      await new Promise((r) => setTimeout(r, 900 + Math.random() * 900));
      const amount = Number(svc.price);
      p.balance -= amount;
      balances[seller.id] += amount;
      sim.setBalance(seller.id, balances[seller.id]);
      receipts.push({ buyer: 'you', buyerName: p.def.name, player: true, seller: seller.id, service: svc.id, label: svc.label, price: svc.price, ok: true, tx: null, mode: 'offline', at: new Date().toISOString() });
      visitorPays++;
      return { tx: null };
    },
  };
  handlers.onBrain?.(brain);
  handlers.onSim?.(sim, { playerRail, startBalance: START });
  handlers.onHello(state(), sim.snapshot());
  handlers.onTime?.({
    resumed: Boolean(saved),
    setSpeed(n) {
      speed = n;
      handlers.onState(state());
    },
    startOver() {
      keep = false;
      writeSave(null);
      location.reload();
    },
  });
  let frame = 0;
  setInterval(() => {
    // Faster means more steps, never bigger ones, so people still walk around things.
    for (let i = 0; i < speed; i++) sim.tick(0.1);
    for (const e of sim.drainEvents()) handlers.onEvent(e);
    if (++frame % 2 === 0) handlers.onSnap(sim.snapshot());
    if (frame % 20 === 0) handlers.onState(state());
    if (frame % 100 === 0 && speed) save();
  }, 100);
}
