/**
 * HTML for the HUD's receipt rows and resident panel, as pure functions so they
 * can be tested in Node.
 *
 * Everything here may come from a world server, and `?server=` lets a link
 * point the page at any server, so nothing it sends is trusted: text is
 * escaped, hashes and addresses must match their exact shapes before they
 * become links, and numbers are coerced before they reach a style attribute.
 */
import { NEEDS } from '../shared/world.js';

export const ARBISCAN = 'https://arbiscan.io';
const USDS = '0xD74f5255D557944cf7Dd0E45FF521520002D5748';
/** The only explorers a link may point at, whatever a server claims. */
const EXPLORERS = ['https://arbiscan.io', 'https://sepolia.arbiscan.io'];

/** Explorer and token for links, from the server's network if it names an allowed one. */
export function chainLinks(network) {
  const explorer = EXPLORERS.includes(network?.explorer) ? network.explorer : ARBISCAN;
  const token = isAddress(network?.asset?.address) ? network.asset.address : USDS;
  return { explorer, token };
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const isTxHash = (v) => typeof v === 'string' && /^0x[0-9a-fA-F]{64}$/.test(v);
export const isAddress = (v) => typeof v === 'string' && /^0x[0-9a-fA-F]{40}$/.test(v);
/** A finite number, or the fallback. */
export const num = (v, fallback = 0) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : fallback);
const pct = (v) => Math.max(0, Math.min(100, num(v)));
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** One receipt row's inner HTML. */
export function receiptHtml(r, names = {}, pending = false, links = chainLinks(null)) {
  const buyer = names[r.buyer] || r.buyerName || r.buyer;
  // One element per grid column: loose names and the arrow would each take a column of their own.
  const who = `<span class="who"><b>${esc(buyer)}</b>${r.visitor ? '<small class="vis">visitor</small>' : ''} → <b>${esc(names[r.seller] || r.seller)}</b></span>`;
  let status;
  if (pending) status = '<span class="st pending">settling…</span>';
  else if (!r.ok) status = `<span class="st fail" title="${esc(r.error)}">failed</span>`;
  else if (isTxHash(r.tx)) status = `<a class="st ok" href="${links.explorer}/tx/${r.tx}" target="_blank" rel="noopener">${r.tx.slice(0, 10)}… ↗</a>`;
  else if (r.tx) status = '<span class="st fail" title="the server sent a malformed transaction hash">unverifiable</span>';
  else status = '<span class="st sim">simulated</span>';
  return `${who}<span class="what">${esc(r.label || r.service)}</span><span class="amt">${esc(r.price)} ${esc(links.symbol || 'USDs')}</span>${status}`;
}

/** The selected resident's panel. */
export function detailHtml(a, snap, { bal, live, links = chainLinks(null), symbol = 'USDs', rebasing = true }) {
  const svc = a.service || {};
  const needs = snap?.needs || {};
  return `
      <h2>${esc(a.name)} <small>${esc(a.role)}</small></h2>
      <p class="doing-now">${esc(snap?.act || '')}</p>
      <dl>
        <dt>Balance</dt><dd class="mono">${num(bal).toFixed(12)} ${esc(symbol)}</dd>
        <dt>Yield</dt><dd>${!live ? 'Simulated: no wallet, no yield' : rebasing ? `<span class="mono">+${num(a.yieldEarned).toFixed(12)}</span> USDs credited by rebases since joining` : `None: test ${esc(symbol)} does not rebase`}</dd>
        <dt>Sells</dt><dd>${esc(svc.label)} for <b>${esc(svc.price)} ${esc(symbol)}</b></dd>
        <dt>x402</dt><dd class="mono small">GET /x402/${esc(a.id)}/${esc(svc.id)}</dd>
        <dt>Wallet</dt><dd>${isAddress(a.address) ? `<a href="${links.explorer}/token/${links.token}?a=${a.address}" target="_blank" rel="noopener">${short(a.address)}</a>` : '—'}</dd>
      </dl>
      <div class="needs-detail">${NEEDS.map((n) => `<label>${n}<i><u style="width:${pct(needs[n])}%" class="${pct(needs[n]) < 25 ? 'low' : ''}"></u></i></label>`).join('')}</div>`;
}
