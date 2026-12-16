/**
 * What the selected person is thinking: their latest private thought, who
 * they like and dislike, and what they remember from tonight. Reads the brain
 * client's memory; renders into its own block inside the detail panel, below
 * the HUD's #detail-body, so the HUD can redraw its part freely.
 *
 * Below that, a box to talk to them: what you type goes to brain.reply(), and
 * they answer in character (free LLM, scripted when none is free).
 */
import { STALLS } from '../shared/world.js';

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
.mind-talk { margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--line, rgba(255, 255, 255, 0.09)); font-size: 12.5px; }
.mind-talk h4 { margin: 0 0 6px; font-size: 10.5px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--ink-3, rgba(243, 239, 232, 0.42)); font-weight: 600; }
.mind-talk ol { list-style: none; margin: 0 0 8px; padding: 0; max-height: 180px; overflow-y: auto; display: flex; flex-direction: column; gap: 5px; scrollbar-width: thin; }
.mind-talk li { max-width: 88%; padding: 6px 9px; border-radius: 11px; line-height: 1.35; overflow-wrap: anywhere; }
.mind-talk li.you { align-self: flex-end; background: rgba(124, 242, 200, 0.16); color: var(--ink, #f3efe8); border-bottom-right-radius: 3px; }
.mind-talk li.them { align-self: flex-start; background: rgba(255, 255, 255, 0.07); color: var(--ink, #f3efe8); border-bottom-left-radius: 3px; }
.mind-talk li.wait { color: var(--ink-3, rgba(243, 239, 232, 0.42)); background: none; padding-left: 2px; }
.mind-talk form { display: flex; gap: 6px; }
.mind-talk input { flex: 1; min-width: 0; font: inherit; color: var(--ink, #f3efe8); background: rgba(0, 0, 0, 0.28); border: 1px solid var(--line, rgba(255, 255, 255, 0.12)); border-radius: 9px; padding: 7px 9px; }
.mind-talk input:focus-visible, .mind-talk button:focus-visible { outline: 2px solid var(--mint, #7cf2c8); outline-offset: 1px; }
.mind-talk button { font: inherit; font-weight: 650; color: #0c0b0e; background: var(--mint, #7cf2c8); border: 0; border-radius: 9px; padding: 0 12px; cursor: pointer; }
.mind-talk button:disabled, .mind-talk input:disabled { opacity: 0.55; cursor: wait; }
.mind-talk .src { margin-top: 5px; font-size: 10.5px; color: var(--ink-3, rgba(243, 239, 232, 0.42)); min-height: 1em; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
`;

const STALL_LIST = STALLS.map((s) => `${s.service.label} (${s.service.price} USDs)`);

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const feeling = (v) => (v > 40 ? 'close' : v > 12 ? 'likes' : v < -25 ? 'dislikes' : v < -5 ? 'wary of' : 'knows');

export class Mind {
  /**
   * @param {object} opts
   * @param {(id: string) => object} [opts.agentOf]  what is known about a person: {id, name, role, needs, act, …}
   * @param {(id: string) => *} [opts.whoOf]  identity of whoever holds the id now (a visitor slot is reused)
   * @param {() => number} [opts.hourOf]  the sim's hour
   * @param {(id: string) => boolean} [opts.hasLife]  true for residents whose friendships the simulation keeps
   * @param {(id: string, said: string, reply: object) => void} [opts.onExchange]  after each answer
   */
  constructor({ brain = null, nameOf = (id) => id, onSelect = null, agentOf = null, whoOf = null, hourOf = null, onExchange = null, hasLife = null } = {}) {
    this.brain = brain;
    this.nameOf = nameOf;
    this.onSelect = onSelect;
    this.agentOf = agentOf;
    this.whoOf = whoOf;
    this.hourOf = hourOf;
    this.onExchange = onExchange;
    this.hasLife = hasLife;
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
    this.info = document.createElement('div');
    this.talk = this.buildTalk();
    this.el.append(this.info, this.talk);
    const body = document.getElementById('detail-body');
    body?.after(this.el);
    this.last = '';
    this.id = null; // who the talk box is for
    this.token = undefined;
    this.waiting = false;
    this.shown = -1; // chat turns on screen
  }

  buildTalk() {
    const el = document.createElement('div');
    el.className = 'mind-talk';
    el.hidden = true;
    el.innerHTML = `<h4 id="mind-talk-h">Talk</h4><ol aria-live="polite" aria-labelledby="mind-talk-h"></ol>
      <form autocomplete="off"><label class="sr-only" for="mind-say">Say something</label>
      <input id="mind-say" name="say" maxlength="200" enterkeyhint="send" placeholder="Say something…"><button type="submit">Say</button></form>
      <div class="src" aria-hidden="true"></div>`;
    this.log = el.querySelector('ol');
    this.form = el.querySelector('form');
    this.input = el.querySelector('input');
    this.button = el.querySelector('button');
    this.src = el.querySelector('.src');
    // Typing here is talking, not steering: keep keys away from camera and play-mode controls.
    for (const type of ['keydown', 'keyup', 'keypress']) this.input.addEventListener(type, (e) => e.stopPropagation());
    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      this.say(this.input.value);
    });
    return el;
  }

  /** Point the talk box at someone (or nobody). Keeps what is being typed while the same person stays selected. */
  setTalk(id) {
    const token = id ? this.whoOf?.(id) : undefined;
    if (id === this.id && token === this.token) return;
    this.id = id;
    this.token = token;
    this.shown = -1;
    this.waiting = false;
    const can = !!id && id !== 'you' && !!this.brain;
    this.talk.hidden = !can;
    if (!can) return;
    this.input.value = '';
    this.input.disabled = false;
    this.button.disabled = false;
    this.input.placeholder = `Say something to ${this.nameOf(id)}…`;
    this.src.textContent = '';
    this.renderChat();
  }

  renderChat() {
    if (!this.id || !this.brain?.chatOf) return;
    const turns = this.brain.chatOf(this.id);
    const n = turns.length + (this.waiting ? 1 : 0);
    if (n === this.shown) return;
    this.shown = n;
    const name = esc(this.nameOf(this.id));
    this.log.innerHTML = turns.map((t) => `<li class="${t.who === 'you' ? 'you' : 'them'}"><span class="sr-only">${t.who === 'you' ? 'You' : name}: </span>${esc(t.text)}</li>`).join('')
      + (this.waiting ? `<li class="wait">${name} is thinking…</li>` : '');
    this.log.scrollTop = this.log.scrollHeight;
  }

  async say(text) {
    const said = String(text || '').trim();
    const id = this.id;
    if (!said || !id || this.waiting || !this.brain?.reply) return;
    const token = this.token;
    this.waiting = true;
    this.input.value = '';
    this.input.disabled = true;
    this.button.disabled = true;
    this.renderChat();
    const agent = { id, ...(this.agentOf?.(id) || {}) };
    const r = await this.brain.reply(agent, said, {
      hour: this.hourOf?.(),
      place: 'the square',
      stalls: STALL_LIST,
      from: 'a visitor',
      token,
    });
    // The panel may have moved on to someone else meanwhile.
    if (this.id !== id || this.token !== token) return;
    this.waiting = false;
    this.input.disabled = false;
    this.button.disabled = false;
    this.src.textContent = r.filtered ? 'Kept out of the story.' : r.source === 'scripted' ? 'Scripted answer: the free LLMs are busy.' : `Answered by ${String(r.source).split(':').pop().split('/').pop()}`;
    this.renderChat();
    this.input.focus({ preventScroll: true });
    this.onExchange?.(id, said, r);
  }

  setBrain(brain) {
    this.brain = brain;
    this.id = undefined;
  }

  render(id) {
    this.setTalk(id || null);
    if (!id || !this.brain) {
      if (this.last) this.info.innerHTML = '';
      this.last = '';
      return;
    }
    this.renderChat();
    const thought = this.brain.thoughtOf(id);
    // Residents' feelings for each other are the simulation's, shown above with their inner life.
    const known = this.hasLife?.(id);
    const rels = this.brain.relationshipsOf(id).filter((r) => !known || !this.hasLife(r.with)).slice(0, 6);
    const mems = this.brain.memoriesOf(id).slice(-6).reverse();
    const html = `
      <h4>Thinking</h4>
      ${thought ? `<div class="thought">“${esc(thought)}”</div>` : '<div class="empty">Nothing on their mind yet.</div>'}
      ${known && !rels.length ? '' : `<h4>${known ? 'Visitors met' : 'People'}</h4>`}
      ${rels.length ? rels.map((r) => {
        const w = Math.min(50, Math.abs(r.affinity) / 2);
        return `<div class="rel"${r.with === 'you' ? '' : ` data-id="${esc(r.with)}"`} title="${feeling(r.affinity)} ${esc(this.nameOf(r.with))}"><b>${esc(this.nameOf(r.with))}</b><i><u class="${r.affinity < 0 ? 'neg' : ''}" style="${r.affinity < 0 ? `right:50%;left:auto;width:${w}%` : `width:${w}%`}"></u></i><span>${r.affinity > 0 ? '+' : ''}${r.affinity}</span></div>`;
      }).join('') : known ? '' : '<div class="empty">Has not talked to anyone yet.</div>'}
      <h4>Tonight</h4>
      ${mems.length ? `<ul>${mems.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>` : '<div class="empty">The night is young.</div>'}`;
    if (html !== this.last) {
      this.info.innerHTML = html;
      this.last = html;
    }
  }
}
