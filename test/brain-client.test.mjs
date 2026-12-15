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

// ── Talking to a resident ──

const answering = (answer, log = []) => async (url, init) => {
	log.push({ url, body: JSON.parse(init.body) });
	if (url.endsWith('/reply')) return { ok: true, status: 200, json: async () => answer };
	return { ok: true, status: 200, json: async () => ({ topic: 't', lines: [{ speaker: 'mara', text: 'x', emote: 'talk' }, { speaker: 'theo', text: 'y', emote: 'talk' }], source: 'workers-ai:test' }) };
};

test('reply: the resident answers, remembers the chat and how they feel about you', async () => {
	const log = [];
	const brain = createBrain({ url: 'https://brain.test/brain', fetch: answering({ text: 'Espresso fixes that.', emote: 'point', thought: 'Looks tired.', affinity: 3, source: 'workers-ai:test' }, log), minGapMs: 0 });
	const r = await brain.reply({ ...mara }, '  I am so   tired ', { from: 'Sam', hour: 22.5 });
	assert.equal(r.text, 'Espresso fixes that.');
	assert.equal(r.affinity, 3);
	assert.equal(log[0].url, 'https://brain.test/brain/reply');
	assert.equal(log[0].body.said, 'I am so tired');
	assert.equal(log[0].body.time, '22:30');
	assert.equal(log[0].body.to.name, 'Mara');
	assert.deepEqual(brain.chatOf('mara'), [{ who: 'you', text: 'I am so tired' }, { who: 'them', text: 'Espresso fixes that.' }]);
	assert.equal(brain.thoughtOf('mara'), 'Looks tired.');
	assert.deepEqual(brain.relationshipsOf('mara'), [{ with: 'you', affinity: 3 }]);
	// The second turn carries the first as history.
	await brain.reply({ ...mara }, 'Make it a double');
	assert.equal(log[1].body.history.length, 2);
	// Nothing the visitor typed goes into the memories other prompts read.
	assert.ok(brain.memoriesOf('mara').every((m) => !m.includes('tired') || m.includes('Espresso')));
});

test('reply: scripted when the brain is down, and the background chatter yields to it', async () => {
	const log = [];
	const brain = createBrain({ url: 'https://brain.test/brain', fetch: answering(null, log), minGapMs: 0 });
	const r = await brain.reply({ ...mara }, 'hello!', {});
	assert.equal(r.source, 'scripted');
	assert.ok(r.text.length > 3);
	// Right after someone talks to a resident, conversations stay scripted so replies get the budget.
	const c = await brain.converse({ ...mara }, { ...theo }, {});
	assert.equal(c.source, 'scripted');
	assert.ok(log.every((l) => l.url.endsWith('/reply')));
});

test('reply: a filtered message is never stored or repeated', async () => {
	const brain = createBrain({ url: 'https://brain.test/brain', fetch: answering({ text: 'Let us keep it friendly, yeah?', emote: 'facepalm', thought: 'Rude.', affinity: -3, source: 'scripted', filtered: true }), minGapMs: 0 });
	const r = await brain.reply({ ...mara }, 'something awful', {});
	assert.equal(r.filtered, true);
	assert.deepEqual(brain.chatOf('mara')[0], { who: 'you', text: '(something rude)' });
});

test('reply: a new person in a visitor slot, or a new token, starts a new chat', async () => {
	const brain = createBrain({ url: 'https://brain.test/brain', fetch: answering({ text: 'Hi!', emote: 'wave', thought: '', affinity: 2, source: 'workers-ai:test' }), minGapMs: 0 });
	const v = { id: 'v1', gen: 1, def: { name: 'Ada', role: 'tourist', visitor: true } };
	await brain.reply(v, 'hi');
	assert.equal(brain.chatOf('v1').length, 2);
	v.gen = 2;
	v.def = { name: 'Bo', visitor: true };
	assert.deepEqual(brain.chatOf('v1'), []);
	assert.deepEqual(brain.relationshipsOf('v1'), []);
	const a = {};
	await brain.reply({ id: 'sol', name: 'Sol' }, 'hey', { token: a });
	await brain.reply({ id: 'sol', name: 'Sol' }, 'again', { token: a });
	assert.equal(brain.chatOf('sol').length, 4);
	await brain.reply({ id: 'sol', name: 'Sol' }, 'new me', { token: {} });
	assert.equal(brain.chatOf('sol').length, 2);
});

test('reply: an answer that arrives after the person left is not remembered', async () => {
	let release;
	const fetch = (url) => new Promise((resolve) => (release = () => resolve({ ok: true, status: 200, json: async () => ({ text: 'Bye then.', emote: 'wave', thought: 'Gone.', affinity: 4, source: 'workers-ai:test' }) })));
	const brain = createBrain({ url: 'https://brain.test/brain', fetch, minGapMs: 0 });
	const v = { id: 'v2', gen: 1, def: { name: 'Ada', visitor: true } };
	const p = brain.reply(v, 'hi');
	v.gen = 2;
	release();
	const r = await p;
	assert.equal(r.text, 'Bye then.');
	assert.equal(r.delta, 0);
	assert.deepEqual(brain.chatOf('v2'), []);
	assert.equal(brain.thoughtOf('v2'), null);
});

test('reply: empty input never calls the brain', async () => {
	let called = false;
	const brain = createBrain({ url: 'https://brain.test/brain', fetch: async () => ((called = true), { ok: false, status: 500 }), minGapMs: 0 });
	const r = await brain.reply({ id: 'mara', name: 'Mara' }, '   ');
	assert.equal(called, false);
	assert.equal(r.source, 'scripted');
});
