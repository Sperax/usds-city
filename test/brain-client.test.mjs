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
