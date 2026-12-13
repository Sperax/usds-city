/**
 * USDs City world server.
 *
 * Runs the authoritative simulation, streams it to spectators over WebSocket,
 * and settles every purchase as a real x402 payment in USDs on Arbitrum One
 * (WORLD_MODE=live) or as a clearly labelled simulated payment (WORLD_MODE=sim).
 *
 * Safety rails on the live path, all enforced here before a payment starts:
 *   - one payment in flight at a time, at most one every PAY_MIN_INTERVAL_S
 *   - MAX_PAYMENTS_PER_DAY across the world, MAX_PRICE per payment
 *   - stop paying when the facilitator's ETH falls below MIN_FACILITATOR_ETH
 *   - kill switch: create state/PAUSE (or set PAUSED=1) and payments stop
 *
 * Visitors (passers-by who shop at the stalls) exist only in WORLD_MODE=sim.
 * They have no wallets and their payments are simulated; live mode never
 * creates them, so every real payment still starts in pay().
 */
import { existsSync, mkdirSync, readFileSync, appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { WebSocketServer } from 'ws';
import { createPublicClient, fallback, formatEther, http, parseEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { arbitrum } from 'viem/chains';
import { CitySim } from '../shared/sim.js';
import { createBrain } from '../shared/brain-client.js';
import { AGENTS, stallById } from '../shared/world.js';
import { accountYield, fromAtomic, readApr, readCreditsState, readNetFlow, toAtomic } from './usds.mjs';
import { makeBuyers, mountSellers, payOverX402 } from './x402.mjs';

// ── Config ──────────────────────────────────────────────────────

const env = process.env;
const MODE = env.WORLD_MODE === 'live' ? 'live' : 'sim';
const PORT = Number(env.PORT || 8402);
const STATE_DIR = env.STATE_DIR || join(process.cwd(), 'state');
const KEYS_FILE = env.KEYS_FILE || join(process.cwd(), 'keys', 'agents.env');
const RPC_URLS = (env.ARBITRUM_RPC_URL || 'https://arb1.arbitrum.io/rpc').split(',').map((s) => s.trim()).filter(Boolean);
const FACILITATOR_URL = env.FACILITATOR_URL || 'http://127.0.0.1:3402';
const FACILITATOR_ADDRESS = env.FACILITATOR_ADDRESS || '';
const PAY_MIN_INTERVAL_S = Number(env.PAY_MIN_INTERVAL_S || 120);
const MAX_PAYMENTS_PER_DAY = Number(env.MAX_PAYMENTS_PER_DAY || 720);
const MAX_PRICE = env.MAX_PRICE || '0.10';
const MIN_FACILITATOR_ETH = parseEther(env.MIN_FACILITATOR_ETH || '0.0004');
const SIM_START_BALANCE = Number(env.SIM_START_BALANCE || 5);
const CORS_ORIGINS = (env.CORS_ORIGINS || '*').split(',').map((s) => s.trim());
const VISITORS = MODE === 'sim' ? Math.max(0, Math.min(24, Number(env.VISITORS ?? 10))) : 0;

mkdirSync(STATE_DIR, { recursive: true });
const RECEIPTS_FILE = join(STATE_DIR, 'receipts.ndjson');
const YIELD_FILE = join(STATE_DIR, 'yield.json');
const PAUSE_FILE = join(STATE_DIR, 'PAUSE');

const log = (...a) => console.log(new Date().toISOString(), ...a);

// ── Chain ───────────────────────────────────────────────────────

const publicClient = createPublicClient({ chain: arbitrum, transport: fallback(RPC_URLS.map((u) => http(u, { timeout: 20_000 }))) });

function loadWallets() {
  if (MODE !== 'live') {
    return Object.fromEntries(AGENTS.map((a) => [a.id, { address: null, account: null }]));
  }
  if (!existsSync(KEYS_FILE)) throw new Error(`WORLD_MODE=live needs ${KEYS_FILE} (run npm run keys)`);
  const kv = Object.fromEntries(
    readFileSync(KEYS_FILE, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => l.split('=')),
  );
  return Object.fromEntries(
    AGENTS.map((a) => {
      const key = kv[`AGENT_${a.id.toUpperCase()}_KEY`];
      if (!/^0x[0-9a-fA-F]{64}$/.test(key || '')) throw new Error(`missing AGENT_${a.id.toUpperCase()}_KEY in ${KEYS_FILE}`);
      const account = privateKeyToAccount(key);
      return [a.id, { address: account.address, account }];
    }),
  );
}
const wallets = loadWallets();

// ── Money state ─────────────────────────────────────────────────

/** Per resident: balance (atomic), yield earned since joining (atomic), last credits snapshot. */
const money = Object.fromEntries(AGENTS.map((a) => [a.id, { balance: 0n, yield: 0n, snap: null }]));
if (existsSync(YIELD_FILE)) {
  try {
    const saved = JSON.parse(readFileSync(YIELD_FILE, 'utf8'));
    for (const [id, v] of Object.entries(saved.agents || {})) if (money[id]) money[id].yield = BigInt(v.yield || 0);
  } catch (e) {
    log('could not read yield.json', e.message);
  }
}
const chainInfo = { apr: null, rebases: 0, lastRebaseAt: null, facilitatorEth: null, block: null, updatedAt: null };

function saveYield() {
  const agents = Object.fromEntries(Object.entries(money).map(([id, m]) => [id, { yield: m.yield.toString() }]));
  writeFileSync(YIELD_FILE, JSON.stringify({ mode: MODE, agents, savedAt: new Date().toISOString() }, null, 2));
}

async function snapshotAgent(id) {
  const m = money[id];
  const next = await readCreditsState(publicClient, wallets[id].address);
  if (m.snap) {
    let acct = accountYield(m.snap, next);
    if (!acct) acct = accountYield(m.snap, next, await readNetFlow(publicClient, wallets[id].address, m.snap.blockNumber + 1n, next.blockNumber));
    m.yield += acct.yield;
  }
  m.snap = next;
  m.balance = next.balance;
  sim.setBalance(id, Number(fromAtomic(next.balance)));
}

let refreshing = false;
async function refreshChain() {
  if (MODE !== 'live' || refreshing) return;
  refreshing = true;
  try {
    for (const a of AGENTS) await snapshotAgent(a.id);
    if (FACILITATOR_ADDRESS) chainInfo.facilitatorEth = await publicClient.getBalance({ address: FACILITATOR_ADDRESS });
    chainInfo.block = (await publicClient.getBlockNumber()).toString();
    chainInfo.updatedAt = Date.now();
    saveYield();
  } catch (e) {
    log('chain refresh failed:', e.shortMessage || e.message);
  } finally {
    refreshing = false;
  }
}

async function refreshApr() {
  try {
    Object.assign(chainInfo, await readApr(publicClient));
  } catch (e) {
    log('APR read failed:', e.shortMessage || e.message);
  }
}

// ── Receipts ────────────────────────────────────────────────────

const receipts = existsSync(RECEIPTS_FILE)
  ? readFileSync(RECEIPTS_FILE, 'utf8').trim().split('\n').filter(Boolean).slice(-200).map((l) => JSON.parse(l))
  : [];
const dayKey = () => new Date().toISOString().slice(0, 10);
let paymentsToday = receipts.filter((r) => r.ok && r.at?.startsWith(dayKey())).length;
let paymentsDay = dayKey();

function record(r) {
  receipts.push(r);
  if (receipts.length > 200) receipts.shift();
  appendFileSync(RECEIPTS_FILE, `${JSON.stringify(r)}\n`);
}

// ── Governor ────────────────────────────────────────────────────

let inFlight = false;
let lastPayAt = 0;

function governor() {
  if (dayKey() !== paymentsDay) {
    paymentsDay = dayKey();
    paymentsToday = 0;
  }
  if (env.PAUSED === '1' || existsSync(PAUSE_FILE)) return 'payments paused';
  if (paymentsToday >= MAX_PAYMENTS_PER_DAY) return 'daily payment cap reached';
  if (MODE === 'live' && chainInfo.facilitatorEth !== null && chainInfo.facilitatorEth < MIN_FACILITATOR_ETH) return 'facilitator low on gas';
  if (inFlight) return 'another payment is settling';
  const wait = PAY_MIN_INTERVAL_S - (Date.now() - lastPayAt) / 1000;
  if (wait > 0) return `next payment slot in ${Math.ceil(wait)}s`;
  return null;
}

function canPay(agent, price, phase) {
  if (price > Number(MAX_PRICE)) return { ok: false, reason: 'over the per-payment cap' };
  if (agent.balance < price) return { ok: false, reason: 'not enough USDs' };
  if (phase === 'counter') {
    const why = governor();
    if (why) return { ok: false, reason: why };
  }
  return { ok: true };
}

let buyers = null;
const ORIGIN = `http://127.0.0.1:${PORT}`;

async function pay(buyer, seller, service) {
  inFlight = true;
  lastPayAt = Date.now();
  const started = Date.now();
  const base = { buyer: buyer.id, seller: seller.id, service: service.id, label: service.label, price: service.price, mode: MODE };
  try {
    let receipt;
    if (MODE === 'live') {
      receipt = await payOverX402({ buyers, origin: ORIGIN, buyerId: buyer.id, sellerId: seller.id, serviceId: service.id });
    } else {
      await new Promise((r) => setTimeout(r, 1800 + Math.random() * 1500));
      const amt = toAtomic(service.price);
      money[buyer.id].balance -= amt;
      money[seller.id].balance += amt;
      sim.setBalance(buyer.id, Number(fromAtomic(money[buyer.id].balance)));
      sim.setBalance(seller.id, Number(fromAtomic(money[seller.id].balance)));
      receipt = { tx: null, network: 'simulated' };
    }
    paymentsToday++;
    const r = { ...base, ok: true, ...receipt, ms: Date.now() - started, at: new Date().toISOString() };
    record(r);
    log(`paid ${buyer.id} -> ${seller.id} ${service.price} USDs ${receipt.tx || '(sim)'} in ${r.ms}ms`);
    if (MODE === 'live') {
      // Snapshot both sides right after the transfer so yield and flow stay separable.
      Promise.all([snapshotAgent(buyer.id), snapshotAgent(seller.id)]).then(saveYield, (e) => log('post-pay snapshot failed', e.message));
    }
    return { tx: receipt.tx, ms: r.ms };
  } catch (e) {
    const r = { ...base, ok: false, error: String(e.shortMessage || e.message || e).slice(0, 300), ms: Date.now() - started, at: new Date().toISOString() };
    record(r);
    log(`payment failed ${buyer.id} -> ${seller.id}: ${r.error}`);
    throw e;
  } finally {
    inFlight = false;
  }
}

// ── Simulation ──────────────────────────────────────────────────

let visitorPaymentsToday = 0;
let visitorDay = dayKey();

/** Simulated purchases by visitors. Never reachable in live mode. */
async function visitorPay(visitor, seller, service) {
  if (MODE === 'live') throw new Error('visitors are simulation-only');
  await new Promise((r) => setTimeout(r, 1200 + Math.random() * 1200));
  const amt = toAtomic(service.price);
  visitor.balance -= Number(service.price);
  money[seller.id].balance += amt;
  sim.setBalance(seller.id, Number(fromAtomic(money[seller.id].balance)));
  if (dayKey() !== visitorDay) {
    visitorDay = dayKey();
    visitorPaymentsToday = 0;
  }
  visitorPaymentsToday++;
  record({ buyer: visitor.id, buyerName: visitor.def.name, visitor: true, seller: seller.id, service: service.id, label: service.label, price: service.price, mode: MODE, ok: true, tx: null, network: 'simulated', at: new Date().toISOString() });
  return { tx: null };
}

// Conversations only: the brain never moves money. BRAIN_URL=off keeps talk scripted.
const brain = createBrain(env.BRAIN_URL === 'off' ? { url: null } : env.BRAIN_URL ? { url: env.BRAIN_URL } : {});

const sim = new CitySim({
  pay,
  canPay,
  converse: brain.converse,
  // Tips are simulated payments; live mode has no x402 route for them.
  tips: MODE === 'sim',
  seed: Number(env.SEED || Date.now() % 1e9),
  visitors: VISITORS > 0 && {
    count: VISITORS,
    canPay: (v, price) => (v.balance >= price ? { ok: true } : { ok: false, reason: 'out of USDs' }),
    pay: visitorPay,
  },
});
if (MODE === 'live' && Number(env.VISITORS) > 0) log('VISITORS is ignored in live mode: visitors are simulation-only');
if (MODE !== 'live') {
  for (const a of AGENTS) {
    money[a.id].balance = toAtomic(String(SIM_START_BALANCE));
    sim.setBalance(a.id, SIM_START_BALANCE);
  }
}

// ── HTTP + WebSocket ────────────────────────────────────────────

const app = new Hono();
app.use('/api/*', cors({ origin: CORS_ORIGINS.includes('*') ? '*' : CORS_ORIGINS }));
app.get('/health', (c) => c.json({ ok: true, mode: MODE }));

function publicState() {
  const simYieldNote = MODE === 'live' ? null : 'Simulated balances. Yield is projected from the live USDs APR, not earned.';
  return {
    mode: MODE,
    note: simYieldNote,
    payIntervalS: PAY_MIN_INTERVAL_S,
    paymentsToday,
    visitorPaymentsToday,
    maxPaymentsPerDay: MAX_PAYMENTS_PER_DAY,
    governor: governor(),
    chain: {
      apr: chainInfo.apr ?? chainInfo.percent ?? null,
      rebases: chainInfo.rebases,
      lastRebaseAt: chainInfo.lastRebaseAt,
      facilitatorEth: chainInfo.facilitatorEth === null ? null : formatEther(chainInfo.facilitatorEth),
      block: chainInfo.block,
      updatedAt: chainInfo.updatedAt,
    },
    agents: AGENTS.map((a) => ({
      id: a.id,
      name: a.name,
      role: a.role,
      stall: a.stall,
      avatar: a.avatar,
      gait: a.gait,
      address: wallets[a.id].address,
      balance: fromAtomic(money[a.id].balance),
      yieldEarned: fromAtomic(money[a.id].yield),
      service: stallById[a.stall].service,
    })),
    receipts: receipts.slice(-40),
  };
}

app.get('/api/state', (c) => c.json(publicState()));
app.get('/api/receipts', (c) => c.json(receipts));

if (MODE === 'live') {
  mountSellers(app, { facilitatorUrl: FACILITATOR_URL, wallets });
  buyers = makeBuyers({ wallets, publicClient, rpcUrl: RPC_URLS[0], maxPerPayment: MAX_PRICE });
}

const server = serve({ fetch: app.fetch, port: PORT }, () => log(`USDs City (${MODE}) on :${PORT}`));
const wss = new WebSocketServer({ server, path: '/ws' });

function broadcast(msg) {
  const data = JSON.stringify(msg);
  for (const ws of wss.clients) if (ws.readyState === 1) ws.send(data);
}

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'hello', state: publicState(), snap: sim.snapshot() }));
});

// Fixed-step simulation, 10 Hz; snapshots to spectators at 5 Hz, events as they happen.
let frame = 0;
setInterval(() => {
  sim.tick(0.1);
  for (const e of sim.drainEvents()) broadcast({ type: 'event', event: e });
  if (++frame % 2 === 0) broadcast({ type: 'snap', snap: sim.snapshot() });
  if (frame % 50 === 0) broadcast({ type: 'state', state: publicState() });
}, 100);

await refreshApr();
setInterval(refreshApr, 30 * 60_000);
if (MODE === 'live') {
  await refreshChain();
  setInterval(refreshChain, 30_000);
}
