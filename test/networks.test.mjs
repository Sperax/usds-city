// Live mode on Arbitrum Sepolia with test USDC: the no-real-money path for
// proving buyer → facilitator → chain before mainnet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Hono } from 'hono';
import { generatePrivateKey } from 'viem/accounts';
import { loadConfig } from '../server/config.mjs';
import { NETWORKS } from '../server/networks.mjs';
import { priceIn, spendControlFor, toAtomic } from '../server/usds.mjs';
import { mountSellers, routePath } from '../server/x402.mjs';
import { openApiDocument } from '../server/openapi.mjs';
import { chainLinks, detailHtml, receiptHtml } from '../src/hud-html.js';
import { AGENTS, stallById } from '../shared/world.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

test('NETWORK picks the chain, asset and default RPC; unknown networks are refused', () => {
  assert.equal(loadConfig({}).network.id, 'arbitrum');
  const t = loadConfig({ NETWORK: 'arbitrum-sepolia' });
  assert.equal(t.network.caip2, 'eip155:421614');
  assert.deepEqual(t.rpcUrls, ['https://sepolia-rollup.arbitrum.io/rpc']);
  assert.throws(() => loadConfig({ NETWORK: 'ethereum' }), /NETWORK/);
});

test('test USDC prices use 6 decimals and its EIP-712 domain (EIP-3009)', () => {
  const net = NETWORKS['arbitrum-sepolia'];
  assert.deepEqual(priceIn(net.asset, '0.05'), { amount: '50000', asset: '0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d', extra: { name: 'USD Coin', version: '2' } });
  assert.equal(spendControlFor(net, '0.10').maxAmountPerPayment, '100000');
  assert.throws(() => toAtomic('0.0000001', 6), /decimal places/);
  // Mainnet stays USDs via Permit2.
  assert.deepEqual(priceIn(NETWORKS.arbitrum.asset, '0.05').extra, { assetTransferMethod: 'permit2' });
});

test('on Sepolia, every route offers test USDC and no approval sponsoring', async (t) => {
  const facilitator = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ kinds: [{ x402Version: 2, scheme: 'exact', network: 'eip155:421614' }], extensions: [], signers: {} }));
  }).listen(0, '127.0.0.1');
  await new Promise((r) => facilitator.once('listening', r));
  t.after(() => facilitator.close());
  const net = NETWORKS['arbitrum-sepolia'];
  const wallets = Object.fromEntries(AGENTS.map((a, i) => [a.id, { address: `0x${(i + 1).toString(16).padStart(40, '0')}` }]));
  const app = new Hono();
  mountSellers(app, { facilitatorUrl: `http://127.0.0.1:${facilitator.address().port}`, wallets, net });
  for (const def of AGENTS) {
    const svc = stallById[def.stall].service;
    const res = await app.request(routePath(def.id, svc.id));
    assert.equal(res.status, 402);
    const offer = JSON.parse(Buffer.from(res.headers.get('payment-required'), 'base64').toString());
    const [a] = offer.accepts;
    assert.equal(a.network, 'eip155:421614');
    assert.equal(a.asset, net.asset.address);
    assert.equal(a.amount, toAtomic(svc.price, 6).toString());
    assert.deepEqual(a.extra, { name: 'USD Coin', version: '2' });
    assert.equal(offer.extensions?.erc20ApprovalGasSponsoring, undefined);
  }
});

test('HUD links only go to known explorers, whatever the server claims', () => {
  assert.equal(chainLinks({ explorer: 'https://sepolia.arbiscan.io', asset: { address: NETWORKS['arbitrum-sepolia'].asset.address } }).explorer, 'https://sepolia.arbiscan.io');
  assert.equal(chainLinks({ explorer: 'javascript:alert(1)//' }).explorer, 'https://arbiscan.io');
  assert.equal(chainLinks({ explorer: 'https://evil.example' }).explorer, 'https://arbiscan.io');
  const tx = `0x${'cd'.repeat(32)}`;
  const links = { ...chainLinks({ explorer: 'https://sepolia.arbiscan.io' }), symbol: 'USDC' };
  const row = receiptHtml({ ok: true, tx, buyer: 'a', seller: 'b', price: '0.05' }, {}, false, links);
  assert.match(row, /href="https:\/\/sepolia\.arbiscan\.io\/tx\//);
  assert.match(row, /0\.05 USDC/);
  const panel = detailHtml({ id: 'mara', name: 'Mara', role: 'Barista', yieldEarned: '0', service: { id: 'espresso', label: 'Espresso', price: '0.05' } }, {}, { bal: 1, live: true, links, symbol: 'USDC', rebasing: false });
  assert.match(panel, /does not rebase/);
});

test('live mode refuses to start when the RPC serves a different chain', { timeout: 120_000 }, async (t) => {
  // A fake JSON-RPC that claims to be Ethereum mainnet (chain 1).
  const rpc = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      const msgs = [].concat(JSON.parse(body));
      const out = msgs.map((m) => ({ jsonrpc: '2.0', id: m.id, result: m.method === 'eth_chainId' ? '0x1' : '0x0' }));
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(Array.isArray(JSON.parse(body)) ? out : out[0]));
    });
  }).listen(0, '127.0.0.1');
  await new Promise((r) => rpc.once('listening', r));
  t.after(() => rpc.close());
  const dir = mkdtempSync(join(tmpdir(), 'usds-city-live-'));
  const keys = join(dir, 'agents.env');
  writeFileSync(keys, AGENTS.map((a) => `AGENT_${a.id.toUpperCase()}_KEY=${generatePrivateKey()}`).join('\n'), { mode: 0o600 });
  const child = spawn(process.execPath, ['server/index.mjs'], {
    cwd: ROOT,
    env: { ...process.env, WORLD_MODE: 'live', NETWORK: 'arbitrum-sepolia', ARBITRUM_RPC_URL: `http://127.0.0.1:${rpc.address().port}`, KEYS_FILE: keys, STATE_DIR: dir, PORT: String(19000 + Math.floor(Math.random() * 900)), BRAIN_URL: 'off' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  const code = await new Promise((r) => child.once('exit', r));
  assert.equal(code, 1, out);
  assert.match(out, /serves chain 1, but NETWORK=arbitrum-sepolia needs chain 421614/);
});

test('OpenAPI lists every paid route in live mode, with its price and network', () => {
  for (const net of Object.values(NETWORKS)) {
    const doc = openApiDocument({ mode: 'live', net, version: '0.1.0' });
    for (const def of AGENTS) {
      const svc = stallById[def.stall].service;
      const op = doc.paths[routePath(def.id, svc.id)]?.get;
      assert.ok(op, `${def.id} route listed`);
      assert.deepEqual(op['x-payment-info'], { protocol: 'x402', scheme: 'exact', network: net.caip2, asset: net.asset.address, price: svc.price, currency: net.asset.symbol });
      assert.ok(op.responses[402]);
    }
  }
});
