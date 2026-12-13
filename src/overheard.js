/**
 * "Overheard": a running log of what people on the square are saying, newest
 * first, with who said it and whether a free LLM or the scripted fallback
 * wrote it. Clicking a name selects that person. Builds its own panel and
 * styles, so it needs nothing from index.html or style.css.
 */

const CSS = `
.overheard { position: fixed; left: 502px; bottom: 34px; width: 380px; max-height: 38vh; display: flex; flex-direction: column;
  background: var(--glass, rgba(14, 12, 16, 0.62)); backdrop-filter: blur(14px) saturate(1.2); -webkit-backdrop-filter: blur(14px) saturate(1.2);
  border: 1px solid var(--line, rgba(255, 255, 255, 0.09)); border-radius: 14px; box-shadow: 0 12px 40px rgba(0, 0, 0, 0.35); z-index: 5; }
.overheard header { display: flex; align-items: baseline; justify-content: space-between; padding: 12px 14px 8px; cursor: pointer; }
.overheard h3 button { all: unset; cursor: pointer; border-radius: 4px; }
.overheard h3 button:focus-visible { outline: 2px solid var(--mint, #7cf2c8); outline-offset: 3px; }
.overheard h3 { margin: 0; font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--ink-3, rgba(243, 239, 232, 0.42)); font-weight: 600; }
.overheard header span { color: var(--ink-3, rgba(243, 239, 232, 0.42)); font-size: 11px; }
.overheard ol { list-style: none; margin: 0; padding: 0 8px 10px; overflow-y: auto; scrollbar-width: thin; }
.overheard li { padding: 7px 8px; border-radius: 9px; font-size: 12.5px; line-height: 1.38; color: var(--ink, #f3efe8); }
.overheard li + li { border-top: 1px solid rgba(255, 255, 255, 0.05); }
.overheard li.topic { padding: 9px 8px 3px; font-size: 10.5px; letter-spacing: 0.06em; text-transform: uppercase; color: var(--ink-3, rgba(243, 239, 232, 0.42)); border-top: 0; }
.overheard li.topic em { font-style: normal; color: var(--mint, #7cf2c8); }
.overheard li.topic .src { float: right; text-transform: none; letter-spacing: 0; opacity: 0.8; }
.overheard b { cursor: pointer; color: var(--mint, #7cf2c8); font-weight: 650; margin-right: 6px; }
.overheard b:hover { text-decoration: underline; }
.overheard.collapsed ol { display: none; }
.overheard li.fresh { animation: overheard-in 0.4s ease-out; }
@keyframes overheard-in { from { background: rgba(124, 242, 200, 0.14); } to { background: transparent; } }
@media (prefers-reduced-motion: reduce) { .overheard li.fresh { animation: none; } }
@media (max-width: 1100px) { .overheard { left: auto; right: 16px; bottom: auto; top: 50vh; width: 300px; max-height: 28vh; } }
@media (max-width: 900px) { .overheard { display: none; } }
`;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export class Overheard {
  constructor({ nameOf = (id) => id, onSelect = null, max = 60 } = {}) {
    this.nameOf = nameOf;
    this.onSelect = onSelect;
    this.max = max;
    this.count = { llm: 0, scripted: 0 };
    const style = document.createElement('style');
    style.dataset.module = 'overheard';
    style.textContent = CSS;
    document.head.appendChild(style);

    this.el = document.createElement('section');
    this.el.className = 'overheard';
    this.el.setAttribute('aria-label', 'Overheard conversations');
    this.el.innerHTML = '<header><h3><button type="button" aria-expanded="true" aria-controls="overheard-log">Overheard</button></h3><span class="meta">listening…</span></header><ol id="overheard-log" aria-live="polite"></ol>';
    this.list = this.el.querySelector('ol');
    this.meta = this.el.querySelector('.meta');
    // The whole header toggles for the mouse; the button inside makes it reachable by keyboard.
    const toggle = this.el.querySelector('h3 button');
    this.el.querySelector('header').addEventListener('click', () => {
      const collapsed = this.el.classList.toggle('collapsed');
      toggle.setAttribute('aria-expanded', String(!collapsed));
    });
    this.list.addEventListener('click', (e) => {
      const id = e.target?.dataset?.id;
      if (id) this.onSelect?.(id);
    });
    document.body.appendChild(this.el);
  }

  /** A conversation starts: add its heading. Lines arrive through line() as they are spoken. */
  begin(talk) {
    const llm = talk.source && talk.source !== 'scripted';
    this.count[llm ? 'llm' : 'scripted']++;
    const src = llm ? `AI · ${esc(String(talk.source).split(':').pop().replace(/^@cf\//, '').split('/').pop())}` : 'scripted';
    this.add(`<li class="topic fresh"><em>${esc(this.nameOf(talk.a))} &amp; ${esc(this.nameOf(talk.b))}</em> · ${esc(talk.topic || 'chatting')}<span class="src">${src}</span></li>`);
    this.meta.textContent = `${this.count.llm} AI · ${this.count.scripted} scripted`;
  }

  /** One spoken line. */
  line(l) {
    this.add(`<li class="fresh"><b data-id="${esc(l.id || l.speaker)}">${esc(this.nameOf(l.id || l.speaker))}</b>${esc(l.text)}</li>`);
  }

  /** Something worth noting that is not speech: a treat, a tip, a gift. */
  note(text) {
    this.add(`<li class="topic fresh">${esc(text)}</li>`);
  }

  add(html) {
    this.list.insertAdjacentHTML('afterbegin', html);
    while (this.list.children.length > this.max) this.list.lastElementChild.remove();
  }
}
