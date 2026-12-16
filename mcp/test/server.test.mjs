// End-to-end over stdio: spawn the server, speak MCP, check every tool that
// needs no network, and that the bundled simulation matches ../shared.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

function client(env = {}) {
	const child = spawn(process.execPath, [here('../server.mjs')], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, ...env } });
	let buf = '';
	const waiting = new Map();
	child.stdout.on('data', (d) => {
		buf += d;
		let nl;
		while ((nl = buf.indexOf('\n')) !== -1) {
			const msg = JSON.parse(buf.slice(0, nl));
			buf = buf.slice(nl + 1);
			waiting.get(msg.id)?.(msg);
		}
	});
	let id = 0;
	const call = (method, params) =>
		new Promise((resolve) => {
			const i = ++id;
			waiting.set(i, resolve);
			child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: i, method, params })}\n`);
		});
	return { call, close: () => child.stdin.end() };
}

test('bundled simulation is in sync with ../shared', () => {
	for (const f of ['world.js', 'sim.js', 'life.js', 'smalltalk.js', 'brain-client.js']) assert.equal(readFileSync(here(`../shared/${f}`), 'utf8'), readFileSync(here(`../../shared/${f}`), 'utf8'), `run npm run sync: mcp/shared/${f} drifted`);
});

test('stdio MCP: handshake, tools, resources, prompts', async (t) => {
	const c = client();
	t.after(() => c.close());
	const init = await c.call('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 't', version: '1' } });
	assert.equal(init.result.serverInfo.name, 'usds-city');
	assert.ok(init.result.instructions.includes('x402'));

	const { result: { tools } } = await c.call('tools/list', {});
	assert.deepEqual(tools.map((t) => t.name).sort(), ['get_payment_terms', 'get_receipts', 'get_resident', 'get_usds_apr', 'get_usds_balance', 'get_world_state', 'list_residents', 'list_services', 'overhear_conversation', 'simulate_city', 'ask_resident'].sort());
	for (const t of tools) assert.ok(t.annotations?.readOnlyHint, `${t.name} is read-only`);

	const res = await c.call('tools/call', { name: 'list_residents', arguments: {} });
	assert.equal(res.result.structuredContent.residents.length, 8);
	assert.equal(res.result.structuredContent.residents[0].service.x402.path, '/x402/mara/espresso');

	const one = await c.call('tools/call', { name: 'get_resident', arguments: { resident: 'Barber' } });
	assert.equal(one.result.structuredContent.id, 'dario');
	assert.equal(one.result.structuredContent.service.priceAtomic, '100000000000000000');

	const miss = await c.call('tools/call', { name: 'get_resident', arguments: { resident: 'astronaut' } });
	assert.equal(miss.result.isError, true);

	const prices = await c.call('tools/call', { name: 'list_services', arguments: {} });
	assert.equal(prices.result.structuredContent.services[0].price, '0.02');

	const terms = await c.call('tools/call', { name: 'get_payment_terms', arguments: { resident: 'espresso' } });
	const a = terms.result.structuredContent.accepts;
	assert.equal(a.network, 'eip155:42161');
	assert.equal(a.amount, '50000000000000000');
	assert.equal(a.extra.assetTransferMethod, 'permit2');

	const sim = await c.call('tools/call', { name: 'simulate_city', arguments: { hours: 24, seed: 7 } });
	const s = sim.result.structuredContent;
	assert.equal(s.simulated, true);
	assert.ok(s.totals.payments > 0, 'residents bought something');
	assert.equal(s.totals.failedPayments, 0);
	assert.equal(s.totals.conserved, true);
	const again = await c.call('tools/call', { name: 'simulate_city', arguments: { hours: 24, seed: 7 } });
	assert.deepEqual(again.result.structuredContent.totals, s.totals, 'deterministic per seed');

	const bad = await c.call('tools/call', { name: 'get_usds_balance', arguments: { address: 'not-an-address-not-an-address-not-an-addr' } });
	assert.equal(bad.result.isError, true);

	const noServer = await c.call('tools/call', { name: 'get_world_state', arguments: {} });
	assert.equal(noServer.result.isError, true);
	assert.match(noServer.result.content[0].text, /simulate_city/);

	const { result: { resources } } = await c.call('resources/list', {});
	assert.deepEqual(resources.map((r) => r.uri), ['usds-city://world', 'usds-city://guide']);
	const world = await c.call('resources/read', { uri: 'usds-city://world' });
	assert.equal(JSON.parse(world.result.contents[0].text).residents.length, 8);
	const lena = await c.call('resources/read', { uri: 'usds-city://residents/lena' });
	assert.equal(JSON.parse(lena.result.contents[0].text).role, 'Florist');

	const { result: { prompts } } = await c.call('prompts/list', {});
	assert.deepEqual(prompts.map((p) => p.name), ['tour-usds-city', 'buy-from-resident']);
	const p = await c.call('prompts/get', { name: 'buy-from-resident', arguments: { resident: 'kofi' } });
	assert.match(p.result.messages[0].content.text, /kofi/);
});

test('ask_resident answers in character, scripted when the brain is unreachable', async (t) => {
	// Port 9 (discard) refuses connections, so the tool falls back without touching the network.
	const c = client({ USDS_CITY_BRAIN_URL: 'http://127.0.0.1:9/brain' });
	t.after(() => c.close());
	await c.call('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 't', version: '1' } });
	const hi = await c.call('tools/call', { name: 'ask_resident', arguments: { resident: 'chess', message: 'Hello! How much is a game?' } });
	const d = hi.result.structuredContent;
	assert.equal(d.resident, 'kofi');
	assert.equal(d.source, 'scripted');
	assert.ok(d.reply.length > 3);
	assert.equal(d.simulated, true);
	assert.match(hi.result.content[0].text, /^Kofi \(Chess hustler\): /);

	const rude = await c.call('tools/call', { name: 'ask_resident', arguments: { resident: 'mara', message: 'you slut' } });
	assert.equal(rude.result.structuredContent.filtered, true);
	assert.ok(!rude.result.content[0].text.includes('slut'));

	const nobody = await c.call('tools/call', { name: 'ask_resident', arguments: { resident: 'astronaut', message: 'hi' } });
	assert.equal(nobody.result.isError, true);
});
