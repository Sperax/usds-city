import test from 'node:test';
import assert from 'node:assert/strict';
import { ERRANDS, Errands, PER_DAY, dayOf, errandsFor } from '../src/errands.js';

const memory = () => {
  let v;
  return { get: () => v, set: (x) => (v = JSON.parse(JSON.stringify(x))) };
};
const buy = (stall) => ({ type: 'pay:ok', buyer: 'you', stall, service: 'x' });
const cmd = (cmd, who) => ({ type: 'command', cmd, who });

test('errands: same five for everyone on a day, valid and varied across days', () => {
  const a = errandsFor('2026-12-14').map((x) => x.id);
  assert.deepEqual(a, errandsFor('2026-12-14').map((x) => x.id));
  assert.equal(a.length, PER_DAY);
  assert.equal(new Set(a).size, PER_DAY);
  const days = Array.from({ length: 60 }, (_, i) => dayOf(new Date(Date.UTC(2027, 0, 1 + i))));
  const seen = new Set(days.flatMap((d) => errandsFor(d).map((x) => x.id)));
  assert.equal(seen.size, ERRANDS.length, 'every errand comes up within two months');
  const purchases = new Set(['espresso', 'croissant', 'trim', 'bouquet', 'three-stalls']);
  for (const d of days) assert.ok(errandsFor(d).filter((x) => purchases.has(x.id)).length <= 2, d);
});

test('errands: progress counts distinct keys, finishes once, and survives a reload', () => {
  // Find a day that has the three-stall and dance errands, to exercise counting.
  let day;
  for (let i = 0; i < 400 && !day; i++) {
    const d = dayOf(new Date(Date.UTC(2027, 0, 1 + i)));
    const ids = errandsFor(d).map((x) => x.id);
    if (ids.includes('three-stalls') && ids.includes('dance')) day = d;
  }
  assert.ok(day);
  const store = memory();
  const e = new Errands({ day, store });
  assert.deepEqual(e.record(buy('coffee')).filter((x) => x.id === 'three-stalls'), []);
  e.record(buy('coffee'));
  assert.equal(e.rows().find((r) => r.id === 'three-stalls').have, 1, 'the same stall twice counts once');
  e.record({ type: 'pay:ok', buyer: 'you', stall: 'busker', service: 'tip' });
  assert.equal(e.rows().find((r) => r.id === 'three-stalls').have, 1, 'tips are not purchases');
  e.record({ type: 'pay:ok', buyer: 'mara', stall: 'fruit', service: 'x' });
  assert.equal(e.rows().find((r) => r.id === 'three-stalls').have, 1, 'other people’s purchases do not count');
  e.record(buy('fruit'));
  const fin = e.record(buy('dj'));
  assert.deepEqual(fin.map((x) => x.id), ['three-stalls']);
  assert.deepEqual(e.record(buy('chess')).filter((x) => x.id === 'three-stalls'), [], 'finishes only once');
  e.record(cmd('dance', 'mara'));
  e.record(cmd('dance', 'mara'));
  e.record(cmd('dance', 'v3'));
  assert.equal(e.done('dance'), false);
  const reload = new Errands({ day, store });
  assert.equal(reload.done('three-stalls'), true);
  assert.equal(reload.rows().find((r) => r.id === 'dance').have, 2);
  assert.deepEqual(reload.record(cmd('dance', 'kofi')).map((x) => x.id), ['dance']);
  // A new day starts fresh.
  assert.equal(new Errands({ day: '2031-01-01', store }).count, 0);
});

test('errands: a broken or missing store never throws', () => {
  const broken = { get: () => { throw new Error('denied'); }, set: () => { throw new Error('denied'); } };
  const e = new Errands({ day: '2026-12-14', store: broken });
  for (const x of e.list) for (let i = 0; i < x.need; i++) e.record(x.id === 'treat' ? { type: 'treat', to: 'you' } : { type: 'noop' });
  assert.equal(new Errands({ day: '2026-12-14', store: { get: () => ({ day: '2026-12-14', progress: 'junk' }), set() {} } }).count, 0);
  assert.equal(new Errands({ day: '2026-12-14' }).count, 0);
  e.record(null);
  e.record(undefined);
});

test('errands: all five can be finished from the events play mode produces', () => {
  for (let i = 0; i < 30; i++) {
    const day = dayOf(new Date(Date.UTC(2027, 5, 1 + i)));
    const e = new Errands({ day });
    const stalls = { espresso: 'coffee', croissant: 'bakery', trim: 'barber', bouquet: 'florist' };
    const people = ['mara', 'theo', 'ines', 'kofi'];
    for (const x of e.list) {
      if (stalls[x.id]) e.record(buy(stalls[x.id]));
      else if (x.id === 'three-stalls') ['fruit', 'chess', 'dj'].forEach((s) => e.record(buy(s)));
      else if (x.id === 'treat') e.record({ type: 'treat', to: 'you' });
      else {
        const c = { dance: 'dance', fire: 'fire', parade: 'follow', tip: 'tip', introduce: 'chat', 'errand-boy': 'buy', wave: 'wave' }[x.id];
        people.slice(0, x.need).forEach((p) => e.record(cmd(c, p)));
      }
    }
    assert.ok(e.complete, `${day}: ${JSON.stringify(e.rows())}`);
  }
});
