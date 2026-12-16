/**
 * "Overheard": a running log of what people on the square are saying, newest
 * first, with who said it and whether a free LLM or the scripted fallback
 * wrote it. Clicking a name selects that person. Builds its own panel and
 * styles, so it needs nothing from index.html or style.css.
 *
 * Each conversation can be shared (a card image plus a link that carries the
 * conversation), a shared link opens pinned at the top, and residents can
 * read their lines aloud (Voices, off by default).
 */
import { decodeTalk, shareTalk } from './share.js';
import { Voices } from './voices.js';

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
.overheard .tools { display: flex; align-items: baseline; gap: 10px; }
.overheard .tools button, .overheard li .share { all: unset; cursor: pointer; font-size: 11px; color: var(--ink-3, rgba(243, 239, 232, 0.42)); border-radius: 4px; }
.overheard .tools button[aria-pressed="true"] { color: var(--mint, #7cf2c8); }
.overheard .tools button:hover, .overheard li .share:hover { color: var(--ink, #f3efe8); }
.overheard .tools button:focus-visible, .overheard li .share:focus-visible { outline: 2px solid var(--mint, #7cf2c8); outline-offset: 2px; }
.overheard li .share { float: right; margin-left: 8px; text-transform: none; letter-spacing: 0; }
.overheard .pinned { margin: 0 8px 8px; padding: 10px 10px 6px; border-radius: 11px; background: rgba(124, 242, 200, 0.09); border: 1px solid rgba(124, 242, 200, 0.25); font-size: 12.5px; }
.overheard .pinned h4 { margin: 0 0 6px; font-size: 10.5px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--mint, #7cf2c8); display: flex; justify-content: space-between; gap: 8px; }
.overheard .pinned h4 button { all: unset; cursor: pointer; color: var(--ink-3, rgba(243, 239, 232, 0.42)); }
.overheard .pinned h4 button:focus-visible { outline: 2px solid var(--mint, #7cf2c8); }
.overheard .pinned p { margin: 0 0 5px; line-height: 1.38; color: var(--ink, #f3efe8); }
.overheard .pinned p b { color: var(--mint, #7cf2c8); margin-right: 6px; }
.overheard .pinned p.b1 b { color: #ffb54a; }
.overheard .toast { margin: 0 14px 6px; font-size: 11px; color: var(--mint, #7cf2c8); min-height: 0; }
.overheard .toast:empty { display: none; }
/* A shared link should show its conversation on phones too. */
@media (max-width: 900px) { .overheard.has-pinned { display: flex; left: 12px; right: 12px; width: auto; top: auto; bottom: 12px; max-height: 46vh; } }
`;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const srcLabel = (source) => {
  const llm = source && source !== 'scripted';
  return llm ? `AI · ${String(source).split(':').pop().replace(/^@cf\//, '').split('/').pop()}` : 'scripted';
};

export class Overheard {
  constructor({ nameOf = (id) => id, onSelect = null, max = 60, voices = new Voices() } = {}) {
    this.nameOf = nameOf;
    this.onSelect = onSelect;
    this.max = max;
    this.voices = voices;
    this.count = { llm: 0, scripted: 0 };
    this.talks = new Map(); // share key → talk in share shape
    this.nextKey = 1;
    const style = document.createElement('style');
    style.dataset.module = 'overheard';
    style.textContent = CSS;
    document.head.appendChild(style);

    this.el = document.createElement('section');
    this.el.className = 'overheard';
    this.el.setAttribute('aria-label', 'Overheard conversations');
    this.el.innerHTML = `<header><h3><button type="button" aria-expanded="true" aria-controls="overheard-log">Overheard</button></h3>
      <span class="tools"><span class="meta">listening…</span>${voices.supported ? `<button type="button" class="voices" aria-pressed="${voices.on}" title="Read the conversations aloud">Voices ${voices.on ? 'on' : 'off'}</button>` : ''}</span></header>
      <div class="toast" role="status"></div><ol id="overheard-log" aria-live="polite"></ol>`;
    this.list = this.el.querySelector('ol');
    this.meta = this.el.querySelector('.meta');
    this.toast = this.el.querySelector('.toast');
    // The whole header toggles for the mouse; the button inside makes it reachable by keyboard.
    const toggle = this.el.querySelector('h3 button');
    this.el.querySelector('header').addEventListener('click', (e) => {
      if (e.target.closest('.tools button')) return;
      const collapsed = this.el.classList.toggle('collapsed');
      toggle.setAttribute('aria-expanded', String(!collapsed));
    });
    const vb = this.el.querySelector('.voices');
    vb?.addEventListener('click', () => {
      voices.set(!voices.on);
      vb.setAttribute('aria-pressed', String(voices.on));
      vb.textContent = `Voices ${voices.on ? 'on' : 'off'}`;
      if (voices.on) voices.speak('Overheard', 'Voices on.');
    });
    this.el.addEventListener('click', (e) => {
      const share = e.target.closest?.('[data-share]');
      if (share) return this.share(share.dataset.share);
      if (e.target.closest?.('.pinned [data-close]')) return this.unpin();
      const id = e.target?.dataset?.id;
      if (id) this.onSelect?.(id);
    });
    document.body.appendChild(this.el);
    this.pinFromUrl();
  }

  /** A link with ?talk=… opens with that conversation pinned at the top. */
  pinFromUrl() {
    let code = null;
    try {
      code = new URLSearchParams(location.search).get('talk');
    } catch {
      // No readable address: nothing to pin.
    }
    const t = code && decodeTalk(code);
    if (!t) return;
    const key = `p${this.nextKey++}`;
    this.talks.set(key, t);
    this.pinned = document.createElement('div');
    this.pinned.className = 'pinned';
    this.pinned.innerHTML = `<h4><span>Shared with you · ${esc(t.names[0])} &amp; ${esc(t.names[1])}${t.topic ? ` · ${esc(t.topic)}` : ''}</span><span><button type="button" data-share="${key}">Share</button> · <button type="button" data-close aria-label="Close the shared conversation">Close</button></span></h4>`
      + t.lines.map((l) => `<p class="b${l.s}"><b>${esc(t.names[l.s])}</b>${esc(l.text)}</p>`).join('');
    this.list.before(this.pinned);
    this.el.classList.add('has-pinned');
  }

  unpin() {
    this.pinned?.remove();
    this.pinned = null;
    this.el.classList.remove('has-pinned');
    // Drop ?talk= so a reload does not bring it back.
    try {
      const u = new URL(location.href);
      u.searchParams.delete('talk');
      history.replaceState(history.state, '', u);
    } catch {
      // The address cannot be changed here: the link stays as it is.
    }
  }

  async share(key) {
    const t = this.talks.get(key);
    if (!t) return;
    this.say('Making the card…');
    let status = 'failed';
    try {
      // A link from a dev server would lead nowhere for whoever receives it.
      const local = /^(localhost|127\.|\[::1\]|0\.0\.0\.0)/.test(location.hostname) || !location.protocol.startsWith('http');
      status = await shareTalk(t, local ? undefined : `${location.origin}${location.pathname}`);
    } catch {
      // Reported below as failed.
    }
    this.say({ shared: 'Shared.', downloaded: 'Card saved, link copied.', cancelled: '', failed: 'Could not share this one.' }[status] ?? '');
  }

  say(text) {
    this.toast.textContent = text;
    clearTimeout(this.toastTimer);
    if (text) this.toastTimer = setTimeout(() => (this.toast.textContent = ''), 4000);
  }

  remember(talk) {
    const key = `t${this.nextKey++}`;
    this.talks.set(key, talk);
    while (this.talks.size > this.max) this.talks.delete(this.talks.keys().next().value);
    return key;
  }

  /** A conversation starts: add its heading. Lines arrive through line() as they are spoken. */
  begin(talk) {
    const llm = talk.source && talk.source !== 'scripted';
    this.count[llm ? 'llm' : 'scripted']++;
    const names = [this.nameOf(talk.a), this.nameOf(talk.b)];
    const key = this.remember({
      names,
      topic: talk.topic,
      source: talk.source,
      lines: (talk.lines || []).map((l) => ({ s: l.speaker === talk.b ? 1 : 0, text: l.text })),
    });
    this.add(`<li class="topic fresh"><em>${esc(names[0])} &amp; ${esc(names[1])}</em> · ${esc(talk.topic || 'chatting')}<button type="button" class="share" data-share="${key}" aria-label="Share this conversation between ${esc(names[0])} and ${esc(names[1])}">Share</button><span class="src">${esc(srcLabel(talk.source))}</span></li>`);
    this.meta.textContent = `${this.count.llm} AI · ${this.count.scripted} scripted`;
  }

  /** One spoken line. */
  line(l) {
    const id = l.id || l.speaker;
    const name = this.nameOf(id);
    // You are not a person on the square to select (unless play mode puts you there).
    const tag = id === 'you' ? `<b>${esc(name)}</b>` : `<b data-id="${esc(id)}">${esc(name)}</b>`;
    this.add(`<li class="fresh">${tag}${esc(l.text)}</li>`);
    this.voices?.speak(name, l.text);
  }

  /** Someone talked to a resident: what they said and the answer, shareable like any conversation. */
  chat(id, said, r) {
    const you = this.nameOf('you');
    const name = this.nameOf(id);
    const lines = [{ s: 0, text: r.filtered ? '…' : said }, { s: 1, text: r.text }];
    const key = this.remember({ names: [you, name], topic: 'a word with you', source: r.source, lines });
    this.add(`<li class="topic fresh"><em>${esc(you)} &amp; ${esc(name)}</em> · chat<button type="button" class="share" data-share="${key}" aria-label="Share your chat with ${esc(name)}">Share</button><span class="src">${esc(srcLabel(r.source))}</span></li>`);
    this.add(`<li class="fresh"><b>${esc(you)}</b>${esc(lines[0].text)}</li>`);
    this.add(`<li class="fresh"><b data-id="${esc(id)}">${esc(name)}</b>${esc(r.text)}</li>`);
    this.voices?.speak(name, r.text);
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
