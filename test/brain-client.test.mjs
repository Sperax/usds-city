// The brain client: LLM answers when it can, scripted small talk when it cannot,
// and both sides remember the conversation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrain } from '../shared/brain-client.js';
import { smalltalk } from '../shared/smalltalk.js';

const mara = { id: 'mara', def: { name: 'Mara', role: 'Barista' }, needs: { energy: 20, hunger: 80, fun: 70, social: 60, style: 50 }, balance: 3, act: 'Running the Espresso Cart' };
const theo = { id: 'theo', def: { name: 'Theo', role: 'Baker' }, needs: { energy: 70, hunger: 70, fun: 70, social: 70, style: 70 }, balance: 4 };

test('scripted small talk follows the lowest need and has the brain shape', () => {
	const c = smalltalk({ a: { ...mara, name: 'Mara', role: 'Barista' }, b: { ...theo, name: 'Theo', role: 'Baker' }, affinity: 10 }, () => 0.1);
	assert.equal(c.topic, 'being tired');
	assert.ok(c.lines.length >= 3);
	assert.equal(c.lines[0].speaker, 'mara');
	assert.equal(c.source, 'scripted');
});

test('uses the LLM reply when the endpoint answers', async () => {
	let sent;
	const fetch = async (url, init) => {
		sent = JSON.parse(init.body);
		return { ok: true, status: 200, json: async () => ({ topic: 'coffee', lines: [{ speaker: 'mara', text: 'Long day?', emote: 'talk' }, { speaker: 'theo', text: 'The longest.', emote: 'sigh' }], intents: [], thoughts: { theo: 'Tired.' }, affinity: 3, source: 'workers-ai:test' }) };
	};
	const brain = createBrain({ url: 'https://brain.test/brain', fetch, minGapMs: 0 });
	const c = await brain.converse(mara, theo, { hour: 21.5, place: 'the fire pit' });
	assert.equal(c.source, 'workers-ai:test');
	assert.equal(sent.time, '21:30');
	assert.match(sent.a.persona, /Barista/);
	assert.equal(brain.affinityOf('theo', 'mara'), 3);
	assert.match(brain.memoriesOf('mara')[0], /Talked with Theo about coffee; Theo said "The longest."/);
	assert.equal(brain.thoughtOf('theo'), 'Tired.');
});

test('falls back to scripted talk on errors and backs off, never rejects', async () => {
	let calls = 0;
	const fetch = async () => {
		calls++;
		return { ok: false, status: 429, json: async () => ({}) };
	};
	const brain = createBrain({ url: 'https://brain.test/brain', fetch, minGapMs: 0 });
	const a = await brain.converse(mara, theo);
	const b = await brain.converse(theo, mara);
	assert.equal(a.source, 'scripted');
	assert.equal(b.source, 'scripted');
	assert.equal(calls, 1, 'a 429 pauses LLM requests');
	assert.equal(brain.stats().scripted, 2);
	const offline = createBrain({ url: null });
	assert.equal((await offline.converse(mara, theo)).source, 'scripted');
});

const reply = (a, b) => ({ topic: 'the night', lines: [{ speaker: a, text: 'Busy tonight.', emote: 'talk' }, { speaker: b, text: 'Always is.', emote: 'nod' }], intents: [], thoughts: { [b]: 'Nice person.' }, affinity: 5, source: 'workers-ai:test' });

test('a new visitor in a reused slot starts with a blank slate', async () => {
	const fetch = async (url, init) => {
		const body = JSON.parse(init.body);
		return { ok: true, status: 200, json: async () => reply(body.a.id, body.b.id) };
	};
	const brain = createBrain({ url: 'https://brain.test/brain', fetch, minGapMs: 0 });
	const v = { id: 'v3', visitor: true, gen: 1, def: { name: 'Jonas', visitor: true }, needs: {}, balance: 2 };
	await brain.converse(mara, v);
	assert.equal(brain.thoughtOf('v3'), 'Nice person.');
	assert.equal(brain.affinityOf('mara', 'v3'), 5);
	assert.equal(brain.memoriesOf('v3').length, 1);

	// Jonas leaves; the sim restyles the same object for the next arrival.
	v.gen = 2;
	v.def = { name: 'Aylin', visitor: true };
	assert.equal(brain.thoughtOf('v3'), null, 'read accessors see the new arrival');
	assert.deepEqual(brain.memoriesOf('v3'), []);
	assert.equal(brain.affinityOf('mara', 'v3'), 0);
	assert.deepEqual(brain.relationshipsOf('mara'), []);
	assert.match(brain.memoriesOf('mara')[0], /Jonas/, 'Mara still remembers Jonas');

	let sent;
	const brain2 = createBrain({ url: 'https://brain.test/brain', fetch: async (u, init) => { sent = JSON.parse(init.body); return fetch(u, init); }, minGapMs: 0 });
	const w = { id: 'v1', visitor: true, gen: 1, def: { name: 'Jonas', visitor: true } };
	await brain2.converse(w, theo);
	w.gen = 2;
	w.def = { name: 'Aylin', visitor: true };
	await brain2.converse(w, theo);
	assert.deepEqual(sent.a.memories, [], 'the prompt carries no memories of the previous visitor');
	assert.equal(sent.a.name, 'Aylin');
});

test('a reply that arrives after someone left is not remembered', async () => {
	const v = { id: 'v2', visitor: true, gen: 4, def: { name: 'Jonas', visitor: true } };
	const fetch = async (url, init) => {
		const body = JSON.parse(init.body);
		v.gen = 5; // the visitor walked off while the LLM was writing
		return { ok: true, status: 200, json: async () => reply(body.a.id, body.b.id) };
	};
	const brain = createBrain({ url: 'https://brain.test/brain', fetch, minGapMs: 0 });
	const c = await brain.converse(mara, v);
	assert.equal(c.lines.length, 2, 'the caller still gets the reply and decides to drop it');
	assert.deepEqual(brain.memoriesOf('mara'), []);
	assert.deepEqual(brain.memoriesOf('v2'), []);
	assert.equal(brain.thoughtOf('v2'), null);
	assert.equal(brain.affinityOf('mara', 'v2'), 0);
});

test('the request timeout also covers reading the body', { timeout: 3000 }, async () => {
	const fetch = async (url, init) => ({
		ok: true,
		status: 200,
		json: () => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted')))),
	});
	const brain = createBrain({ url: 'https://brain.test/brain', fetch, minGapMs: 0, timeoutMs: 20 });
	const c = await brain.converse(mara, theo);
	assert.equal(c.source, 'scripted');
});
