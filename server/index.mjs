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
import { createPublicClient, fallback, formatEther, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { CitySim } from '../shared/sim.js';
import { createBrain } from '../shared/brain-client.js';
import { AGENTS, stallById } from '../shared/world.js';
import { accountYield, fromAtomic, readApr, readCreditsState, readNetFlow, readTokenBalance, toAtomic } from './usds.mjs';
import { makeBuyers, mountSellers, payOverX402 } from './x402.mjs';
import { loadConfig } from './config.mjs';
import { dayKey, loadReceipts } from './receipts.mjs';
import { openApiDocument } from './openapi.mjs';
import { loadWorld, saveWorld, worldFile } from './world-state.mjs';

// ── Config ──────────────────────────────────────────────────────

let cfg;
try {
  cfg = loadConfig(process.env);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
const MODE = cfg.mode;
const NET = cfg.network;
/** Live balances are in the network's asset; simulated ones are 18-decimal USDs. */
const DECIMALS = MODE === 'live' ? NET.asset.decimals : 18;
const SYMBOL = MODE === 'live' ? NET.asset.symbol : 'USDs';
const fmt = (atomic) => fromAtomic(atomic, DECIMALS);
const atom = (amount) => toAtomic(amount, DECIMALS);
const PORT = cfg.port;
const STATE_DIR = cfg.stateDir;
const KEYS_FILE = cfg.keysFile;
const RPC_URLS = cfg.rpcUrls;
const FACILITATOR_URL = cfg.facilitatorUrl;
const FACILITATOR_ADDRESS = cfg.facilitatorAddress;
const PAY_MIN_INTERVAL_S = cfg.payMinIntervalS;
const MAX_PAYMENTS_PER_DAY = cfg.maxPaymentsPerDay;
const MAX_PRICE = cfg.maxPrice;
const MIN_FACILITATOR_ETH = cfg.minFacilitatorWei;
const SIM_START_BALANCE = cfg.simStartBalance;
const CORS_ORIGINS = cfg.corsOrigins;
const VISITORS = cfg.visitors;

mkdirSync(STATE_DIR, { recursive: true });
const RECEIPTS_FILE = join(STATE_DIR, 'receipts.ndjson');
const YIELD_FILE = join(STATE_DIR, 'yield.json');
const PAUSE_FILE = join(STATE_DIR, 'PAUSE');
const WORLD_FILE = worldFile(STATE_DIR, { mode: MODE, networkId: NET.id });

const log = (...a) => console.log(new Date().toISOString(), ...a);

// ── Chain ───────────────────────────────────────────────────────

const publicClient = createPublicClient({ chain: NET.chain, transport: fallback(RPC_URLS.map((u) => http(u, { timeout: 20_000 }))) });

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
  if (!NET.asset.rebasing) {
    // A plain token (test USDC) earns no yield: the balance is all there is.
    const { balance } = await readTokenBalance(publicClient, NET.asset, wallets[id].address);
    m.balance = balance;
    sim.setBalance(id, Number(fmt(balance)));
    return;
  }
  const next = await readCreditsState(publicClient, wallets[id].address);
  if (m.snap) {
    let acct = accountYield(m.snap, next);
    if (!acct) acct = accountYield(m.snap, next, await readNetFlow(publicClient, wallets[id].address, m.snap.blockNumber + 1n, next.blockNumber));
    m.yield += acct.yield;
  }
  m.snap = next;
  m.balance = next.balance;
  sim.setBalance(id, Number(fmt(next.balance)));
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
  // The APR is a USDs figure, read from its rebases on Arbitrum One; a testnet has none.
  if (NET.testnet && MODE === 'live') return;
  try {
    Object.assign(chainInfo, await readApr(publicClient));
  } catch (e) {
    log('APR read failed:', e.shortMessage || e.message);
  }
}

// ── Receipts ────────────────────────────────────────────────────

const loaded = loadReceipts(RECEIPTS_FILE, { mode: MODE, network: MODE === 'live' ? NET.caip2 : 'simulated' });
if (loaded.skipped) console.warn(`receipts.ndjson: skipped ${loaded.skipped} unreadable line(s)`);
const receipts = loaded.recent;
let paymentsToday = loaded.okToday;
let paymentsDay = dayKey();

function record(r) {
  receipts.push(r);
  if (receipts.length > 200) receipts.shift();
  appendFileSync(RECEIPTS_FILE, `${JSON.stringify(r)}\n`);
}

// ── Governor ────────────────────────────────────────────────────

let inFlight = false;
let lastPayAt = 0;
let shuttingDown = false;

function governor() {
  if (dayKey() !== paymentsDay) {
    paymentsDay = dayKey();
    paymentsToday = 0;
  }
  if (shuttingDown) return 'server is shutting down';
  if (cfg.paused || existsSync(PAUSE_FILE)) return 'payments paused';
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
      const amt = atom(service.price);
      money[buyer.id].balance -= amt;
      money[seller.id].balance += amt;
      sim.setBalance(buyer.id, Number(fmt(money[buyer.id].balance)));
      sim.setBalance(seller.id, Number(fmt(money[seller.id].balance)));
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
  const amt = atom(service.price);
  visitor.balance -= Number(service.price);
  money[seller.id].balance += amt;
  sim.setBalance(seller.id, Number(fmt(money[seller.id].balance)));
  if (dayKey() !== visitorDay) {
    visitorDay = dayKey();
    visitorPaymentsToday = 0;
  }
  visitorPaymentsToday++;
  record({ buyer: visitor.id, buyerName: visitor.def.name, visitor: true, seller: seller.id, service: service.id, label: service.label, price: service.price, mode: MODE, ok: true, tx: null, network: 'simulated', at: new Date().toISOString() });
  return { tx: null };
}

// Conversations only: the brain never moves money. BRAIN_URL=off keeps talk scripted.
const brain = createBrain(process.env.BRAIN_URL === 'off' ? { url: null } : process.env.BRAIN_URL ? { url: process.env.BRAIN_URL } : {});

const sim = new CitySim({
  pay,
  canPay,
  converse: brain.converse,
  // Tips are simulated payments; live mode has no x402 route for them.
  tips: MODE === 'sim',
  seed: cfg.seed,
  visitors: VISITORS > 0 && {
    count: VISITORS,
    canPay: (v, price) => (v.balance >= price ? { ok: true } : { ok: false, reason: 'out of USDs' }),
    pay: visitorPay,
  },
});
if (MODE === 'live' && Number(process.env.VISITORS) > 0) log('VISITORS is ignored in live mode: visitors are simulation-only');
// Carry on from the last run: moods, skills, friendships, goals and the clock.
const world = loadWorld(WORLD_FILE, sim);
if (world.problem) log(`could not read the saved world, starting afresh: ${world.problem}`);
else if (world.resumed) log(`carrying on from the world saved at ${world.savedAt ?? 'an unknown time'}`);
if (MODE !== 'live') {
  for (const a of AGENTS) {
    money[a.id].balance = world.balances[a.id] ?? atom(String(SIM_START_BALANCE));
    sim.setBalance(a.id, Number(fmt(money[a.id].balance)));
  }
}

/** Live balances are left out: they are read from the chain. A full disk must not stop the square. */
function keepWorld() {
  try {
    saveWorld(WORLD_FILE, sim, MODE === 'live' ? undefined : Object.fromEntries(AGENTS.map((a) => [a.id, money[a.id].balance])));
  } catch (e) {
    log('could not save the world:', e.message);
  }
}

// ── HTTP + WebSocket ────────────────────────────────────────────

const app = new Hono();
app.use('/api/*', cors({ origin: CORS_ORIGINS.includes('*') ? '*' : CORS_ORIGINS }));
app.get('/health', (c) => c.json({ ok: true, mode: MODE }));

function publicState() {
  const note = MODE !== 'live'
    ? 'Simulated balances. Yield is projected from the live USDs APR, not earned.'
    : NET.testnet ? `Testnet: residents pay in test ${NET.asset.symbol} on ${NET.name}. No real money moves.` : null;
  return {
    mode: MODE,
    note,
    currency: SYMBOL,
    network: MODE === 'live'
      ? { id: NET.id, name: NET.name, caip2: NET.caip2, testnet: NET.testnet, explorer: NET.explorer, asset: { symbol: NET.asset.symbol, address: NET.asset.address, decimals: NET.asset.decimals } }
      : null,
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
      balance: fmt(money[a.id].balance),
      yieldEarned: fmt(money[a.id].yield),
      service: stallById[a.stall].service,
      life: sim.lifeOf(a.id),
    })),
    receipts: receipts.slice(-40),
  };
}

