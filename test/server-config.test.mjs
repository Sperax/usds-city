import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../server/config.mjs';
import { loadReceipts } from '../server/receipts.mjs';

test('defaults are the documented safe limits', () => {
  const c = loadConfig({}, '/srv');
  assert.equal(c.mode, 'sim');
  assert.equal(c.payMinIntervalS, 120);
  assert.equal(c.maxPaymentsPerDay, 720);
  assert.equal(c.maxPrice, '0.10');
  assert.equal(c.minFacilitatorWei, 400000000000000n);
  assert.equal(c.stateDir, join('/srv', 'state'));
  assert.deepEqual(c.rpcUrls, ['https://arb1.arbitrum.io/rpc']);
});

test('a limit that does not parse stops the server instead of switching off', () => {
  // Regression: Number('720/day') is NaN and every comparison with NaN is false,
  // so these used to disable the daily cap and the rate limit silently.
  for (const env of [
    { MAX_PAYMENTS_PER_DAY: '720/day' },
    { PAY_MIN_INTERVAL_S: '2 min' },
    { PAY_MIN_INTERVAL_S: '-5' },
    { MAX_PAYMENTS_PER_DAY: '1.5' },
    { MAX_PRICE: 'abc' },
    { MAX_PRICE: '0' },
    { MIN_FACILITATOR_ETH: 'lots' },
    { PORT: '99999' },
    { VISITORS: '100' },
  ]) {
    assert.throws(() => loadConfig(env), /Invalid configuration/, JSON.stringify(env));
  }
});

test('an unknown WORLD_MODE is rejected, not quietly treated as sim', () => {
  assert.throws(() => loadConfig({ WORLD_MODE: 'prod' }), /WORLD_MODE/);
  assert.equal(loadConfig({ WORLD_MODE: 'LIVE' }).mode, 'live');
});

test('every problem is reported at once', () => {
  assert.throws(() => loadConfig({ PORT: 'x', MAX_PRICE: 'y', ARBITRUM_RPC_URL: 'ftp://nope' }), (e) => {
    return /PORT/.test(e.message) && /MAX_PRICE/.test(e.message) && /ARBITRUM_RPC_URL/.test(e.message);
  });
});

test('addresses and URLs are checked', () => {
  assert.throws(() => loadConfig({ FACILITATOR_ADDRESS: '0x123' }), /FACILITATOR_ADDRESS/);
  assert.equal(loadConfig({ FACILITATOR_ADDRESS: '0x402BB1A2B614E4FBa1a19b270fb8183FA7E18402' }).facilitatorAddress, '0x402BB1A2B614E4FBa1a19b270fb8183FA7E18402');
  assert.deepEqual(loadConfig({ ARBITRUM_RPC_URL: 'https://a.example, https://b.example' }).rpcUrls, ['https://a.example', 'https://b.example']);
});

test('visitors are forced off in live mode', () => {
  assert.equal(loadConfig({ WORLD_MODE: 'live', VISITORS: '10' }).visitors, 0);
  assert.equal(loadConfig({ VISITORS: '3' }).visitors, 3);
});

test('receipts: a corrupt line is skipped, not fatal', () => {
  const dir = mkdtempSync(join(tmpdir(), 'usds-city-'));
  const file = join(dir, 'receipts.ndjson');
  writeFileSync(file, [
    JSON.stringify({ ok: true, at: '2026-12-14T01:00:00Z' }),
    '{"ok":true,"at":"2026-12-14T0', // half-written when the disk filled
    'null',
    JSON.stringify({ ok: false, at: '2026-12-14T02:00:00Z' }),
    '',
  ].join('\n'));
  const r = loadReceipts(file, { today: '2026-12-14' });
  assert.equal(r.skipped, 2);
  assert.equal(r.recent.length, 2);
  assert.equal(r.okToday, 1);
});

test("receipts: today's count covers the whole file, not just the kept tail", () => {
  // Regression: the count was rebuilt from the last 200 receipts, so a restart
  // after 500 payments in a day let the world go past MAX_PAYMENTS_PER_DAY.
  const dir = mkdtempSync(join(tmpdir(), 'usds-city-'));
  const file = join(dir, 'receipts.ndjson');
  const lines = [];
  for (let i = 0; i < 500; i++) lines.push(JSON.stringify({ ok: true, at: `2026-12-14T03:${String(i % 60).padStart(2, '0')}:00Z` }));
  lines.push(JSON.stringify({ ok: true, at: '2026-12-13T23:59:00Z' }));
  lines.push(JSON.stringify({ ok: true, visitor: true, at: '2026-12-14T04:00:00Z' }));
  writeFileSync(file, `${lines.join('\n')}\n`);
  const r = loadReceipts(file, { today: '2026-12-14' });
  assert.equal(r.okToday, 500);
  assert.equal(r.recent.length, 200);
});

test("receipts: only the current mode and network count toward today's cap", () => {
  // One state dir reused across modes used to add sim payments to the live cap.
  const dir = mkdtempSync(join(tmpdir(), 'usds-city-'));
  const file = join(dir, 'receipts.ndjson');
  const at = '2026-12-14T05:00:00Z';
  writeFileSync(file, [
    { ok: true, at, mode: 'sim', network: 'simulated' },
    { ok: true, at, mode: 'sim', network: 'simulated' },
    { ok: true, at, mode: 'live', network: 'eip155:421614' },
    { ok: true, at, mode: 'live', network: 'eip155:42161' },
    { ok: true, at }, // written before receipts had mode/network: still counts
  ].map((r) => JSON.stringify(r)).join('\n'));
  const day = { today: '2026-12-14' };
  assert.equal(loadReceipts(file, { ...day, mode: 'sim', network: 'simulated' }).okToday, 3);
  assert.equal(loadReceipts(file, { ...day, mode: 'live', network: 'eip155:42161' }).okToday, 2);
  assert.equal(loadReceipts(file, { ...day, mode: 'live', network: 'eip155:421614' }).okToday, 2);
  assert.equal(loadReceipts(file, day).okToday, 5);
});

test('receipts: a missing file is an empty log', () => {
  assert.deepEqual(loadReceipts('/nonexistent/receipts.ndjson'), { recent: [], okToday: 0, skipped: 0 });
});
