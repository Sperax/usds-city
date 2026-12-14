// Every resident's paid route answers 402 with the offer the USDs facilitator
// settles: USDs on Arbitrum One, exact atomic amount, Permit2 without an
// EIP-712 domain, the resident's own payTo, and sponsored Permit2 approval.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { Hono } from 'hono';
import { mountSellers, routePath } from '../server/x402.mjs';
import { toAtomic, USDS } from '../server/usds.mjs';
import { AGENTS, stallById } from '../shared/world.js';

test('each resident sells their service over x402 in USDs', async (t) => {
  const seen = [];
  const facilitator = createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({
      kinds: [{ x402Version: 2, scheme: 'exact', network: 'eip155:42161' }],
      extensions: ['erc20ApprovalGasSponsoring'],
      signers: { 'eip155:*': ['0x402BB1A2B614E4FBa1a19b270fb8183FA7E18402'] },
    }));
  }).listen(0, '127.0.0.1');
  await new Promise((r) => facilitator.once('listening', r));
  t.after(() => facilitator.close());

  const wallets = Object.fromEntries(AGENTS.map((a, i) => [a.id, { address: `0x${(i + 1).toString(16).padStart(40, '0')}` }]));
  const app = new Hono();
  mountSellers(app, { facilitatorUrl: `http://127.0.0.1:${facilitator.address().port}`, wallets });

  for (const def of AGENTS) {
    const svc = stallById[def.stall].service;
    const res = await app.request(routePath(def.id, svc.id));
    assert.equal(res.status, 402, def.id);
    const offer = JSON.parse(Buffer.from(res.headers.get('payment-required'), 'base64').toString());
    assert.equal(offer.x402Version, 2);
    assert.equal(offer.accepts.length, 1);
    const [a] = offer.accepts;
    assert.equal(a.scheme, 'exact');
    assert.equal(a.network, 'eip155:42161');
    assert.equal(a.asset, USDS.address);
    assert.equal(a.amount, toAtomic(svc.price).toString(), `${def.id} price`);
    assert.equal(a.payTo, wallets[def.id].address, `${def.id} is paid to their own wallet`);
    assert.deepEqual(a.extra, { assetTransferMethod: 'permit2' });
    assert.ok(offer.extensions?.erc20ApprovalGasSponsoring, 'approval sponsoring is declared');
    assert.match(offer.resource.description, new RegExp(def.name));
  }
  assert.ok(seen.includes('GET /supported'), 'the middleware asked the facilitator what it supports');
});