app.get('/api/state', (c) => c.json(publicState()));
app.get('/api/receipts', (c) => c.json(receipts));
const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
app.get('/openapi.json', (c) => c.json(openApiDocument({ mode: MODE, net: NET, version: VERSION, origin: new URL(c.req.url).origin })));

if (MODE === 'live') {
  // Refuse to start against the wrong chain: a mainnet RPC with testnet settings
  // (or the reverse) would mix real and test money.
  const chainId = await publicClient.getChainId();
  if (chainId !== NET.chain.id) {
    console.error(`ARBITRUM_RPC_URL serves chain ${chainId}, but NETWORK=${NET.id} needs chain ${NET.chain.id}`);
    process.exit(1);
  }
  log(`live on ${NET.name}: paying in ${NET.asset.symbol} ${NET.asset.address}`);
  mountSellers(app, { facilitatorUrl: FACILITATOR_URL, wallets, net: NET });
  buyers = makeBuyers({ wallets, publicClient, rpcUrl: RPC_URLS[0], maxPerPayment: MAX_PRICE, net: NET });
}

const server = serve({ fetch: app.fetch, port: PORT }, () => log(`USDs City (${MODE}) on :${PORT}`));
// Spectators only listen: tiny inbound frames, a cap on connections, and a slow
// reader is dropped rather than buffered without limit.
const WS_MAX_BUFFERED = 2 * 1024 * 1024;
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });

