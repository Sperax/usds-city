// Sharing a conversation: the link carries the talk itself, so decoding must
// survive anything a stranger could put in a URL.
import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeTalk, encodeTalk, normalizeTalk, talkLink } from '../src/share.js';
import { hash, voiceShape } from '../src/voices.js';
import { smallreply } from '../shared/smalltalk.js';

const talk = {
	names: ['Mara', 'Théo'],
	topic: 'croissants & coffee',
	source: 'workers-ai:@cf/meta/llama-3.1-8b-instruct-fast',
	lines: [{ s: 0, text: 'Up since four again? 😴' }, { s: 1, text: 'Three. Die Croissants backen sich nicht selbst.' }],
};

test('a talk survives the round trip through a link, accents and emoji included', () => {
	const code = encodeTalk(talk);
	assert.match(code, /^[A-Za-z0-9_-]+$/);
	assert.deepEqual(decodeTalk(code), normalizeTalk(talk));
	const link = talkLink(talk, 'https://usds-city.pages.dev/?quality=low#x');
	assert.ok(link.startsWith('https://usds-city.pages.dev/?talk='));
	assert.ok(link.length < 1200, 'short enough for any chat app');
});

test('malformed or hostile links decode to nothing, never throw', () => {
	for (const bad of [null, '', 'not base64!', '%%%', 'a'.repeat(7000), encodeTalk({ names: ['A'], lines: [{ text: 'x' }] }), btoa('{"n":["A","B"],"l":[]}'), btoa('[1,2,3]'), btoa('null')]) {
		assert.equal(decodeTalk(bad), null, String(bad).slice(0, 30));
	}
});

test('decoded talks are clipped; markup stays plain text for the escaper', () => {
	const evil = { names: ['<img src=x onerror=alert(1)>', 'B'.repeat(100)], topic: 'x'.repeat(500), lines: Array(30).fill({ s: 7, text: '<script>alert(1)</script>' }) };
	const t = decodeTalk(encodeTalk(evil));
	assert.equal(t.names[0], '<img src=x onerror=alert(1)>');
	assert.equal(t.names[1].length, 40);
	assert.equal(t.topic.length, 60);
	assert.equal(t.lines.length, 8);
	assert.ok(t.lines.every((l) => l.s === 0 || l.s === 1));
});

test('each name keeps one voice shape, within comfortable bounds', () => {
	assert.equal(hash('Mara'), hash('Mara'));
	assert.notEqual(hash('Mara'), hash('Theo'));
	for (const n of ['Mara', 'Theo', 'Ines', 'Dario', 'Kofi', 'Juno', 'Sol', 'Lena', 'v3']) {
		const { pitch, rate } = voiceShape(n);
		assert.ok(pitch >= 0.8 && pitch <= 1.25, `${n} pitch ${pitch}`);
		assert.ok(rate >= 0.92 && rate <= 1.1, `${n} rate ${rate}`);
	}
});

test('scripted replies answer in the resident\'s trade and never echo a filtered message', () => {
	const r = smallreply({ to: { id: 'kofi', name: 'Kofi', role: 'Chess hustler' }, said: 'zzz' }, () => 0);
	assert.ok(r.text.includes('0.05'));
	assert.equal(r.source, 'scripted');
	const hi = smallreply({ to: { id: 'mara', name: 'Mara' }, said: 'Hey!' }, () => 0);
	assert.match(hi.text, /Hey yourself/);
	const blocked = smallreply({ to: { id: 'mara', name: 'Mara' }, said: 'awful words' }, () => 0, { blocked: true });
	assert.equal(blocked.affinity, -3);
	assert.ok(!blocked.text.includes('awful'));
});
