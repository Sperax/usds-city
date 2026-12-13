import test from 'node:test';
import assert from 'node:assert/strict';
import { CitySim } from '../shared/sim.js';

test('residents buy from each other, free time fills the gaps, nobody wedges', async () => {
  let lastPay = -1e9, now = 0;
  const minGap = Number(process.env.GAP ?? 120);
  const sim = new CitySim({
    seed: 7,
    canPay: (a, price, phase) => (phase === 'counter' && now - lastPay < minGap ? { ok: false, reason: 'rail cooling down' } : a.balance >= price ? { ok: true } : { ok: false, reason: 'low balance' }),
    pay: async (buyer, seller, svc) => { lastPay = now; buyer.balance -= Number(svc.price); seller.balance += Number(svc.price); return { tx: 'sim', amount: svc.price }; },
  });
  for (const a of sim.agents) a.balance = 5;
  const counts = {}; const states = {}; let pays = 0, fails = 0;
  const dt = 0.25, hours = Number(process.env.HOURS ?? 2);
  for (let i = 0; i < (hours * 3600) / dt; i++) {
    now += dt; sim.tick(dt); await Promise.resolve(); await Promise.resolve();
    for (const e of sim.drainEvents()) { counts[e.type] = (counts[e.type] || 0) + 1; if (e.type === 'pay:ok') pays++; if (e.type === 'pay:fail') fails++; }
    if (i % 40 === 0) for (const a of sim.agents) states[a.state] = (states[a.state] || 0) + 1;
  }
  const total = sim.agents.reduce((s, a) => s + a.balance, 0);
  console.log({ counts, states, perHourReal: (pays / (hours)).toFixed(1), total: total.toFixed(2), needs: sim.agents.map(a => a.id + ':' + Object.values(a.needs).map(Math.round).join('/') + ' $' + a.balance.toFixed(2)) });
  assert.ok(pays > hours * 15, 'expected steady purchases');
  assert.equal(fails, 0);
  assert.ok(Math.abs(total - 40) < 1e-9, 'closed loop conserves USDs');
});