function broadcast(msg) {
  const data = JSON.stringify(msg);
  for (const ws of wss.clients) {
    if (ws.readyState !== 1) continue;
    if (ws.bufferedAmount > WS_MAX_BUFFERED) ws.terminate();
    else ws.send(data);
  }
}

wss.on('connection', (ws) => {
  if (shuttingDown || wss.clients.size > cfg.maxSpectators) {
    ws.close(1013, shuttingDown ? 'shutting down' : 'too many spectators, try again soon');
    return;
  }
  ws.alive = true;
  ws.on('pong', () => (ws.alive = true));
  ws.on('error', () => ws.terminate());
  ws.send(JSON.stringify({ type: 'hello', state: publicState(), snap: sim.snapshot() }));
});

// Drop connections that stopped answering pings.
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) {
      ws.terminate();
      continue;
    }
    ws.alive = false;
    ws.ping();
  }
}, 30_000);

// Fixed-step simulation, 10 Hz; snapshots to spectators at 5 Hz, events as they happen.
let frame = 0;
const ticker = setInterval(() => {
  sim.tick(0.1);
  for (const e of sim.drainEvents()) broadcast({ type: 'event', event: e });
  if (++frame % 2 === 0) broadcast({ type: 'snap', snap: sim.snapshot() });
  if (frame % 50 === 0) broadcast({ type: 'state', state: publicState() });
  if (frame % 600 === 0) keepWorld();
}, 100);

/**
 * Stop taking payments, let one that is settling finish (it may already be on
 * chain), save the world and the yield ledger, then close. A second signal exits at once.
 */
async function shutdown(signal) {
  if (shuttingDown) process.exit(1);
  shuttingDown = true;
  log(`${signal}: no new payments; ${inFlight ? 'waiting for the payment in flight' : 'nothing in flight'}`);
  const deadline = Date.now() + 100_000;
  while (inFlight && Date.now() < deadline) await new Promise((r) => setTimeout(r, 250));
  if (inFlight) log('gave up waiting for the payment in flight; check receipts against the chain');
  clearInterval(ticker);
  clearInterval(heartbeat);
  keepWorld();
  try {
    if (MODE === 'live') saveYield();
  } catch (e) {
    log('could not save yield.json:', e.message);
  }
  for (const ws of wss.clients) ws.close(1001, 'server restarting');
  wss.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

await refreshApr();
setInterval(refreshApr, 30 * 60_000);
if (MODE === 'live') {
  await refreshChain();
  setInterval(refreshChain, 30_000);
}
