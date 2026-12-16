// npm run doctor: each check passes on a good setup, and a failure comes with a fix.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkConfig, checkFacilitator, checkKeys, checkModules, checkNode, report, runChecks, satisfiesMinimum } from '../scripts/doctor.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function tempRoot(t) {
  const dir = mkdtempSync(join(tmpdir(), 'usds-city-doctor-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ engines: { node: '>=22' }, dependencies: { hono: '1', '@x402/core': '1' } }));
  return dir;
}

test('compares versions by number, not by text', () => {
  assert.equal(satisfiesMinimum('v22.0.0', '>=22'), true);
  assert.equal(satisfiesMinimum('v21.9.9', '>=22'), false);
  assert.equal(satisfiesMinimum('v20.9.0', '>=20.10'), false);
  assert.equal(satisfiesMinimum('v20.10.0', '>=20.10'), true);
  assert.equal(satisfiesMinimum('v100.0.0', '>=22'), true);
  assert.throws(() => satisfiesMinimum('v22.0.0', '^22'), /engines/);
  assert.equal(checkNode(ROOT, 'v18.0.0').ok, false);
});

test('finds missing and half-finished installs', (t) => {
  const root = tempRoot(t);
  assert.equal(checkModules(root).ok, false);
  mkdirSync(join(root, 'node_modules', 'hono'), { recursive: true });
  writeFileSync(join(root, 'node_modules', 'hono', 'package.json'), '{}');
  const half = checkModules(root);
  assert.equal(half.ok, false);
  assert.equal(half.detail, 'not installed: @x402/core');
  mkdirSync(join(root, 'node_modules', '@x402', 'core'), { recursive: true });
  writeFileSync(join(root, 'node_modules', '@x402', 'core', 'package.json'), '{}');
  assert.equal(checkModules(root).ok, true);
});

test('the key file must be mode 600, and live mode needs one', (t) => {
  const root = tempRoot(t);
  assert.equal(checkKeys(root, {}).ok, true);
  const none = checkKeys(root, { WORLD_MODE: 'live' });
  assert.equal(none.ok, false);
  assert.equal(none.fix, 'npm run keys');

  mkdirSync(join(root, 'keys'));
  const file = join(root, 'keys', 'agents.env');
  writeFileSync(file, 'AGENT_MARA_KEY=secret');
  chmodSync(file, 0o644);
  const open = checkKeys(root, {}, 'linux');
  assert.equal(open.ok, false);
  assert.match(open.detail, /mode 644/);
  assert.match(open.fix, /^chmod 600 /);
  assert.doesNotMatch(JSON.stringify(open), /secret/);
  chmodSync(file, 0o600);
  assert.equal(checkKeys(root, {}, 'linux').ok, true);
  assert.equal(checkKeys(root, { KEYS_FILE: file }, 'linux').ok, true);
});

test('reports every bad setting', async () => {
  assert.equal((await checkConfig(ROOT, {})).ok, true);
  const bad = await checkConfig(ROOT, { PORT: 'abc', MAX_PAYMENTS_PER_DAY: '720/day' });
  assert.equal(bad.ok, false);
  assert.match(bad.detail, /PORT/);
  assert.match(bad.detail, /MAX_PAYMENTS_PER_DAY/);
});

test('the facilitator must answer /supported like a facilitator', async () => {
  const config = { facilitatorUrl: 'https://pay.test/v1/' };
  let url;
  const answer = (status, body) => async (u) => ((url = u), new Response(JSON.stringify(body), { status }));
  assert.equal((await checkFacilitator(config, { fetch: answer(200, { kinds: [] }) })).ok, true);
  assert.equal(url, 'https://pay.test/v1/supported');
  assert.equal((await checkFacilitator(config, { fetch: answer(503, {}) })).ok, false);
  assert.equal((await checkFacilitator(config, { fetch: answer(200, null) })).ok, false);
  const down = await checkFacilitator(config, { fetch: async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }); } });
  assert.equal(down.ok, false);
  assert.match(down.detail, /ECONNREFUSED/);
});

test('only live mode asks the facilitator, and every failure prints a fix', async () => {
  let asked = 0;
  const fetch = async () => ((asked++), new Response('{}', { status: 500 }));
  await runChecks({ env: {}, fetch });
  assert.equal(asked, 0);
  const checks = await runChecks({ env: { WORLD_MODE: 'live', KEYS_FILE: '/nonexistent/agents.env' }, version: 'v1.0.0', fetch });
  assert.equal(asked, 1);
  const failed = checks.filter((c) => !c.ok);
  assert.ok(failed.length >= 3);
  for (const c of failed) assert.ok(c.fix, `${c.name} has a fix`);
  assert.equal(report(checks).match(/Fix: /g).length, failed.length);
});
