// The HUD's countdown maths and keyboard mapping.
import test from 'node:test';
import assert from 'node:assert/strict';
import { closerSlot, neighbour, railText, residentStep, slotAfter } from '../src/hud.js';

test('the slot opens one interval after the last payment started', () => {
  assert.equal(slotAfter(1000, 120), 121_000);
  assert.equal(slotAfter(1000, 0), 1000);
  // ?server= can name any server, so a nonsense interval must not break the rail.
  for (const bad of [undefined, null, 'soon', NaN, -5]) assert.equal(slotAfter(1000, bad), 1000);
});

test('the rail counts down each second and then reads open', () => {
  const at = 40_000;
  assert.equal(railText(null, at, 3_000), 'next payment slot in 37s');
  assert.equal(railText(null, at, 3_999), 'next payment slot in 37s');
  assert.equal(railText(null, at, 4_000), 'next payment slot in 36s');
  assert.equal(railText(null, at, 39_999), 'next payment slot in 1s');
  assert.equal(railText(null, at, 40_000), 'open');
  assert.equal(railText(null, null, 0), 'open');
  // The server's own text is replaced by the local count, not shown stale.
  assert.equal(railText('next payment slot in 37s', at, 10_000), 'next payment slot in 30s');
});

test('any other reason from the governor is shown as it is', () => {
  for (const why of ['payments paused', 'daily payment cap reached', 'facilitator low on gas', 'another payment is settling', 'server is shutting down']) {
    assert.equal(railText(why, 99_000, 0), why);
  }
});

test('a state message never pushes the countdown back up', () => {
  // The slot opens at 40 s. The server rounds up what is left, every 5 s.
  let slot = null;
  let last = Infinity;
  for (let now = 3_100; now < 40_000; now += 100) {
    if ((now - 3_100) % 5_000 === 0) slot = closerSlot(slot, now + Math.ceil((40_000 - now) / 1000) * 1000 + (now % 400));
    const left = Number(/(\d+)s$/.exec(railText(null, slot, now))[1]);
    assert.ok(left <= last, `${left} after ${last} at ${now}`);
    last = left;
  }
  assert.equal(closerSlot(40_000, 160_000), 160_000, 'the slot after the next payment replaces it');
  assert.equal(closerSlot(40_000, 39_500), 39_500, 'an earlier estimate is a better one');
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
