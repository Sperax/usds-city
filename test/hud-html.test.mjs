// The HUD renders whatever the world server sends, and ?server= lets any link
// choose that server. Regression for an XSS where receipt hashes, addresses,
// ids and need values reached innerHTML and style attributes unescaped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { detailHtml, receiptHtml } from '../src/hud-html.js';

const EVIL = '"><img src=x onerror=alert(1)>';
const noMarkup = (html) => {
  assert.doesNotMatch(html, /<img/i);
  assert.doesNotMatch(html, /<[^>]*\sonerror=/i);
  assert.doesNotMatch(html, /javascript:/i);
};

test('receipt rows escape every server-supplied field', () => {
  const html = receiptHtml({ ok: true, tx: EVIL, buyer: EVIL, seller: EVIL, label: EVIL, price: EVIL, buyerName: EVIL }, {});
  noMarkup(html);
  assert.match(html, /unverifiable/);
});

test('a receipt row is four cells: who, what, how much, status', () => {
  const html = receiptHtml({ ok: true, tx: null, buyer: 'v1', buyerName: 'Ava', visitor: true, seller: 'mara', label: 'Espresso', price: '0.05' }, { mara: 'Mara' });
  const cells = html.replace(/<span class="who">.*?<\/b><\/span>/, '<who/>');
  assert.match(cells, /^<who\/><span class="what">[^<]*<\/span><span class="amt">[^<]*<\/span><span class="st sim">[^<]*<\/span>$/);
});

test('a failed receipt escapes its error into the title attribute', () => {
  const html = receiptHtml({ ok: false, error: `x" onmouseover="alert(1)`, buyer: 'a', seller: 'b' });
  assert.doesNotMatch(html, /" onmouseover="/);
});

test('only a real transaction hash becomes an Arbiscan link', () => {
  const tx = `0x${'ab'.repeat(32)}`;
  assert.match(receiptHtml({ ok: true, tx, buyer: 'a', seller: 'b' }), new RegExp(`href="https://arbiscan.io/tx/${tx}"`));
  assert.doesNotMatch(receiptHtml({ ok: true, tx: 'javascript:alert(1)', buyer: 'a', seller: 'b' }), /href=/);
  assert.match(receiptHtml({ ok: true, tx: null, buyer: 'a', seller: 'b' }), /simulated/);
});

test('the resident panel escapes text, validates the wallet and clamps needs', () => {
  const html = detailHtml(
    { id: EVIL, name: EVIL, role: EVIL, address: `0x${'1'.repeat(40)}${EVIL}`, yieldEarned: EVIL, service: { id: EVIL, label: EVIL, price: EVIL } },
    { act: EVIL, needs: { energy: `1%;background:url(javascript:alert(1))`, hunger: 250 } },
    { bal: EVIL, live: true },
  );
  noMarkup(html);
  assert.doesNotMatch(html, /href=/, 'a malformed address must not become a link');
  assert.match(html, /width:0%/);
  assert.match(html, /width:100%/);
});

test('a well-formed resident renders its wallet link and balance', () => {
  const address = '0x4022D44356c103C67FD5c3C7E2a04A2aA14B5bb1';
  const html = detailHtml(
    { id: 'mara', name: 'Mara', role: 'Barista', address, yieldEarned: '0.000001', service: { id: 'espresso', label: 'Espresso', price: '0.05' } },
    { act: 'Running the Espresso Cart', needs: { energy: 80 } },
    { bal: 5.25, live: true },
  );
  assert.match(html, new RegExp(`\\?a=${address}"`));
  assert.match(html, /5\.250000000000 USDs/);
  assert.match(html, /GET \/x402\/mara\/espresso/);
});
