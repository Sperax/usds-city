// Speech bubbles: lines play in order over the speaker, and a visitor who left
// takes their unfinished lines with them instead of handing them to the next
// arrival in the same slot. Runs in Node with a minimal DOM stand-in.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

class El {
	constructor() {
		this.className = '';
		this.innerHTML = '';
		this.textContent = '';
		this.style = {};
		this.dataset = {};
		const self = this;
		this.classList = {
			add: (c) => { if (!self.className.split(' ').includes(c)) self.className = `${self.className} ${c}`.trim(); },
			remove: (c) => { self.className = self.className.split(' ').filter((x) => x !== c).join(' '); },
			contains: (c) => self.className.split(' ').includes(c),
		};
	}
	addEventListener() {}
	setAttribute() {}
	appendChild() {}
}
globalThis.document = { createElement: () => new El(), head: new El() };
globalThis.requestAnimationFrame = (f) => f();

const { Bubbles } = await import('../src/bubbles.js');

function square() {
	const people = new Map();
	const add = (id, name) => {
		const p = { group: new THREE.Group(), info: { id, name } };
		people.set(id, p);
		return p;
	};
	return { people, add, bubbles: new Bubbles((id) => people.get(id)) };
}
const shown = (b, id) => (b.slots.get(id)?.el.classList.contains('on') ? b.slots.get(id).el.innerHTML : null);

test('lines play one after another over the speaker, escaped', () => {
	const { add, bubbles } = square();
	add('mara', 'Mara');
	add('v1', 'Jonas');
	const heard = [];
	bubbles.onLine = (q) => heard.push(q.text);
	bubbles.play({ a: 'mara', b: 'v1', lines: [{ speaker: 'mara', text: 'Espresso <b>or</b> tea?' }, { speaker: 'v1', text: 'Tea.' }] });
	bubbles.update(0.01);
	assert.equal(shown(bubbles, 'mara'), 'Espresso &lt;b&gt;or&lt;/b&gt; tea?');
	bubbles.update(10);
	assert.equal(shown(bubbles, 'v1'), 'Tea.');
	assert.deepEqual(heard, ['Espresso <b>or</b> tea?', 'Tea.']);
});

test('a visitor who left takes their unfinished lines along', () => {
	const { add, bubbles } = square();
	add('mara', 'Mara');
	const jonas = add('v1', 'Jonas');
	const heard = [];
	bubbles.onLine = (q) => heard.push(q.text);
	bubbles.play({ a: 'v1', b: 'mara', lines: [{ speaker: 'v1', text: 'Long day?' }, { speaker: 'mara', text: 'The longest.' }, { speaker: 'v1', text: 'Same here, honestly.' }] });
	bubbles.update(0.01);
	assert.equal(shown(bubbles, 'v1'), 'Long day?');

	// Jonas walks off; the slot is restyled for Aylin (Person.restyle gives it a new info object).
	jonas.info = { ...jonas.info, name: 'Aylin' };
	bubbles.update(0.01);
	assert.equal(shown(bubbles, 'v1'), null, "Jonas's bubble does not stay over Aylin's head");
	bubbles.update(30);
	assert.deepEqual(heard, ['Long day?', 'The longest.'], "Jonas's last line is not said by Aylin");
});
