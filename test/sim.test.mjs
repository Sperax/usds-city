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

test('visitors walk in, queue, pay on their own rail, and leave', async () => {
  let lastPay = -1e9, now = 0, spent = 0;
  const sim = new CitySim({
    seed: 11,
    canPay: (a, price, phase) => (phase === 'counter' && now - lastPay < 25 ? { ok: false, reason: 'rail cooling down' } : a.balance >= price ? { ok: true } : { ok: false, reason: 'low balance' }),
    pay: async (buyer, seller, svc) => { lastPay = now; buyer.balance -= Number(svc.price); seller.balance += Number(svc.price); return { tx: null }; },
    visitors: {
      count: 12,
      budget: () => 1,
      canPay: (v, price) => (v.balance >= price ? { ok: true } : { ok: false, reason: 'low balance' }),
      pay: async (v, seller, svc) => { v.balance -= Number(svc.price); seller.balance += Number(svc.price); spent += Number(svc.price); return { tx: null }; },
    },
  });
  for (const a of sim.agents) a.balance = 5;
  const seen = new Set();
  let residentPays = 0, visitorPays = 0, fails = 0, maxLine = 0;
  const dt = 0.25, hours = 1;
  for (let i = 0; i < (hours * 3600) / dt; i++) {
    now += dt; sim.tick(dt); await Promise.resolve(); await Promise.resolve();
    for (const e of sim.drainEvents()) {
      if (e.type === 'pay:ok') e.visitor ? visitorPays++ : residentPays++;
      if (e.type === 'pay:fail') fails++;
      if (e.visitor) seen.add(e.buyerName);
    }
    for (const l of Object.values(sim.lines)) maxLine = Math.max(maxLine, l.length);
    for (const v of sim.visitors) {
      if (v.active && v.state === 'queue') assert.ok(v.queueTime < 200, `${v.id} stuck in line`);
      if (v.active) assert.ok(v.balance >= -1e-9, `${v.id} overspent`);
    }
  }
  const spawned = sim.visitors.reduce((s, v) => s + v.gen, 0);
  const residents = sim.agents.reduce((s, a) => s + a.balance, 0);
  const snap = sim.snapshot();
  console.log({ residentPays, visitorPays, spawned, maxLine, names: seen.size, onScreen: snap.visitors.length, residents: residents.toFixed(2) });
  assert.equal(fails, 0);
  assert.ok(visitorPays > 60, 'visitors keep the stalls busy');
  assert.ok(residentPays > 15, 'residents still trade among themselves');
  assert.ok(spawned > 20, 'visitors come and go');
  assert.ok(maxLine <= 3, 'lines stay short');
  assert.ok(Math.abs(residents - (40 + spent)) < 1e-6, 'residents hold exactly their start plus what visitors spent');
  assert.ok(snap.visitors.every((v) => Number.isFinite(v.x) && Math.hypot(v.x, v.z) < 18.5));
});

test('no visitors unless the host gives them a rail', () => {
  const sim = new CitySim({ canPay: () => ({ ok: true }), pay: async () => ({}) });
  assert.equal(sim.visitors.length, 0);
  assert.equal('visitors' in sim.snapshot(), false);
});

test('converse hook: chats carry the lines, failures stay silent', async () => {
  let calls = 0;
  const sim = new CitySim({
    seed: 7,
    canPay: () => ({ ok: false, reason: 'test' }),
    pay: async () => ({}),
    converse: async (a, b, ctx) => {
      calls++;
      if (calls === 1) throw new Error('model down');
      assert.ok(ctx.place && Number.isFinite(ctx.hour) && ctx.needs[a.id]);
      return { lines: [{ speaker: a.id, text: 'Busy night.' }, { speaker: b.id, text: 'Always is.', emote: 'nod' }] };
    },
  });
  const [a, b, c, d] = sim.agents;
  const talks = [];
  const run = async (n) => {
    for (let i = 0; i < n; i++) {
      sim.tick(0.25); await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
      for (const e of sim.drainEvents()) if (e.type === 'talk') talks.push(e);
    }
  };
  sim.chat(a, b); // the model fails: silent chat
  await run(4);
  assert.equal(talks.length, 0);
  sim.chat(c, d);
  await run(4);
  assert.equal(calls, 2);
  assert.equal(talks.length, 1);
  assert.deepEqual([talks[0].a, talks[0].b], [c.id, d.id]);
  assert.equal(talks[0].lines[1].emote, 'nod');
  assert.ok(d.timer >= 3, "the chat lasts long enough to say the lines");
  assert.equal(d.script.steps.length, 2);
});

