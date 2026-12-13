// The brain: request validation, output cleaning and provider fallback, with fake providers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanLine, converse, parseConversation, parseRequest } from '../brain.mjs';

const body = {
	a: { id: 'mara', name: 'Mara', role: 'Barista', needs: { energy: 30 }, balance: 3 },
	b: { id: 'theo', name: 'Theo', role: 'Baker' },
	time: '21:30', place: 'the square',
};
const reply = (extra = {}) => JSON.stringify({
	topic: 'late shifts',
	lines: [
		{ s: 'A', t: 'You look like you have been up since four.', e: 'laugh' },
		{ s: 'B', t: 'Since three. The croissants do not bake themselves.', e: 'sigh' },
		{ s: 'A', t: 'Espresso is on me then.', e: 'point' },
	],
	affinity: 4,
	intents: [{ who: 'A', do: 'treat', target: 'Croissant', item: 'Espresso' }, { who: 'B', do: 'explode' }],
	thoughts: { A: 'He works too hard.', B: 'She is kind tonight.' },
	...extra,
});

test('requests are validated and trimmed', () => {
	assert.equal(parseRequest({ a: body.a }), null);
	assert.equal(parseRequest({ a: body.a, b: body.a }), null);
	const r = parseRequest({ ...body, a: { ...body.a, persona: 'x'.repeat(1000) }, nearby: Array(50).fill('someone') });
	assert.equal(r.a.persona.length, 300);
	assert.equal(r.nearby.length, 8);
});

test('replies become clean conversations with known speakers and intents only', () => {
	const req = parseRequest(body);
	const c = parseConversation(`Sure! Here you go:\n${reply()}\nEnjoy.`, req);
	assert.equal(c.lines.length, 3);
	assert.deepEqual(c.lines.map((l) => l.speaker), ['mara', 'theo', 'mara']);
	assert.equal(c.lines[2].emote, 'point');
	assert.deepEqual(c.intents, [{ who: 'mara', do: 'treat', target: 'theo', item: 'Espresso' }]);
	assert.equal(c.thoughts.theo, 'She is kind tonight.');
	assert.equal(parseConversation('no json here', req), null);
	assert.equal(parseConversation(reply({ lines: [{ s: 'A', t: 'hi' }] }), req), null, 'one line is not a conversation');
});

test('lines with slurs, links or addresses are dropped or scrubbed', () => {
	assert.equal(cleanLine('what a nazi thing to say'), null);
	assert.equal(cleanLine('send it to 0x4022D44356c103C67FD5c3C7E2a04A2aA14B5bb1 now'), 'send it to now');
	assert.equal(cleanLine('see https://example.com/x for more'), 'see for more');
	assert.ok(cleanLine('a'.repeat(200)).length <= 110);
	for (const bad of ['you slut', 'he is a retard', 'total cunt', 'she was raped', 'nazis everywhere']) assert.equal(cleanLine(bad), null, bad);
});

test('ordinary night-out words are never mistaken for slurs', () => {
	for (const ok of ['Try the spicy sausage', 'Two cocktails, please', 'Grapes are in season', 'I am reading Dickens', 'Fresh spices from Lisbon', 'A cockatoo on the lamp post', 'Scunthorpe is far']) {
		assert.equal(cleanLine(ok), ok, ok);
	}
});

test('providers are tried in order until one answers', async () => {
	const req = parseRequest(body);
	const bad = { BRAIN_PROVIDERS: 'workers-ai', AI: { run: async () => ({ response: 'I cannot help with that.' }) } };
	assert.equal((await converse(bad, req)).error, 'no provider answered');
	const good = { BRAIN_PROVIDERS: 'workers-ai', AI: { run: async () => ({ response: JSON.parse(reply()) }) } };
	const c = await converse(good, req);
	assert.equal(c.lines.length, 3);
	assert.match(c.source, /^workers-ai:/);
	const missingKey = await converse({ BRAIN_PROVIDERS: 'groq' }, req);
	assert.match(missingKey.tried[0], /no GROQ_API_KEY/);
});

test('a Workers AI call that hangs times out and the next provider is tried', async () => {
	const req = parseRequest(body);
	const hung = { BRAIN_PROVIDERS: 'workers-ai,groq', BRAIN_TIMEOUT_MS: '20', AI: { run: () => new Promise(() => {}) } };
	const out = await converse(hung, req);
	assert.equal(out.error, 'no provider answered');
	assert.deepEqual(out.tried, ['workers-ai: workers-ai timed out', 'groq: no GROQ_API_KEY']);
});
