/**
 * The life block in the detail panel, between the HUD's needs and the mind
 * panel. Redraws only when something changed, so it can be scrolled and read.
 */
import { lifeHtml } from './life-html.js';

export class LifePanel {
  /**
   * @param {object} o
   * @param {(id: string) => object|null} o.lifeOf
   * @param {(id: string) => string} o.nameOf
   * @param {(id: string) => void} o.onSelect
   */
  constructor({ lifeOf, nameOf, onSelect }) {
    this.lifeOf = lifeOf;
    this.nameOf = nameOf;
    this.el = document.createElement('div');
    this.el.className = 'life';
    this.el.addEventListener('click', (e) => {
      const id = e.target.closest('[data-id]')?.dataset.id;
      if (id) onSelect(id);
    });
    document.getElementById('detail-body')?.after(this.el);
    this.last = '';
  }

  render(id) {
    const html = id ? lifeHtml(this.lifeOf(id), this.nameOf) : '';
    if (html === this.last) return;
    this.last = html;
    this.el.innerHTML = html;
    this.el.hidden = !html;
  }
}
