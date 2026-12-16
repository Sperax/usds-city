// The HUD's countdown maths and keyboard mapping.
import test from 'node:test';
import assert from 'node:assert/strict';
import { neighbour, RailClock, residentStep, slotAfter } from '../src/hud.js';

test('the slot opens one interval after the last payment started', () => {
  assert.equal(slotAfter(1000, 120), 121_000);
  assert.equal(slotAfter(1000, 0), 1000);
  // ?server= can name any server, so a nonsense interval must not break the rail.
  for (const bad of [undefined, null, 'soon', NaN, -5]) assert.equal(slotAfter(1000, bad), 1000);
});

const slot = (n) => ({ governor: `next payment slot in ${n}s`, payIntervalS: 120 });

test('the rail counts down each second and then reads open', () => {
  const rail = new RailClock();
  assert.equal(rail.text(0), 'open');
  rail.state(slot(37), 3_000);
  assert.equal(rail.text(3_000), 'next payment slot in 37s');
  assert.equal(rail.text(4_000), 'next payment slot in 36s');
  assert.equal(rail.text(39_999), 'next payment slot in 1s');
  assert.equal(rail.text(40_000), 'open');
});

test('any other reason from the governor is shown as it is', () => {
  for (const governor of ['payments paused', 'daily payment cap reached', 'facilitator low on gas', 'another payment is settling', 'server is shutting down']) {
    const rail = new RailClock();
    rail.state(slot(60), 0);
    rail.state({ governor, payIntervalS: 120 }, 100);
    assert.equal(rail.text(200), governor);
  }
});

test('a payment starts the countdown, whoever else is shopping', () => {
  const rail = new RailClock();
  rail.state({ governor: null, payIntervalS: 25 }, 0);
  rail.event({ type: 'pay:start', visitor: true }, 500);
  rail.event({ type: 'pay:start', player: true }, 600);
  assert.equal(rail.text(700), 'open', 'visitors and the player have their own rail');
  rail.event({ type: 'pay:start' }, 1_000);
  assert.equal(rail.text(1_000), 'another payment is settling');
  rail.event({ type: 'pay:ok' }, 3_000);
  assert.equal(rail.text(3_000), 'next payment slot in 23s', 'the interval runs from the start of the payment');

  const late = new RailClock();
  late.state({ governor: 'another payment is settling', payIntervalS: 25 }, 0);
  late.event({ type: 'pay:ok', ms: 4_000 }, 1_000);
  assert.equal(late.text(1_000), 'next payment slot in 21s', 'the receipt dates a start nobody here saw');

  const capped = new RailClock();
  capped.state({ governor: 'payments paused', payIntervalS: 25 }, 0);
  capped.event({ type: 'pay:ok', ms: 4_000 }, 1_000);
  assert.equal(capped.text(1_000), 'payments paused', 'a late receipt does not hide a stop');
});

test('a state message never pushes the countdown back up', () => {
  // The slot opens at 40 s. The server rounds up what is left, every 5 s, and messages arrive late.
  const rail = new RailClock();
  let last = Infinity;
  for (let now = 3_100; now < 40_000; now += 100) {
    if ((now - 3_100) % 5_000 === 0) rail.state(slot(Math.ceil((40_000 - now + (now % 400)) / 1000)), now);
    const left = Number(/(\d+)s$/.exec(rail.text(now))[1]);
    assert.ok(left <= last, `${left} after ${last} at ${now}`);
    last = left;
  }
});

test('pausing or changing the speed moves the slot, however briefly', () => {
  // Regression: the old slot was kept when the new one was under 1.5 s later,
  // so after a short pause the rail read open before payments could start.
  const rail = new RailClock();
  rail.state(slot(10), 0);
  rail.state({ governor: 'paused', payIntervalS: 120 }, 4_000);
  assert.equal(rail.text(4_500), 'paused');
  rail.state(slot(6), 5_000);
  assert.equal(rail.text(5_000), 'next payment slot in 6s');
  assert.equal(rail.text(10_500), 'next payment slot in 1s');

  const slower = new RailClock();
  slower.state({ governor: 'next payment slot in 1s', payIntervalS: 60 }, 0);
  slower.state({ governor: 'next payment slot in 2s', payIntervalS: 120 }, 0);
  assert.equal(slower.text(0), 'next payment slot in 2s');

  // Paused while a payment settles: the first countdown after that is the one to trust.
  const settling = new RailClock();
  settling.state({ governor: null, payIntervalS: 25 }, 0);
  settling.event({ type: 'pay:start' }, 0);
  settling.state({ governor: 'paused', payIntervalS: 25 }, 500);
  settling.event({ type: 'pay:ok' }, 1_000);
  settling.state({ governor: 'next payment slot in 25s', payIntervalS: 25 }, 1_500);
  assert.equal(settling.text(1_500), 'next payment slot in 25s');
});

test('a clock that lags behind is believed once the known slot has passed', () => {
  const rail = new RailClock();
  rail.state(slot(5), 0);
  rail.state(slot(1), 5_000);
  assert.equal(rail.text(5_000), 'next payment slot in 1s');
});

const key = (k, mods = {}) => ({ key: k, ctrlKey: false, altKey: false, metaKey: false, ...mods });

test('[ ] and k j step through the residents, shortcuts do not', () => {
  assert.equal(residentStep(key('[')), -1);
  assert.equal(residentStep(key(']')), 1);
  assert.equal(residentStep(key('k')), -1);
  assert.equal(residentStep(key('j')), 1);
  assert.equal(residentStep(key('J')), 1);
  assert.equal(residentStep(key(']', { altKey: true })), 1, 'Option on a Mac');
  assert.equal(residentStep(key(']', { altKey: true, ctrlKey: true })), 1, 'AltGr on Windows');
  for (const e of [key('[', { metaKey: true }), key(']', { ctrlKey: true }), key('j', { ctrlKey: true }), key('k', { altKey: true }), key('a'), key('Escape'), key('ArrowDown'), key('constructor')]) assert.equal(residentStep(e), 0, e.key);
});

test('stepping wraps round and starts from either end', () => {
  const ids = ['mara', 'theo', 'ines'];
  assert.equal(neighbour(ids, 'mara', 1), 'theo');
  assert.equal(neighbour(ids, 'ines', 1), 'mara');
  assert.equal(neighbour(ids, 'mara', -1), 'ines');
  assert.equal(neighbour(ids, null, 1), 'mara');
  assert.equal(neighbour(ids, null, -1), 'ines');
  assert.equal(neighbour(ids, 'v3', 1), 'mara', 'a visitor is not on the roster');
  assert.equal(neighbour([], null, 1), null);
});
