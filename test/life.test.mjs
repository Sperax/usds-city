import test from 'node:test';
import assert from 'node:assert/strict';
import { CitySim } from '../shared/sim.js';
import { EMOTIONS, LIVES, SKILLS, TRADE, TRAITS, levelOf, pointsFor, stageOf } from '../shared/life.js';
import { AGENTS, SIM_SECONDS_PER_HOUR, STALLS, stallById } from '../shared/world.js';
import { emotionOf, lifeHtml } from '../src/life-html.js';

/** A world on simulated rails, with everyone at their best unless a test says otherwise. */
function world(opts = {}) {
  const sim = new CitySim({
    seed: 5,
    canPay: (a, price) => (a.balance >= price ? { ok: true } : { ok: false, reason: 'broke' }),
    pay: async (buyer, seller, svc) => {
      buyer.balance -= Number(svc.price);
      seller.balance += Number(svc.price);
      return { tx: null };
    },
    ...opts,
  });
  for (const a of sim.agents) {
    a.balance = 5;
    for (const n of Object.keys(a.needs)) a.needs[n] = 60;
    a.life.feelings = [];
    sim.life.refresh(a);
  }
  return sim;
}

async function run(sim, hours, dt = 0.25) {
  const events = [];
  for (let i = 0; i < (hours * SIM_SECONDS_PER_HOUR) / dt; i++) {
    sim.tick(dt);
    await null;
    await null;
    events.push(...sim.drainEvents());
  }
  return events;
}

test('every resident has traits, a trade and a goal that exist', () => {
  for (const a of AGENTS) {
    const l = LIVES[a.id];
    assert.ok(l, a.id);
    for (const t of l.traits) assert.ok(TRAITS[t], t);
    for (const s of Object.keys(l.skills)) assert.ok(SKILLS[s], s);
    for (const [type, need, skill] of l.goal.steps) {
      assert.ok(['served', 'level', 'saved', 'friends'].includes(type) && need > 0);
      if (type === 'level') assert.ok(SKILLS[skill]);
    }
  }
  for (const s of STALLS) assert.ok(SKILLS[TRADE[s.id]], s.id);
});

test('mood follows needs, and recovers when they do', () => {
  const sim = world();
  const mara = sim.byId.mara;
  assert.equal(mara.life.mood, 'fine');
  mara.needs.hunger = 8;
  sim.life.refresh(mara);
  assert.equal(mara.life.mood, 'uncomfortable');
  assert.match(mara.mood, /starving/);
  mara.needs.hunger = 80;
  sim.life.refresh(mara);
  assert.equal(mara.life.mood, 'fine');
});

test('feelings refresh instead of stacking, and wear off', () => {
  const sim = world();
  const sol = sim.byId.sol;
  sim.life.feel(sol, 'tip', 'confident', 'Got a tip', 2, 1);
  sim.life.feel(sol, 'tip', 'confident', 'Got a tip', 2, 1);
  assert.equal(sol.life.feelings.length, 1);
  assert.equal(sol.life.mood, 'confident');
  sim.simSeconds += SIM_SECONDS_PER_HOUR + 1;
  sim.life.refresh(sol);
  assert.equal(sol.life.mood, 'fine');
});

test('a calm resident takes bad news better', () => {
  const sim = world();
  sim.life.couldNotPay(sim.byId.kofi);
  sim.life.couldNotPay(sim.byId.theo);
  assert.ok(sim.byId.kofi.life.score > sim.byId.theo.life.score);
});

test('buying practises the seller, lifts the buyer and grants a matching want', () => {
  const sim = world();
  const { mara, theo } = sim.byId;
  theo.life.wants = [{ kind: 'buy', target: 'coffee', text: 'Have an espresso from Mara', need: 1, have: 0, until: 1e9 }];
  const before = mara.life.skills.brewing;
  sim.life.bought(theo, mara, stallById.coffee);
  assert.ok(mara.life.skills.brewing > before);
  assert.equal(mara.life.counts.served, 1);
  assert.equal(theo.life.wants.length, 0);
  assert.ok(theo.life.feelings.some((f) => f.key === 'bought:coffee'));
  assert.ok(sim.drainEvents().some((e) => e.type === 'life' && e.kind === 'want' && e.who === 'theo'));
});

test('visitors and the player can be served without an inner life', () => {
  const sim = world();
  const visitor = { id: 'v0', visitor: true, def: { name: 'Ava' }, needs: {} };
  sim.life.bought(visitor, sim.byId.lena, stallById.florist);
  sim.life.talked(visitor, sim.byId.lena, 3);
  sim.life.gave(sim.byId.lena, visitor, 'bouquet');
  assert.equal(sim.byId.lena.life.counts.served, 1);
  assert.equal(visitor.life, undefined);
});

test('friendships move through stages and say so once', () => {
  const sim = world();
  const { mara, sol } = sim.byId;
  for (let i = 0; i < 10; i++) sim.life.talked(mara, sol, 4);
  const news = sim.drainEvents().filter((e) => e.kind === 'bond');
  assert.equal(news[0].stage, 'friends');
  assert.ok(sim.life.friendsOf('mara').includes(sol));
  assert.equal(new Set(news.map((e) => e.stage)).size, news.length);
  assert.equal(stageOf(-100), 'rivals');
  assert.equal(stageOf(100), 'best friends');
});

test('skill levels rise with practice and stop at ten', () => {
  assert.equal(levelOf(0), 0);
  for (let l = 1; l <= 10; l++) {
    assert.equal(levelOf(pointsFor(l)), l);
    assert.equal(levelOf(pointsFor(l) - 1), l - 1);
  }
  assert.equal(levelOf(1e9), 10);
});

