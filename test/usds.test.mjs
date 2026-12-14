// The money helpers: exact amounts, the x402 offer shape for USDs, yield
// accounting from rebasing credits, and the realised APR.
import test from 'node:test';
import assert from 'node:assert/strict';
import { accountYield, fromAtomic, readApr, toAtomic, USDS, usdsPrice, usdsSpendControl } from '../server/usds.mjs';

test('amounts convert to atomic units exactly', () => {
  assert.equal(toAtomic('0.05'), 50_000_000_000_000_000n);
  assert.equal(toAtomic('$0.10'), 100_000_000_000_000_000n);
  assert.equal(toAtomic('1'), 10n ** 18n);
  assert.equal(toAtomic('0.000000000000000001'), 1n);
});

test('amounts that are not exact positive decimals are refused', () => {
  // Regression: 19 decimals used to be rounded silently by parseUnits.
  for (const bad of ['0.1234567890123456789', '0', '0.0', '-1', '1e5', '0x10', '', ' ', 'abc', '1.', '.5', 'NaN', 'Infinity']) {
    assert.throws(() => toAtomic(bad), undefined, JSON.stringify(bad));
  }
});

test('property: decimal → atomic → decimal round-trips for random amounts', () => {
  let seed = 42;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  for (let i = 0; i < 2000; i++) {
    const whole = String(Math.floor(rand() * 10_000));
    const places = Math.floor(rand() * 19);
    let frac = '';
    for (let j = 0; j < places; j++) frac += Math.floor(rand() * 10);
    const amount = places ? `${whole}.${frac}` : whole;
    if (/^0(\.0*)?$/.test(amount)) continue;
    const back = fromAtomic(toAtomic(amount));
    // formatUnits drops trailing zeros and a bare ".0".
    const norm = (s) => (s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s);
    assert.equal(norm(back), norm(amount.replace(/^0+(?=\d)/, '')), amount);
  }
});

test('the x402 price for USDs uses Permit2 and leaves out the EIP-712 domain', () => {
  // USDs permit() grants no allowance; without name/version, x402 clients sign
  // a Permit2 witness and ask the facilitator to sponsor the approval instead.
  const p = usdsPrice('0.05');
  assert.deepEqual(p, { amount: '50000000000000000', asset: USDS.address, extra: { assetTransferMethod: 'permit2' } });
  assert.equal(USDS.address, '0xD74f5255D557944cf7Dd0E45FF521520002D5748');
  assert.deepEqual(usdsSpendControl('0.10'), { network: 'eip155:42161', asset: USDS.address, maxAmountPerPayment: '100000000000000000' });
});

const snap = (balance, credits, creditsPerToken) => ({ balance, credits, creditsPerToken });

test('yield: a rebase with no transfers is all yield', () => {
  assert.deepEqual(accountYield(snap(100n, 1000n, 10n), snap(103n, 1000n, 9n)), { flow: 0n, yield: 3n });
});

test('yield: a transfer with no rebase is all flow', () => {
  assert.deepEqual(accountYield(snap(100n, 1000n, 10n), snap(80n, 800n, 10n)), { flow: -20n, yield: 0n });
});

test('yield: both changed needs the Transfer logs, then splits exactly', () => {
  const prev = snap(100n, 1000n, 10n);
  const next = snap(125n, 1150n, 9n);
  assert.equal(accountYield(prev, next), null);
  assert.deepEqual(accountYield(prev, next, 20n), { flow: 20n, yield: 5n });
});

test('yield is never negative (USDs credit maths can lose one wei on a transfer in)', () => {
  assert.deepEqual(accountYield(snap(100n, 1000n, 10n), snap(99n, 1000n, 10n)), { flow: 0n, yield: 0n });
  assert.deepEqual(accountYield(snap(100n, 1000n, 10n), snap(119n, 1150n, 9n), 20n), { flow: 20n, yield: 0n });
});

function fakeClient(points) {
  // points: [{ block, cpt, ts }]
  return {
    getBlockNumber: async () => 10_000_000n,
    getLogs: async ({ fromBlock, toBlock }) =>
      points.filter((p) => p.block >= fromBlock && p.block <= toBlock).map((p) => ({ blockNumber: p.block, args: { rebasingCreditsPerToken: p.cpt } })),
    getBlock: async ({ blockNumber }) => ({ timestamp: BigInt(points.find((p) => p.block === blockNumber).ts) }),
  };
}

test('APR: credits-per-token falling 1% over a year is a 1% APR', async () => {
  const cpt0 = 1_000_000_000_000_000_000_000_000n;
  const cpt1 = (cpt0 * 100n) / 101n; // balances grow by 1%
  const year = 365 * 86400;
  const r = await readApr(fakeClient([
    { block: 9_000_000n, cpt: cpt0, ts: 1_700_000_000 },
    { block: 9_500_000n, cpt: cpt0, ts: 1_700_000_100 }, // a repeat value is not a rebase
    { block: 9_900_000n, cpt: cpt1, ts: 1_700_000_000 + year },
  ]));
  assert.equal(r.rebases, 2);
  assert.ok(Math.abs(r.percent - 1) < 1e-9, String(r.percent));
  assert.equal(r.lastRebaseAt, (1_700_000_000 + year) * 1000);
});

test('APR: fewer than two rebases gives no figure rather than a made-up one', async () => {
  const r = await readApr(fakeClient([{ block: 9_000_000n, cpt: 10n ** 27n, ts: 1 }]));
  assert.deepEqual(r, { percent: null, rebases: 1, lastRebaseAt: null });
});
