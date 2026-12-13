/**
 * What the selected person is thinking: their latest private thought, who
 * they like and dislike, and what they remember from tonight. Reads the brain
 * client's memory; renders into its own block inside the detail panel, below
 * the HUD's #detail-body, so the HUD can redraw its part freely.
 */

const CSS = `
.mind { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--line, rgba(255, 255, 255, 0.09)); font-size: 12.5px; }
.mind h4 { margin: 10px 0 5px; font-size: 10.5px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--ink-3, rgba(243, 239, 232, 0.42)); font-weight: 600; }
.mind h4:first-child { margin-top: 0; }
.mind .thought { font-style: italic; color: var(--ink, #f3efe8); background: rgba(138, 92, 246, 0.14); border-radius: 10px; padding: 7px 10px; }
.mind ul { list-style: none; margin: 0; padding: 0; }
.mind li { padding: 3px 0; color: var(--ink-2, rgba(243, 239, 232, 0.66)); }
.mind .rel { display: grid; grid-template-columns: 70px 1fr 34px; align-items: center; gap: 8px; cursor: pointer; }
.mind .rel i { height: 5px; border-radius: 3px; background: rgba(255, 255, 255, 0.08); position: relative; overflow: hidden; }
.mind .rel u { position: absolute; top: 0; bottom: 0; left: 50%; background: var(--mint, #7cf2c8); }
.mind .rel u.neg { background: var(--rose, #ff7a8a); }
.mind .rel span { text-align: right; font-family: var(--mono, monospace); font-size: 11px; color: var(--ink-3, rgba(243, 239, 232, 0.42)); }
.mind .empty { color: var(--ink-3, rgba(243, 239, 232, 0.42)); }
`;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const feeling = (v) => (v > 40 ? 'close' : v > 12 ? 'likes' : v < -25 ? 'dislikes' : v < -5 ? 'wary of' : 'knows');

export class Mind {
  constructor({ brain = null, nameOf = (id) => id, onSelect = null } = {}) {
    this.brain = brain;
    this.nameOf = nameOf;
    this.onSelect = onSelect;
    const style = document.createElement('style');
    style.dataset.module = 'mind';
    style.textContent = CSS;
    document.head.appendChild(style);
    this.el = document.createElement('div');
    this.el.className = 'mind';
    this.el.addEventListener('click', (e) => {
      const id = e.target.closest('[data-id]')?.dataset.id;
      if (id) this.onSelect?.(id);
    });
    const body = document.getElementById('detail-body');
    body?.after(this.el);
    this.last = '';
  }

  setBrain(brain) {
    this.brain = brain;
  }

  render(id) {
    if (!id || !this.brain) {
      if (this.last) this.el.innerHTML = '';
      this.last = '';
      return;
    }
    const thought = this.brain.thoughtOf(id);
    const rels = this.brain.relationshipsOf(id).slice(0, 6);
    const mems = this.brain.memoriesOf(id).slice(-6).reverse();
    const html = `
      <h4>Thinking</h4>
      ${thought ? `<div class="thought">“${esc(thought)}”</div>` : '<div class="empty">Nothing on their mind yet.</div>'}
      <h4>People</h4>
      ${rels.length ? rels.map((r) => {
        const w = Math.min(50, Math.abs(r.affinity) / 2);
        return `<div class="rel" data-id="${esc(r.with)}" title="${feeling(r.affinity)} ${esc(this.nameOf(r.with))}"><b>${esc(this.nameOf(r.with))}</b><i><u class="${r.affinity < 0 ? 'neg' : ''}" style="${r.affinity < 0 ? `right:50%;left:auto;width:${w}%` : `width:${w}%`}"></u></i><span>${r.affinity > 0 ? '+' : ''}${r.affinity}</span></div>`;
      }).join('') : '<div class="empty">Has not talked to anyone yet.</div>'}
      <h4>Tonight</h4>
      ${mems.length ? `<ul>${mems.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>` : '<div class="empty">The night is young.</div>'}`;
    if (html !== this.last) {
      this.el.innerHTML = html;
      this.last = html;
    }
  }
}