test('skill changes how good a service is, never what it costs', () => {
  const sim = world();
  const { mara } = sim.byId;
  mara.life.skills.brewing = 0;
  const poor = sim.life.quality(mara);
  mara.life.skills.brewing = pointsFor(10);
  assert.ok(sim.life.quality(mara) > poor);
  assert.ok(poor >= 0.85 && sim.life.quality(mara) <= 1.25);
  assert.equal(stallById.coffee.service.price, '0.05');
});

test('over a night people want things, get some of them, and stay solvent', async () => {
  const sim = world();
  const events = await run(sim, 12);
  const kinds = new Set(events.filter((e) => e.type === 'life').map((e) => e.kind));
  assert.ok(kinds.has('want'), [...kinds].join());
  assert.ok(sim.agents.filter((a) => a.life.counts.served > 0).length >= 5, 'most stalls had customers');
  for (const a of sim.agents) {
    assert.ok(EMOTIONS[a.life.mood]);
    assert.ok(a.life.wants.length > 0 && a.life.wants.length <= 3);
  }
  assert.ok(Math.abs(sim.agents.reduce((s, a) => s + a.balance, 0) - 40) < 1e-9, 'feelings never mint money');
});

test('someone too tired to stand sleeps on a bench, even with a line waiting', async () => {
  const sim = world();
  const { juno } = sim.byId;
  await run(sim, 0.2);
  juno.needs.energy = 1;
  const events = await run(sim, 1.2);
  assert.ok(events.some((e) => e.kind === 'nap' && e.who === 'juno'), juno.act);
  assert.ok(juno.needs.energy > 50);
});

test('friends who never meet drift apart, slowly', () => {
  const sim = world();
  sim.life.scores.set('juno|sol', 20.2);
  for (let h = 0; h < 11; h++) {
    sim.simSeconds += SIM_SECONDS_PER_HOUR;
    sim.life.fade();
  }
  assert.equal(sim.life.between('juno', 'sol'), 20.2);
  for (let h = 0; h < 3; h++) {
    sim.simSeconds += SIM_SECONDS_PER_HOUR;
    sim.life.fade();
  }
  assert.ok(sim.life.between('juno', 'sol') < 20);
  assert.ok(sim.drainEvents().some((e) => /Juno and Sol are drifting apart/.test(e.text)));
});

test('the same seed lives the same night', async () => {
  const [a, b] = [world(), world()];
  await run(a, 3);
  await run(b, 3);
  assert.deepEqual(a.save(), b.save());
});

test('a save brings everyone back as they were', async () => {
  const sim = world();
  await run(sim, 6);
  const save = JSON.parse(JSON.stringify(sim.save()));
  const again = world();
  assert.equal(again.load(save), true);
  assert.equal(again.hour.toFixed(1), sim.hour.toFixed(1));
  for (const a of sim.agents) {
    const b = again.byId[a.id];
    assert.deepEqual(b.life.wants.map((w) => w.text), a.life.wants.map((w) => w.text));
    assert.equal(b.life.stepsDone, a.life.stepsDone);
    assert.equal(again.life.level(b, TRADE[b.def.stall]), sim.life.level(a, TRADE[a.def.stall]));
  }
  assert.equal(Math.round(again.life.between('mara', 'theo')), Math.round(sim.life.between('mara', 'theo')));
});

test('a broken or hostile save is refused or clamped', async () => {
  const sim = world();
  for (const bad of [null, {}, { v: 2 }, { v: 1 }, { v: 1, simSeconds: 'x' }, { v: 1, simSeconds: -5 }]) assert.equal(sim.load(bad), false);
  assert.equal(sim.load({
    v: 1, simSeconds: 100,
    life: {
      scores: { 'mara|theo': 1e9, 'mara|nobody': 5, __proto__: 4 },
      residents: {
        mara: { needs: { hunger: -50, energy: 'x' }, skills: { brewing: 1e12, nope: 4 }, feelings: [{ emotion: 'constructor' }, 7, null], wants: [{ kind: 'mint', text: 'x', left: 5 }, null], stepsDone: 99, goalsDone: -3, counts: { served: NaN } },
        theo: 'what',
      },
    },
  }), true);
  const { mara } = sim.byId;
  assert.equal(sim.life.between('mara', 'theo'), 100);
  assert.equal(mara.needs.hunger, 0);
  assert.equal(sim.life.level(mara, 'brewing'), 10);
  assert.equal(mara.life.skills.nope, undefined);
  assert.equal(mara.life.feelings.length, 0);
  assert.equal(mara.life.wants.length, 0);
  assert.ok(mara.life.stepsDone < mara.life.goal.steps.length);
  await run(sim, 1);
});

test('the life panel escapes whatever a server sends', () => {
  const x = '<img src=x onerror=alert(1)>"\'';
  const html = lifeHtml({
    mood: x, score: x, traits: [x, 'constructor', 'kind'], feelings: [{ emotion: x, text: x, hoursLeft: x }], wants: [{ text: x, have: x, need: x }],
    goal: { title: x, steps: [{ text: x, have: x, need: 2, done: x }] }, skills: [{ id: x, level: x }, { id: 'baking', level: x, progress: x }], people: [{ id: x, score: x, stage: x }],
  }, (id) => id);
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('Kind') && html.includes('Baking'));
  assert.equal(emotionOf('constructor').label, 'Fine');
  for (const junk of [null, undefined, 7, 'x', {}, { feelings: 3, goal: 'x', skills: {} }]) assert.equal(typeof lifeHtml(junk), 'string');
  const sim = world();
  assert.ok(lifeHtml(sim.lifeOf('kofi'), (id) => id).includes('Become the master of the square'));
});
