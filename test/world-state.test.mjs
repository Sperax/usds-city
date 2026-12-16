// The world server's save file: whole or absent, never mixed between modes, never in the way of a start.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CitySim } from '../shared/sim.js';
import { loadWorld, saveWorld, worldFile } from '../server/world-state.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'usds-city-world-'));
const city = () => new CitySim({ pay: async () => ({ tx: null }), canPay: () => ({ ok: true }), seed: 3 });

test('each mode and network keeps its own world', () => {
  const files = [{ mode: 'sim', networkId: 'arbitrum' }, { mode: 'live', networkId: 'arbitrum' }, { mode: 'live', networkId: 'arbitrum-sepolia' }].map((o) => worldFile('s', o));
  assert.equal(new Set(files).size, 3);
  assert.equal(worldFile('s', { mode: 'sim', networkId: 'arbitrum-sepolia' }), files[0], 'a simulation has no network');
});

test('a save comes back as it was, and leaves no temporary file', () => {
  const dir = tmp();
  const file = join(dir, 'world-sim.json');
  const a = city();
  for (let i = 0; i < 3000; i++) a.tick(0.1);
  saveWorld(file, a, { mara: 123n, theo: 0n });
  assert.deepEqual(readdirSync(dir), ['world-sim.json']);

  const b = city();
  const got = loadWorld(file, b);
  assert.equal(got.resumed, true);
  assert.deepEqual(got.balances, { mara: 123n, theo: 0n });
  assert.equal(b.save().simSeconds, a.save().simSeconds);
  assert.deepEqual(b.save().life.scores, a.save().life.scores);
  assert.deepEqual(b.save().life.residents.mara.skills, a.save().life.residents.mara.skills);
});

test('without balances, none are written: that is how a live world is saved', () => {
  const file = join(tmp(), 'world-live-arbitrum.json');
  saveWorld(file, city());
  assert.equal('balances' in JSON.parse(readFileSync(file, 'utf8')), false);
  assert.deepEqual(loadWorld(file, city()).balances, {});
});

test('nothing saved yet is a fresh start, not a problem', () => {
  assert.deepEqual(loadWorld(join(tmp(), 'none.json'), city()), { resumed: false, balances: {} });
});

test('a file that is not a saved world is moved aside and the city starts afresh', () => {
  for (const text of ['', '{"sim":{"v":1', 'null', '[]', '{"sim":{"v":99}}']) {
    const file = join(tmp(), 'world-sim.json');
    writeFileSync(file, text);
    const got = loadWorld(file, city());
    assert.equal(got.resumed, false, text);
    assert.match(got.problem, /moved to/);
    assert.equal(existsSync(file), false);
    assert.equal(readFileSync(`${file}.bad`, 'utf8'), text);
  }
});

test('balances that are not whole atomic amounts are ignored', () => {
  const file = join(tmp(), 'world-sim.json');
  writeFileSync(file, JSON.stringify({ sim: city().save(), balances: { mara: '-5', theo: '1.5', gus: 7, ok: '42', big: '9'.repeat(40) } }));
  assert.deepEqual(loadWorld(file, city()).balances, { ok: 42n });
});

test('a write that fails leaves the last save whole', () => {
  const file = join(tmp(), 'world-sim.json');
  const sim = city();
  saveWorld(file, sim, { mara: 1n });
  const before = readFileSync(file, 'utf8');
  mkdirSync(`${file}.tmp`); // the temporary file can't be written
  assert.throws(() => saveWorld(file, sim, { mara: 2n }));
  assert.equal(readFileSync(file, 'utf8'), before);
});