test('converse hook: a reply for a visitor whose slot changed hands is dropped', async () => {
  const pending = [];
  const sim = new CitySim({
    seed: 11,
    canPay: () => ({ ok: false, reason: 'test' }),
    pay: async () => ({}),
    visitors: { count: 1, budget: () => 1, canPay: () => ({ ok: false, reason: 'test' }), pay: async () => ({}) },
    // Hold every reply until the test releases it, like a slow model.
    converse: (a, b) => new Promise((resolve) => pending.push(() => resolve({ lines: [{ speaker: a.id, text: `Hi ${b.def.name}` }] }))),
  });
  const [r] = sim.agents;
  const v = sim.visitors[0];
  sim.spawnVisitor(v, true);
  const first = v.def.name;
  const talks = [];
  const settle = async () => {
    for (let i = 0; i < 4; i++) await Promise.resolve();
    for (const e of sim.drainEvents()) if (e.type === 'talk') talks.push(e);
  };
  sim.chat(r, v);
  await settle();
  assert.equal(pending.length, 1);
  // The visitor leaves; someone new takes the slot and talks to the same resident.
  sim.spawnVisitor(v, true);
  sim.chat(r, v);
  await settle();
  assert.equal(pending.length, 2);
  pending[0]();
  await settle();
  assert.equal(talks.length, 0, `the reply meant for ${first} is not said to ${v.def.name}`);
  pending[1]();
  await settle();
  assert.equal(talks.length, 1);
  assert.equal(talks[0].lines[0].text, `Hi ${v.def.name}`);
});

test('the player walks in, buys, and gives orders that respect the rails', async () => {
  let now = 0;
  const wallet = { canPay: (p, price) => (p.balance >= price ? { ok: true } : { ok: false, reason: 'empty' }), pay: async (p, seller, svc) => { p.balance -= Number(svc.price); seller.balance += Number(svc.price); return { tx: null }; } };
  const sim = new CitySim({
    seed: 3,
    tips: true,
    canPay: (a, price) => (a.balance >= price ? { ok: true } : { ok: false, reason: 'low' }),
    pay: wallet.pay,
    visitors: { count: 4, budget: () => 1, ...wallet },
  });
  for (const a of sim.agents) a.balance = 5;
  const events = [];
  const run = async (secs) => { for (let i = 0; i < secs * 4; i++) { now += 0.25; sim.tick(0.25); await Promise.resolve(); await Promise.resolve(); events.push(...sim.drainEvents()); } };
  assert.equal(sim.command('mara', 'come').ok, false, 'no orders before stepping in');
  sim.setPlayer({ x: 0, z: 4, name: 'Tester', balance: 2 }, wallet);
  assert.ok(sim.people.includes(sim.player));

  // Follow: Mara keeps up as the player walks.
  await run(1);
  const mara = sim.byId.mara;
  const r = sim.command('mara', 'follow');
  assert.ok(r.ok || /paying|serving|served/.test(r.reason), r.reason);
  if (r.ok) {
    for (let i = 0; i < 40; i++) { sim.setPlayer({ x: -2 + i * 0.1, z: 4 }); await run(0.5); }
    assert.ok(Math.hypot(mara.x - sim.player.x, mara.z - sim.player.z) < 3, 'follower kept up');
  }

  // Buying: walk to the espresso cart once Mara is back at work.
  sim.command('mara', 'work');
  await run(40);
  const sp = (await import('../shared/world.js')).servicePoint((await import('../shared/world.js')).stallById.coffee);
  sim.setPlayer({ x: sp.x, z: sp.z });
  let bought = { ok: false };
  for (let i = 0; i < 60 && !bought.ok; i++) { bought = sim.playerBuy('coffee'); if (!bought.ok) await run(1); }
  assert.ok(bought.ok, bought.reason);
  await run(5);
  assert.ok(events.some((e) => e.type === 'pay:ok' && e.buyer === 'you' && e.player));
  assert.ok(Math.abs(sim.player.balance - 1.95) < 1e-9);

  // Orders that would overspend are refused; bad orders explain themselves.
  assert.equal(sim.command('theo', 'buy', 'bakery').ok, false);
  assert.equal(sim.command('nobody', 'come').ok, false);
  const treat = sim.command('kofi', 'treat', 'fruit');
  assert.ok(treat.ok || treat.reason);
  await run(90);
  if (treat.ok) assert.ok(events.some((e) => e.type === 'treat' && e.to === 'you'), 'Kofi brought the fruit over');
  assert.ok(events.some((e) => e.type === 'command'));
  assert.equal(events.filter((e) => e.type === 'pay:fail').length, 0);
  sim.setPlayer(null);
  assert.equal(sim.player, null);
});
