// Boots the real world server in sim mode and talks to it like a spectator.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { CitySim } from '../shared/sim.js';
import { saveWorld } from '../server/world-state.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PORT = 18000 + Math.floor(Math.random() * 2000);
const BASE = `http://127.0.0.1:${PORT}`;

function start(extra = {}) {
  const env = { ...process.env, PORT: String(PORT), STATE_DIR: mkdtempSync(join(tmpdir(), 'usds-city-state-')), BRAIN_URL: 'off', VISITORS: '0', MAX_SPECTATORS: '2', ...extra };
  const child = spawn(process.execPath, ['server/index.mjs'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  child.output = () => out;
  return child;
}

async function waitUp(child, ms = 120_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (child.exitCode !== null) throw new Error(`server exited: ${child.output()}`);
    try {
      if ((await fetch(`${BASE}/health`)).ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`server did not start: ${child.output()}`);
}

const open = () =>
  new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    const first = new Promise((r) => ws.once('message', (m) => r(JSON.parse(m))));
    ws.once('open', () => resolve({ ws, first }));
    ws.once('error', reject);
  });
const closed = (ws) => new Promise((r) => ws.once('close', (code) => r(code)));

test('world server: state, spectators, limits and graceful shutdown', { timeout: 180_000 }, async () => {
  const child = start();
  try {
    await waitUp(child);
    const state = await (await fetch(`${BASE}/api/state`)).json();
    assert.equal(state.mode, 'sim');
    assert.equal(state.agents.length, 8);
    assert.equal(state.maxPaymentsPerDay, 720);

    const doc = await (await fetch(`${BASE}/openapi.json`)).json();
    assert.equal(doc.openapi, '3.1.0');
    assert.ok(doc.paths['/api/state'] && doc.paths['/api/receipts']);
    assert.ok(!Object.keys(doc.paths).some((p) => p.startsWith('/x402/')), 'no paid routes listed in sim mode');

    const a = await open();
    const hello = await a.first;
    assert.equal(hello.type, 'hello');
    assert.equal(hello.snap.agents.length, 8);

    // Spectators only listen: an oversized frame closes the connection (1009).
    const tooBig = closed(a.ws);
    a.ws.send('x'.repeat(10_000));
    assert.equal(await tooBig, 1009);

    // MAX_SPECTATORS=2: the third concurrent spectator is turned away (1013).
    const b = await open();
    const c = await open();
    const d = await open();
    assert.equal(await closed(d.ws), 1013);
    b.ws.close();
    c.ws.close();
  } finally {
    const exited = new Promise((r) => child.once('exit', (code) => r(code)));
    child.kill('SIGTERM');
    assert.equal(await exited, 0, child.output());
    assert.match(child.output(), /SIGTERM: no new payments/);
  }
});

test('world server: a restart carries on with the same lives and balances', { timeout: 240_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'usds-city-state-'));
  const file = join(dir, 'world-sim.json');
  const sim = new CitySim({ pay: async () => ({ tx: null }), canPay: () => ({ ok: true }), seed: 5 });
  sim.simSeconds = 500_000;
  sim.life.scores.set('mara|theo', 77);
  saveWorld(file, sim, { mara: 7_250_000_000_000_000_000n });

  const child = start({ STATE_DIR: dir, MAX_PAYMENTS_PER_DAY: '0' });
  try {
    await waitUp(child);
    const state = await (await fetch(`${BASE}/api/state`)).json();
    const mara = state.agents.find((a) => a.id === 'mara');
    assert.equal(Number(mara.balance), 7.25);
    assert.equal(Number(state.agents.find((a) => a.id === 'theo').balance), 5, 'no saved balance: the usual start');
    assert.ok(mara.life.people.find((p) => p.id === 'theo').score >= 70);
  } finally {
    const exited = new Promise((r) => child.once('exit', (code) => r(code)));
    child.kill('SIGTERM');
    assert.equal(await exited, 0, child.output());
  }
  assert.match(child.output(), /carrying on from the world saved at 20/);
  const after = JSON.parse(readFileSync(file, 'utf8'));
  assert.ok(after.sim.simSeconds >= 500_000, 'the clock went on, and shutdown saved it');
  assert.equal(after.balances.mara, '7250000000000000000');
});

test('world server: a bad limit refuses to start', { timeout: 60_000 }, async () => {
  const child = start({ PAY_MIN_INTERVAL_S: 'soon' });
  const code = await new Promise((r) => child.once('exit', r));
  assert.equal(code, 1);
  assert.match(child.output(), /PAY_MIN_INTERVAL_S/);
});
