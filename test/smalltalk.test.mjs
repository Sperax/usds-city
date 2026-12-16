// The scripted fallback conversations, over many seeds and every topic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { smallreply, smalltalk } from '../shared/smalltalk.js';
import { AGENTS } from '../shared/world.js';

/** A small seeded generator (mulberry32). */
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const content = { energy: 80, hunger: 80, fun: 80, social: 80, style: 80 };
const person = (id, name, role, extra = {}) => ({ id, name, role, needs: content, balance: 4, ...extra });
const theo = person('theo', 'Theo', 'Baker');
/** What Mara needs, and the topic that should come of it. */
const TOPICS = {
  food: { needs: { ...content, hunger: 10 } },
  'being tired': { needs: { ...content, energy: 10 } },
  'the music': { needs: { ...content, fun: 10 } },
  'catching up': { needs: { ...content, social: 10 } },
  haircuts: { needs: { ...content, style: 10 } },
  money: { balance: 0.1 },
  'the square tonight': {},
};
const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1);

/** Every topic, on good and bad terms, for every seed. */
function* talks() {
  for (const [topic, state] of Object.entries(TOPICS)) {
    for (const affinity of [-40, 0, 40]) {
      const req = { a: person('mara', 'Mara', 'Barista', state), b: theo, affinity, nearby: ['Mara', 'Juno', 'Theo'] };
      for (const seed of SEEDS) yield { topic, affinity, req, seed, talk: smalltalk(req, seeded(seed)) };
    }
  }
}

const assertText = (text, where) => {
  assert.equal(typeof text, 'string', where);
  assert.ok(text.trim(), `${where}: not empty`);
  assert.doesNotMatch(text, /[{}]|undefined|null|NaN/, `${where}: every placeholder is filled`);
};

test('the worst need decides the topic', () => {
  for (const { topic, seed, talk } of talks()) assert.equal(talk.topic, topic, `seed ${seed}`);
});

test('every line and intent belongs to one of the two people talking', () => {
  for (const { topic, seed, talk } of talks()) {
    const where = `${topic}, seed ${seed}`;
    assert.ok(talk.lines.length >= 3, where);
    for (const l of talk.lines) assert.ok(['mara', 'theo'].includes(l.speaker), `${where}: ${l.speaker}`);
    assert.equal(talk.lines[0].speaker, 'mara', `${where}: whoever starts speaks first`);
    assert.equal(new Set(talk.lines.map((l) => l.speaker)).size, 2, `${where}: both speak`);
    for (const i of talk.intents) {
      assert.ok(['mara', 'theo'].includes(i.who), where);
      if (i.target) assert.ok(['mara', 'theo'].includes(i.target) && i.target !== i.who, where);
    }
    assert.deepEqual(Object.keys(talk.thoughts).sort(), ['mara', 'theo'], where);
  }
});

test('nothing said or thought is empty', () => {
  for (const { topic, seed, talk } of talks()) {
    const where = `${topic}, seed ${seed}`;
    for (const l of talk.lines) {
      assertText(l.text, where);
      assertText(l.emote, where);
    }
    for (const t of Object.values(talk.thoughts)) assertText(t, where);
  }
});

test('the same seed gives the same talk, and seeds differ', () => {
  const seen = new Set();
  for (const { req, seed, talk } of talks()) {
    assert.deepEqual(smalltalk(req, seeded(seed)), talk, `seed ${seed}`);
    seen.add(JSON.stringify(talk.lines));
  }
  assert.ok(seen.size > 50, `${seen.size} different conversations`);
});

test('people on bad terms part coolly and never treat each other', () => {
  for (const { affinity, seed, talk } of talks()) {
    if (affinity >= 0) continue;
    assert.ok(talk.affinity < 0, `seed ${seed}`);
    assert.ok(!talk.intents.some((i) => i.do === 'treat'), `seed ${seed}`);
  }
});

test('copes with people it knows nearly nothing about', () => {
  for (const seed of SEEDS) {
    const { lines } = smalltalk({ a: { id: 'v1', name: 'Ada' }, b: { id: 'v2', name: 'Bo' } }, seeded(seed));
    for (const l of lines) assertText(l.text, `seed ${seed}`);
  }
});

test('smallreply: every resident always has an answer, the same one for the same seed', () => {
  const said = ['hello', 'how are you', 'who are you?', 'I need a coffee', 'any croissants', 'play a song', 'what is x402', 'should I invest', 'thanks', 'bye', 'really?', 'the fountain', 'shut up', ''];
  for (const a of AGENTS) {
    for (const s of said) {
      for (const opts of [{}, { blocked: true }]) {
        for (const seed of SEEDS.slice(0, 20)) {
          const req = { to: { id: a.id, name: a.name, role: a.role }, said: s };
          const r = smallreply(req, seeded(seed), opts);
          const where = `${a.id}, "${s}", seed ${seed}`;
          assertText(r.text, where);
          assertText(r.emote, where);
          assertText(r.thought, where);
          assert.deepEqual(smallreply(req, seeded(seed), opts), r, where);
        }
      }
    }
  }
});
