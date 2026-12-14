/**
 * Speech bubbles over people's heads.
 *
 * When two people start chatting the sim emits 'chat' and both get a typing
 * bubble ("…") while their conversation is written. When the 'talk' event
 * arrives, its lines play one by one over the speakers' heads, each held for a
 * time that suits its length, and fade out. Styles are injected here so this
 * module stands alone.
 */
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

/** How long a line stays up: the sim paces chats with the same formula. */
export const lineSeconds = (text) => 1.2 + 0.06 * String(text).length;

const CSS = `
.bubble { position: relative; transform: translateY(-6px); max-width: 220px; padding: 7px 10px; border-radius: 13px;
  background: rgba(250, 247, 240, 0.96); color: #121015; font: 500 12.5px/1.32 var(--font, system-ui, sans-serif);
  box-shadow: 0 6px 22px rgba(0, 0, 0, 0.45); pointer-events: none; opacity: 0; transition: opacity 0.25s, transform 0.25s;
  text-align: left; white-space: normal; }
.bubble.on { opacity: 1; transform: translateY(-12px); }
.bubble::after { content: ''; position: absolute; left: 50%; bottom: -6px; margin-left: -6px; border: 6px solid transparent;
  border-bottom: 0; border-top-color: rgba(250, 247, 240, 0.96); }
.bubble.typing { padding: 6px 12px; font-weight: 700; letter-spacing: 2px; color: #6b6570; }
.bubble.typing span { animation: bubble-dot 1.2s infinite; }
.bubble.typing span:nth-child(2) { animation-delay: 0.2s; }
.bubble.typing span:nth-child(3) { animation-delay: 0.4s; }
@keyframes bubble-dot { 0%, 60%, 100% { opacity: 0.25; } 30% { opacity: 1; } }
@media (prefers-reduced-motion: reduce) {
  .bubble { transition: none; transform: none; }
  .bubble.typing span { animation: none; opacity: 0.6; }
}
.bubble .who { display: block; font-size: 10px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: #8a5cf6; margin-bottom: 1px; }
.bubble.thought { background: rgba(30, 28, 36, 0.88); color: #e9e4f5; font-style: italic; }
.bubble.thought::after { border-top-color: rgba(30, 28, 36, 0.88); }
`;

let styled = false;
function injectStyles() {
  if (styled || typeof document === 'undefined') return;
  styled = true;
  const el = document.createElement('style');
  el.dataset.module = 'bubbles';
  el.textContent = CSS;
  document.head.appendChild(el);
}

export class Bubbles {
  /** @param {(id: string) => {group: import('three').Object3D, info: {name: string}} | undefined} lookup */
  constructor(lookup) {
    injectStyles();
    this.lookup = lookup;
    this.slots = new Map(); // id → { obj, el, until, typing, who }
    this.queue = []; // { at, id, who, text, emote, hold }
    this.t = 0;
    this.maxVisible = 10;
  }

  slot(id) {
    let s = this.slots.get(id);
    if (s) return s;
    const r = this.lookup(id);
    if (!r?.group) return null;
    const el = document.createElement('div');
    el.className = 'bubble';
    const obj = new CSS2DObject(el);
    obj.position.set(0, 2.45, 0);
    obj.center.set(0.5, 1);
    r.group.add(obj);
    s = { obj, el, until: 0, typing: false };
    this.slots.set(id, s);
    return s;
  }

  /**
   * Who currently wears this id. A visitor slot keeps its id and avatar for every new
   * arrival but gets a fresh info object (see Person.restyle), so identity changes
   * when the person does.
   */
  who(id) {
    return this.lookup(id)?.info ?? null;
  }

  show(id, html, seconds, cls = '') {
    const s = this.slot(id);
    if (!s) return;
    s.who = this.who(id);
    s.el.className = `bubble ${cls}`;
    s.el.innerHTML = html;
    s.until = this.t + seconds;
    s.typing = cls.includes('typing');
    // Next frame, so the fade-in transition runs.
    requestAnimationFrame(() => s.el.classList.add('on'));
  }

  hide(id) {
    const s = this.slots.get(id);
    if (!s) return;
    s.el.classList.remove('on');
    s.until = 0;
    s.typing = false;
  }

  /** Both people are about to talk: show a typing bubble until the lines arrive. */
  typing(a, b) {
    for (const id of [a, b]) this.show(id, '<span>•</span><span>•</span><span>•</span>', 14, 'typing');
  }

  /** Play a conversation: {a, b, lines:[{speaker, text, emote}]}. Returns its length in seconds. */
  play(talk) {
    const start = this.t;
    let at = start;
    for (const id of [talk.a, talk.b]) {
      const s = this.slots.get(id);
      if (s?.typing) this.hide(id);
    }
    for (const line of talk.lines || []) {
      const hold = lineSeconds(line.text);
      this.queue.push({ at, id: line.speaker, who: this.who(line.speaker), text: line.text, emote: line.emote, hold });
      at += hold + 0.25;
    }
    return at - start;
  }

  /** One line said right now, outside a conversation (a resident answering someone). Not sent to onLine. */
  say(id, text) {
    this.queue = this.queue.filter((q) => q.id !== id);
    this.show(id, esc(text), lineSeconds(text) + 1.5);
  }

  /** A private thought, shown in a dark bubble (for the selected person). */
  thought(id, text, seconds = 4) {
    this.show(id, esc(text), seconds, 'thought');
  }

  update(dt) {
    this.t += dt;
    for (let i = 0; i < this.queue.length; ) {
      const q = this.queue[i];
      if (q.at <= this.t) {
        this.queue.splice(i, 1);
        // The speaker left and someone new took their slot: their lines go with them.
        if (q.who && this.who(q.id) !== q.who) continue;
        this.show(q.id, esc(q.text), q.hold);
        this.onLine?.(q);
      } else i++;
    }
    for (const [id, s] of this.slots) if (s.until && (s.until <= this.t || (s.who && this.who(id) !== s.who))) this.hide(id);
  }

  clear(id) {
    this.queue = this.queue.filter((q) => q.id !== id);
    this.hide(id);
  }
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}
