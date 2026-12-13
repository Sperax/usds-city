// Live Arbitrum reads. Skipped unless USDS_CITY_LIVE_TESTS=1 (they need the network).
import test from 'node:test';
import assert from 'node:assert/strict';
import { usdsApr, usdsBalance } from '../city.mjs';

const live = process.env.USDS_CITY_LIVE_TESTS === '1';

test('realised USDs APR from rebase events', { skip: !live }, async () => {
	const a = await usdsApr(7);
	assert.ok(a.rebases >= 0);
	if (a.percent !== null) assert.ok(a.percent > -100 && a.percent < 1000);
});

test('USDs balance of the USDs token contract itself', { skip: !live }, async () => {
	const b = await usdsBalance('0xD74f5255D557944cf7Dd0E45FF521520002D5748');
	assert.match(b.balance, /^\d/);
	assert.ok(b.block > 0);
});
