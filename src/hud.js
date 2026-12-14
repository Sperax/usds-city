/**
 * Heads-up display: mode, live stats, resident cards with balances and yield,
 * the x402 receipt feed, and the selected resident's details.
 *
 * Money shown here is never inflated. Live mode shows on-chain balances and
 * the yield actually credited by USDs rebases; between rebases the balance is
 * drawn ticking at the live APR and labelled as accruing. Simulations say so.
 */
import { NEEDS } from '../shared/world.js';
import { chainLinks, detailHtml, esc, num, receiptHtml } from './hud-html.js';

const $ = (sel, root = document) => root.querySelector(sel);
/** Find a child by data attribute without building a selector from server data. */
const byData = (root, key, value) => [...root.children].find((el) => el.dataset[key] === String(value)) || null;
const YEAR_MS = 365 * 86400 * 1000;

export class Hud {
  constructor() {
    this.state = null;
    this.agents = new Map();
    this.pending = new Map();
    this.selected = null;
    this.baseAt = performance.now();
    this.names = {};
    this.onSelect = null;
    $('#feed-toggle')?.addEventListener('click', (e) => {
      const collapsed = document.body.classList.toggle('feed-collapsed');
      e.currentTarget.setAttribute('aria-expanded', String(!collapsed));
    });
    $('#close-detail')?.addEventListener('click', () => this.onSelect?.(null));
    // Escape closes the resident panel, unless focus is in a text field.
    addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.selected && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) this.onSelect?.(null);
    });
  }

  setState(state) {
    const first = !this.state;
    this.state = state;
    this.baseAt = performance.now();
    for (const a of state.agents) this.names[a.id] = a.name;
    if (first) {
      this.renderRoster();
      this.renderFeed(state.receipts || []);
    }
    this.renderStatus();
    for (const a of state.agents) this.agents.set(a.id, { ...this.agents.get(a.id), ...a });
  }

  renderStatus() {
    const s = this.state;
    const badge = $('#mode');
    const labels = {
      live: ['LIVE', 'Real USDs on Arbitrum One'],
      testnet: ['TESTNET', 'Test USDC on Arbitrum Sepolia, no real money'],
      sim: ['SIMULATION', 'Server simulation, no real money'],
      offline: ['OFFLINE SIM', 'Local simulation, no real money'],
    };
    const shown = s.mode === 'live' && s.network?.testnet ? 'testnet' : s.mode;
    const [tag, sub] = labels[shown] || labels.offline;
    badge.className = `mode mode-${shown}`;
    badge.innerHTML = `<i></i>${tag}<small>${sub}</small>`;
    $('#note').textContent = s.note || '';
    $('#note').hidden = !s.note;
    const apr = s.chain?.apr;
    $('#stat-apr').textContent = apr == null || !Number.isFinite(Number(apr)) ? '—' : `${Number(apr).toFixed(2)}%`;
    const visitorPaid = s.visitorPaymentsToday ?? 0;
    $('#stat-paid').textContent = `${(s.paymentsToday ?? 0) + visitorPaid}`;
    $('#stat-paid').title = visitorPaid ? `${s.paymentsToday ?? 0} between residents, ${visitorPaid} from visitors` : '';
    $('#stat-rail').textContent = s.governor ? s.governor : 'open';
    $('#stat-gas').textContent = s.chain?.facilitatorEth ? `${Number(s.chain.facilitatorEth).toFixed(5)} ETH` : '—';
    $('#row-gas').hidden = s.mode !== 'live';
  }

  renderRoster() {
    const list = $('#roster');
    list.innerHTML = '';
    for (const a of this.state.agents) {
      const el = document.createElement('button');
      el.className = 'card';
      el.dataset.id = a.id;
      el.innerHTML = `
        <div class="card-top"><b>${esc(a.name)}</b><span>${esc(a.role)}</span></div>
        <div class="money"><span class="bal">—</span><span class="unit">USDs</span></div>
        <div class="yield"><span class="y">—</span></div>
        <div class="needs">${NEEDS.map((n) => `<i data-n="${n}" title="${n}"><u></u></i>`).join('')}</div>
        <div class="doing"></div>`;
      el.addEventListener('click', () => this.onSelect?.(a.id));
      list.appendChild(el);
    }
  }

  /** Balance to draw now: last known balance, plus accrual at the live APR since then. */
  displayBalance(a) {
    const bal = Number(a.balance || 0);
    const apr = this.state?.chain?.apr == null ? null : num(this.state.chain.apr, null);
    if (apr == null) return { bal, accruing: 0 };
    const since = performance.now() - this.baseAt;
    const accruing = bal * (apr / 100) * (since / YEAR_MS);
    return { bal: bal + accruing, accruing };
  }

  tick(snapAgents) {
    if (!this.state) return;
    const live = this.state.mode === 'live';
    for (const a of this.state.agents) {
      const card = byData($('#roster'), 'id', a.id);
      if (!card) continue;
      const { bal } = this.displayBalance(a);
      card.querySelector('.bal').textContent = bal.toFixed(9);
      const earned = Number(a.yieldEarned || 0);
      card.querySelector('.y').textContent = live
        ? `+${earned.toFixed(9)} earned on-chain`
        : num(this.state.chain?.apr, null) != null ? `accruing at ${num(this.state.chain.apr).toFixed(2)}% (projected)` : 'yield needs the live server';
      const snap = snapAgents?.get(a.id);
      if (snap?.needs) {
        for (const n of NEEDS) {
          const v = Math.max(0, Math.min(100, num(snap.needs[n])));
          const u = card.querySelector(`i[data-n="${n}"] u`);
          u.style.width = `${v}%`;
          u.className = v < 25 ? 'low' : v < 50 ? 'mid' : '';
        }
        card.querySelector('.doing').textContent = snap.act || '';
        card.classList.toggle('paying', snap.state === 'pay');
      }
      card.classList.toggle('selected', this.selected === a.id);
    }
    if (this.selected) this.renderDetail(snapAgents?.get(this.selected));
  }

  select(id) {
    this.selected = id;
    $('#detail').hidden = !id;
  }

  renderDetail(snap) {
    const a = this.state.agents.find((x) => x.id === this.selected);
    if (!a) {
      // Visitors are not on the roster: show who they are and what they are up to.
      const v = this.visitorInfo?.(this.selected);
      $('#detail-body').innerHTML = v ? `<h2>${esc(v.name)} <small>${esc(v.role || 'Visitor')}</small></h2><p class="doing-now">${esc(snap?.act || v.act || '')}</p>` : '';
      return;
    }
    const { bal } = this.displayBalance(a);
    const net = this.state.network;
    $('#detail-body').innerHTML = detailHtml(a, snap, { bal, live: this.state.mode === 'live', links: chainLinks(net), symbol: net?.asset?.symbol || 'USDs', rebasing: !net?.testnet });
  }

  // ── Feed ───────────────────────────────────────────────────

  renderFeed(receipts) {
    const feed = $('#feed-list');
    feed.innerHTML = '';
    for (const r of receipts.slice(-14)) feed.prepend(this.feedRow(r));
  }

  feedRow(r, pendingKey) {
    const li = document.createElement('li');
    li.innerHTML = receiptHtml(r, this.names, Boolean(pendingKey), { ...chainLinks(this.state?.network), symbol: this.state?.network?.asset?.symbol });
    if (pendingKey) li.dataset.key = pendingKey;
    return li;
  }

  event(e) {
    const feed = $('#feed-list');
    const key = `${e.buyer}:${e.seller}`;
    if (e.type === 'pay:start') {
      const svc = this.state?.agents.find((a) => a.id === e.seller)?.service;
      feed.prepend(this.feedRow({ ...e, label: e.label || svc?.label }, key));
    } else if (e.type === 'pay:ok' || e.type === 'pay:fail') {
      const svc = this.state?.agents.find((a) => a.id === e.seller)?.service;
      const row = this.feedRow({ ...e, label: e.label || svc?.label, ok: e.type === 'pay:ok' });
      const old = byData(feed, 'key', key);
      if (old) old.replaceWith(row);
      else feed.prepend(row);
      // Reflect the transfer immediately; the next state message brings the chain's figures.
      if (e.type === 'pay:ok' && this.state) {
        const p = Number(e.price);
        for (const a of this.state.agents) {
          if (a.id === e.buyer && !e.visitor) a.balance = String(Number(a.balance) - p);
          if (a.id === e.seller) a.balance = String(Number(a.balance) + p);
        }
      }
    }
    while (feed.children.length > 30) feed.lastChild.remove();
  }

  clock(hour) {
    const h = Math.floor(hour);
    const m = Math.floor((hour - h) * 60);
    $('#stat-clock').textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
}
