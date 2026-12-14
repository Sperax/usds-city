/**
 * Play mode: step into the square as your own three.ws avatar.
 *
 * Walk around in third person, first person or the free camera, buy from the
 * stalls with a simulated wallet, and give the residents and visitors orders
 * like in a game: click someone (or aim at them in first person) and pick an
 * order, or type one ("Mara, follow me", "everyone dance", "Kofi, get me a
 * croissant"). Orders go through the simulation's command() API, so anything
 * that costs money uses the same rails and checks as everything else.
 *
 * Needs the simulation to run in this browser (the offline sim the public
 * site uses). It injects its own markup and styles.
 */
import * as THREE from 'three';
import { BENCHES, FIRE_PIT, STALLS, THREE_WS, WALK_RADIUS } from '../shared/world.js';
import { Resident } from './residents.js';
import { Errands } from './errands.js';

const params = new URLSearchParams(location.search);
const STORE = 'usds-city:player';
const ERRAND_STORE = 'usds-city:errands';
/** localStorage that never throws: private modes, sandboxed frames and corrupt values all read as empty. */
const storage = {
  get(key) {
    try {
      return JSON.parse(localStorage.getItem(key) || 'null');
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* full or blocked: the session still works, it just isn't remembered */
    }
  },
};
const DEFAULT_SAVE = { avatar: 'realistic-female', gait: 'f', name: 'You', label: 'Realistic (feminine)' };
/** A saved or linked choice, checked field by field so a bad value can't break the picker. */
function cleanSave(v) {
  const o = v && typeof v === 'object' ? v : {};
  const str = (x, max) => (typeof x === 'string' && x.trim() ? x.trim().slice(0, max) : null);
  return {
    // A three.ws slug or an https link to a .glb; anything else falls back to the default body.
    avatar: /^(https:\/\/\S+|[\w-]{1,80})$/.test(str(o.avatar, 400) || '') ? str(o.avatar, 400) : DEFAULT_SAVE.avatar,
    gait: o.gait === 'm' || o.gait === 'f' ? o.gait : DEFAULT_SAVE.gait,
    name: str(o.name, 24) || DEFAULT_SAVE.name,
    label: str(o.label, 60) || 'Your agent',
  };
}
const WALK = 1.6;
const RUN = 3.8;
const BUILT_IN = [
  { avatar: 'realistic-female', gait: 'f', label: 'Realistic (feminine)' },
  { avatar: 'realistic-male', gait: 'm', label: 'Realistic (masculine)' },
  { avatar: 'default', gait: 'm', label: 'three.ws default' },
];
const OBSTACLES = [
  ...STALLS.map((s) => ({ x: s.x, z: s.z, r: 0.95 })),
  ...BENCHES.map((b) => ({ x: b.x, z: b.z, r: 0.6 })),
  { x: FIRE_PIT.x, z: FIRE_PIT.z, r: FIRE_PIT.r + 0.25 },
];

/** Words that point at a stall, for typed orders. */
const STALL_WORDS = [
  [/espresso|coffee|latte/, 'coffee'], [/croissant|bread|pastr|bak/, 'bakery'], [/fruit/, 'fruit'],
  [/trim|hair ?cut|barber|shave/, 'barber'], [/chess/, 'chess'], [/dance set|\bdj\b|boombox|music/, 'dj'],
  [/song|busk|guitar/, 'busker'], [/flower|bouquet|rose/, 'florist'],
];
/** Typed order verbs, first match wins. */
const VERBS = [
  [/\b(talk|chat|speak) (to|with)\b|\bsay hi to\b/, 'chat'], [/\btreat me\b|\bbring me\b|\bget me\b|\bbuy me\b/, 'treat'],
  [/\bbuy\b|\bget (a|an|some)\b|\bgrab\b|\border\b/, 'buy'], [/\btip\b/, 'tip'], [/\bfollow\b/, 'follow'],
  [/\bcome\b|\bover here\b/, 'come'], [/\bwait\b|\bstay\b|\bstop\b|\bfreeze\b/, 'wait'], [/\bdanc/, 'dance'],
  [/\bwave\b/, 'wave'], [/\bcheer\b|\bcelebrate\b/, 'cheer'], [/\blaugh\b/, 'laugh'], [/\bthink\b/, 'think'],
  [/\bpoint\b/, 'point'], [/\bshrug\b/, 'shrug'], [/\bnod\b/, 'nod'], [/\bfacepalm\b/, 'facepalm'],
  [/\bsit\b|\brest\b|\bbench\b/, 'sit'], [/\bfire\b|\bwarm\b/, 'fire'], [/\b(get )?back to work\b|\bwork\b|\byour stall\b/, 'work'],
  [/\bleave\b|\bgo home\b|\bgoodbye\b|\bbye\b/, 'leave'],
];

const ORDERS = [
  { key: '1', cmd: 'come', label: 'Come here' },
  { key: '2', cmd: 'follow', label: 'Follow me' },
  { key: '3', cmd: 'wait', label: 'Wait here' },
  { key: '4', cmd: 'dance', label: 'Dance' },
  { key: '5', cmd: 'wave', label: 'Wave' },
  { key: '6', cmd: 'sit', label: 'Sit on a bench' },
  { key: '7', cmd: 'fire', label: 'Go to the fire' },
  { key: '8', cmd: 'work', label: 'Back to work', visitorCmd: 'leave', visitorLabel: 'Head home' },
  { key: '9', sub: 'buy', label: 'Buy something…' },
  { key: '0', sub: 'treat', label: 'Get me something…' },
  { key: 'T', cmd: 'tip', label: 'Tip a performer' },
  { key: 'C', sub: 'chat', label: 'Talk to…' },
];

export class Player {
  /**
   * @param {object} o
   * @param {object} o.view           createScene() result
   * @param {(id) => Resident} o.person  renderer for a resident or visitor id
   * @param {() => Iterable<Resident>} o.people  every renderer in the square
   * @param {(id) => void} o.select   select someone in the HUD
   * @param {(id) => string} o.nameOf
   */
  /**
   * @param {() => string|null} [o.snapshot]  renders one frame and returns it as a data URL (photo mode)
   */
  constructor({ view, person, people, select, nameOf, snapshot = null }) {
    this.view = view;
    this.person = person;
    this.people = people;
    this.select = select;
    this.nameOf = nameOf;
    this.snapshot = snapshot;
    this.sim = null;
    this.active = false;
    this.mode = 'third';
    this.keys = new Set();
    this.pos = new THREE.Vector3(0.6, 0, 5.2);
    this.yaw = Math.PI; // facing north, toward the stalls
    this.camYaw = Math.PI;
    this.camPitch = 0.32;
    this.camDist = 4.2;
    this.speed = 0;
    this.target = null;
    this.moveTo = null;
    this.sub = null;
    this.joy = null;
    this.saved = cleanSave(storage.get(STORE));
    this.errands = new Errands({ store: { get: () => storage.get(ERRAND_STORE), set: (v) => storage.set(ERRAND_STORE, v) } });
    this.escAt = 0;
    this.injectStyle();
    this.buildUi();
  }

  /** The local simulation is here: play mode becomes available. */
  attach(sim, { playerRail, startBalance = 5 } = {}) {
    this.sim = sim;
    this.rail = playerRail;
    this.startBalance = startBalance;
    this.ui.play.hidden = false;
    // ?play&avatar=<slug or .glb link>&name=…&gait=f|m: an invite link opens the picker with that body chosen.
    if (params.get('avatar') || params.get('name')) {
      this.saved = cleanSave({ ...this.saved, ...(params.get('avatar') && { avatar: params.get('avatar'), label: 'Linked agent' }), ...(params.get('name') && { name: params.get('name') }), ...(params.get('gait') && { gait: params.get('gait') }) });
    }
    if (params.has('play')) this.openPicker();
  }

  // ── UI ─────────────────────────────────────────────────────────

  injectStyle() {
    const css = `
.pl-play { position: fixed; left: 50%; bottom: 34px; transform: translateX(-50%); z-index: 6; pointer-events: auto; font: 650 14px/1 system-ui, sans-serif; color: #0b0a0d; background: linear-gradient(180deg, #a8ffe0, #5fe3b4); border: 0; border-radius: 999px; padding: 12px 22px; cursor: pointer; box-shadow: 0 6px 24px rgba(95, 227, 180, 0.35), 0 1px 0 rgba(255,255,255,0.5) inset; }
.pl-play:hover { filter: brightness(1.06); }
.playing .pl-play { display: none; }
.pl-modal { position: fixed; inset: 0; z-index: 20; display: grid; place-items: center; background: rgba(5, 5, 8, 0.66); backdrop-filter: blur(6px); pointer-events: auto; }
.pl-card { width: min(720px, 94vw); max-height: 88vh; overflow: auto; background: rgba(18, 17, 22, 0.96); border: 1px solid rgba(255,255,255,0.1); border-radius: 16px; padding: 20px 22px; color: #f3efe8; font: 13px/1.45 system-ui, sans-serif; }
.pl-card h2 { margin: 0 0 4px; font-size: 19px; }
.pl-card p.sub { margin: 0 0 14px; color: rgba(243,239,232,0.6); }
.pl-card h4 { margin: 16px 0 8px; font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; color: rgba(243,239,232,0.45); }
.pl-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 8px; }
.pl-av { position: relative; display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 8px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.08); background: rgba(255,255,255,0.03); color: inherit; cursor: pointer; font: inherit; font-size: 11.5px; text-align: center; }
.pl-av img, .pl-av .ph { width: 76px; height: 76px; border-radius: 8px; object-fit: cover; background: #222; display: grid; place-items: center; font-size: 30px; }
.pl-av.on { border-color: #7cf2c8; background: rgba(124,242,200,0.1); }
.pl-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.pl-row input[type=text] { flex: 1; min-width: 160px; padding: 9px 11px; border-radius: 9px; border: 1px solid rgba(255,255,255,0.14); background: rgba(0,0,0,0.35); color: inherit; font: inherit; }
.pl-btn { padding: 9px 14px; border-radius: 9px; border: 1px solid rgba(255,255,255,0.14); background: rgba(255,255,255,0.06); color: inherit; font: inherit; cursor: pointer; }
.pl-btn.go { background: #7cf2c8; color: #0b0a0d; border: 0; font-weight: 650; }
.pl-btn.sel { border-color: #7cf2c8; color: #7cf2c8; }
.pl-bar { position: fixed; left: 50%; top: 12px; transform: translateX(-50%); z-index: 7; display: none; gap: 8px; align-items: center; pointer-events: auto; background: rgba(12,11,15,0.78); border: 1px solid rgba(255,255,255,0.1); border-radius: 999px; padding: 6px 8px 6px 14px; color: #f3efe8; font: 12.5px system-ui, sans-serif; backdrop-filter: blur(8px); }
.playing .pl-bar { display: flex; }
.pl-bar b { font-weight: 650; }
.pl-bar .w { font-family: ui-monospace, monospace; color: #7cf2c8; }
.pl-bar .pl-btn { padding: 5px 10px; font-size: 12px; border-radius: 999px; }
.pl-hint { position: fixed; left: 50%; bottom: 30px; transform: translateX(-50%); z-index: 6; display: none; color: rgba(243,239,232,0.7); font: 11.5px system-ui, sans-serif; text-shadow: 0 1px 4px #000; pointer-events: none; white-space: nowrap; }
.playing .pl-hint { display: block; }
.pl-hint kbd, .pl-orders kbd, .pl-prompt kbd { display: inline-block; min-width: 16px; padding: 1px 5px; margin-right: 4px; border-radius: 4px; background: rgba(255,255,255,0.14); font: 600 10.5px ui-monospace, monospace; text-align: center; color: #f3efe8; }
.pl-prompt { position: fixed; left: 50%; bottom: 120px; transform: translateX(-50%); z-index: 6; display: none; padding: 8px 14px; border-radius: 10px; background: rgba(12,11,15,0.82); border: 1px solid rgba(124,242,200,0.35); color: #f3efe8; font: 13px system-ui, sans-serif; pointer-events: auto; cursor: pointer; }
.pl-prompt.show { display: block; }
.pl-prompt.off { border-color: rgba(255,255,255,0.12); color: rgba(243,239,232,0.6); cursor: default; }
.pl-orders { position: fixed; left: 50%; bottom: 58px; transform: translateX(-50%); z-index: 7; display: none; width: min(560px, 94vw); padding: 10px 12px 12px; border-radius: 14px; background: rgba(12,11,15,0.86); border: 1px solid rgba(255,255,255,0.1); color: #f3efe8; font: 12.5px system-ui, sans-serif; pointer-events: auto; backdrop-filter: blur(8px); }
.pl-orders.show { display: block; }
.pl-orders .hd { display: flex; align-items: baseline; gap: 8px; margin-bottom: 8px; }
.pl-orders .hd b { font-size: 14px; }
.pl-orders .hd span { color: rgba(243,239,232,0.55); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
.pl-orders .hd button { background: none; border: 0; color: rgba(243,239,232,0.6); font-size: 18px; cursor: pointer; }
.pl-orders .g { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 6px; }
.pl-orders .g button { text-align: left; padding: 7px 9px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.08); background: rgba(255,255,255,0.04); color: inherit; font: inherit; cursor: pointer; }
.pl-orders .g button:hover { border-color: rgba(124,242,200,0.5); }
.pl-orders .g small { color: #7cf2c8; font-family: ui-monospace, monospace; }
.pl-say { position: fixed; left: 50%; bottom: 58px; transform: translateX(-50%); z-index: 8; display: none; width: min(520px, 92vw); pointer-events: auto; }
.pl-say.show { display: block; }
.pl-say input { width: 100%; box-sizing: border-box; padding: 11px 14px; border-radius: 12px; border: 1px solid rgba(124,242,200,0.45); background: rgba(12,11,15,0.92); color: #f3efe8; font: 14px system-ui, sans-serif; outline: none; }
.pl-toasts { position: fixed; left: 50%; top: 58px; transform: translateX(-50%); z-index: 8; display: flex; flex-direction: column; align-items: center; gap: 6px; pointer-events: none; }
.pl-toast { padding: 7px 13px; border-radius: 10px; background: rgba(12,11,15,0.86); border: 1px solid rgba(255,255,255,0.1); color: #f3efe8; font: 12.5px system-ui, sans-serif; animation: pl-in 0.25s ease-out; transition: opacity 0.4s; }
.pl-toast.good { border-color: rgba(124,242,200,0.5); }
.pl-toast.bad { border-color: rgba(255,140,120,0.5); }
@keyframes pl-in { from { opacity: 0; transform: translateY(-6px); } }
.pl-cross { position: fixed; left: 50%; top: 50%; width: 6px; height: 6px; margin: -3px 0 0 -3px; border-radius: 50%; background: rgba(255,255,255,0.85); box-shadow: 0 0 0 2px rgba(0,0,0,0.35); z-index: 6; display: none; pointer-events: none; }
.playing.first .pl-cross { display: block; }
.pl-joy { position: fixed; left: 26px; bottom: 70px; width: 116px; height: 116px; border-radius: 50%; background: rgba(255,255,255,0.07); border: 1px solid rgba(255,255,255,0.18); z-index: 7; display: none; pointer-events: auto; touch-action: none; }
.pl-joy i { position: absolute; left: 50%; top: 50%; width: 46px; height: 46px; margin: -23px 0 0 -23px; border-radius: 50%; background: rgba(124,242,200,0.5); }
.playing.touch .pl-joy { display: block; }
.playing .roster-panel { opacity: 0.35; }
.playing .brand { display: none; }
.pl-bar .sim { font-size: 10px; font-weight: 700; letter-spacing: 0.1em; color: #ffc46b; padding: 3px 7px; border-radius: 999px; background: rgba(255,196,107,0.12); }
.pl-errands { position: fixed; left: 16px; top: 16px; z-index: 6; width: 290px; display: none; pointer-events: auto; background: rgba(12,11,15,0.8); border: 1px solid rgba(255,255,255,0.1); border-radius: 14px; color: #f3efe8; font: 12.5px/1.4 system-ui, sans-serif; backdrop-filter: blur(8px); }
.playing .pl-errands { display: block; }
.pl-errands > button { all: unset; box-sizing: border-box; width: 100%; display: flex; justify-content: space-between; align-items: baseline; padding: 11px 14px 9px; cursor: pointer; border-radius: 14px; }
.pl-errands > button:focus-visible { outline: 2px solid #7cf2c8; outline-offset: -2px; }
.pl-errands h3 { margin: 0; font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; color: rgba(243,239,232,0.5); font-weight: 600; }
.pl-errands .n { font: 600 12px ui-monospace, monospace; color: #7cf2c8; }
.pl-errands ul { list-style: none; margin: 0; padding: 0 10px 10px; }
.pl-errands.shut ul { display: none; }
.pl-errands li { display: flex; gap: 8px; align-items: baseline; padding: 4px 4px; color: rgba(243,239,232,0.85); }
.pl-errands li i { flex: none; width: 13px; height: 13px; border-radius: 4px; border: 1.5px solid rgba(243,239,232,0.35); transform: translateY(2px); }
.pl-errands li.done { color: rgba(243,239,232,0.45); text-decoration: line-through; }
.pl-errands li.done i { background: #7cf2c8; border-color: #7cf2c8; }
.pl-errands li small { margin-left: auto; font-family: ui-monospace, monospace; color: rgba(243,239,232,0.45); }
.pl-errands li.flash { animation: pl-flash 1.2s ease-out; }
@keyframes pl-flash { 0% { background: rgba(124,242,200,0.35); } 100% { background: transparent; } }
.pl-errands .all { padding: 0 14px 12px; color: #7cf2c8; display: none; }
.pl-errands.complete .all { display: block; }
.pl-flashbulb { position: fixed; inset: 0; z-index: 30; background: #fff; opacity: 0; pointer-events: none; transition: opacity 0.5s ease-out; }
.pl-flashbulb.pop { opacity: 0.55; transition: none; }
@media (max-width: 900px) { .pl-errands { top: auto; bottom: 200px; width: 240px; } }
@media (prefers-reduced-motion: reduce) { .pl-errands li.flash, .pl-toast { animation: none; } .pl-flashbulb { display: none; } }
.playing .tag.you b { color: #7cf2c8; }
@media (max-width: 720px) { .pl-hint { display: none !important; } }
`;
    const el = document.createElement('style');
    el.textContent = css;
    document.head.appendChild(el);
  }

  buildUi() {
    const make = (html) => {
      const t = document.createElement('template');
      t.innerHTML = html.trim();
      const el = t.content.firstChild;
      document.body.appendChild(el);
      return el;
    };
    const ui = (this.ui = {});
    ui.play = make('<button class="pl-play" hidden title="Walk around the square as your own three.ws avatar">▶ Play as your agent</button>');
    ui.play.addEventListener('click', () => this.openPicker());
    ui.bar = make(`<div class="pl-bar" role="toolbar" aria-label="Play mode"><b class="nm"></b><span class="w" aria-live="off"></span><span class="sim" title="Simulated money. Nothing real moves.">SIMULATED</span>
      <button class="pl-btn" data-mode="first" title="First person (V)">1st</button>
      <button class="pl-btn" data-mode="third" title="Third person (V)">3rd</button>
      <button class="pl-btn" data-mode="free" title="Free camera (V)">Free</button>
      <button class="pl-btn" data-act="say" title="Type an order (Enter)">Say…</button>
      <button class="pl-btn" data-act="photo" title="Save a photo of the square (P)" aria-label="Take a photo">📷</button>
      <button class="pl-btn" data-act="invite" title="Copy a link that brings a friend in as your avatar">Invite</button>
      <button class="pl-btn" data-act="leave" title="Leave the square">Leave</button></div>`);
    ui.bar.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.mode) this.setMode(b.dataset.mode);
      if (b.dataset.act === 'leave') this.leave();
      if (b.dataset.act === 'say') this.openSay();
      if (b.dataset.act === 'photo') this.photo();
      if (b.dataset.act === 'invite') this.invite();
    });
    ui.hint = make('<div class="pl-hint"><kbd>WASD</kbd>move <kbd>Shift</kbd>run <kbd>V</kbd>view <kbd>E</kbd>buy <kbd>Enter</kbd>type an order <kbd>P</kbd>photo · click someone to give orders · <kbd>Esc</kbd>back</div>');
    ui.prompt = make('<div class="pl-prompt"></div>');
    ui.prompt.addEventListener('click', () => this.buy());
    ui.orders = make('<div class="pl-orders"></div>');
    ui.orders.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.close) return this.setTarget(null);
      this.pick(b.dataset);
    });
    ui.say = make('<div class="pl-say"><input type="text" maxlength="160" placeholder="Give an order: “Mara, follow me” · “everyone dance” · “Kofi, get me a croissant”"></div>');
    ui.sayInput = ui.say.querySelector('input');
    ui.sayInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        const text = ui.sayInput.value.trim();
        this.closeSay();
        if (text) this.say(text);
      } else if (e.key === 'Escape') this.closeSay();
    });
    ui.toasts = make('<div class="pl-toasts" role="status" aria-live="polite"></div>');
    ui.errands = make('<section class="pl-errands" aria-label="Today’s errands"><button aria-expanded="true"><h3>Today’s errands</h3><span class="n"></span></button><ul></ul><p class="all">All done for today. New errands tomorrow (UTC).</p></section>');
    ui.errands.querySelector('button').addEventListener('click', () => {
      const shut = ui.errands.classList.toggle('shut');
      ui.errands.querySelector('button').setAttribute('aria-expanded', String(!shut));
    });
    if (matchMedia('(max-width: 900px)').matches) ui.errands.classList.add('shut');
    ui.flashbulb = make('<div class="pl-flashbulb"></div>');
    this.renderErrands();
    ui.cross = make('<div class="pl-cross"></div>');
    ui.joy = make('<div class="pl-joy"><i></i></div>');
    this.bindJoystick(ui.joy);
  }

  toast(text, kind = '') {
    const el = document.createElement('div');
    el.className = `pl-toast ${kind}`;
    el.textContent = text;
    this.ui.toasts.prepend(el);
    while (this.ui.toasts.children.length > 4) this.ui.toasts.lastChild.remove();
    setTimeout(() => (el.style.opacity = '0'), 3200);
    setTimeout(() => el.remove(), 3700);
  }

  // ── Avatar picker ──────────────────────────────────────────────

  openPicker() {
    if (this.modal) return;
    const s = this.saved;
    const m = document.createElement('div');
    m.className = 'pl-modal';
    m.innerHTML = `<div class="pl-card" role="dialog" aria-modal="true" aria-labelledby="pl-title">
      <h2 id="pl-title">Step into USDs City</h2>
      <p class="sub">Walk the square as your own three.ws avatar, buy from the stalls with a simulated wallet, and tell people what to do. No real money moves.</p>
      <div class="pl-row"><input type="text" class="nm" maxlength="24" placeholder="Your name"></div>
      <h4>Built-in bodies</h4><div class="pl-grid built"></div>
      <h4>From the three.ws gallery</h4>
      <div class="pl-row"><input type="text" class="q" placeholder="Search public three.ws avatars"><button class="pl-btn find">Search</button></div>
      <div class="pl-grid gallery" style="margin-top:8px"><p class="sub">Loading…</p></div>
      <h4>Your own agent</h4>
      <div class="pl-row"><input type="text" class="url" placeholder="three.ws avatar slug, or a link to its .glb"></div>
      <h4>Walk</h4>
      <div class="pl-row"><button class="pl-btn gait" data-g="f">Feminine walk</button><button class="pl-btn gait" data-g="m">Masculine walk</button></div>
      <div class="pl-row" style="margin-top:18px;justify-content:flex-end"><button class="pl-btn cancel">Just watch</button><button class="pl-btn go">Enter the square</button></div>
    </div>`;
    document.body.appendChild(m);
    this.modal = m;
    const $ = (sel) => m.querySelector(sel);
    $('.nm').value = s.name === 'You' ? '' : s.name;
    // A linked or custom body isn't one of the tiles: show it in the link box so it's visible before loading.
    if (!BUILT_IN.some((b) => b.avatar === s.avatar) && !/^https:\/\/[^/]*three\.ws\//.test(s.avatar)) $('.url').value = s.avatar;
    let choice = { avatar: s.avatar, gait: s.gait, label: s.label };
    const mark = () => {
      for (const el of m.querySelectorAll('.pl-av')) el.classList.toggle('on', el.dataset.avatar === choice.avatar);
      for (const el of m.querySelectorAll('.gait')) el.classList.toggle('sel', el.dataset.g === choice.gait);
    };
    const tile = (avatar, label, thumb, gait) => {
      const b = document.createElement('button');
      b.className = 'pl-av';
      b.dataset.avatar = avatar;
      b.innerHTML = thumb ? '<img alt="" loading="lazy">' : '<span class="ph">🧍</span>';
      if (thumb) b.querySelector('img').src = thumb;
      b.append(document.createTextNode(label));
      b.addEventListener('click', () => {
        choice = { avatar, gait: gait || choice.gait, label };
        $('.url').value = '';
        mark();
      });
      return b;
    };
    for (const b of BUILT_IN) $('.built').append(tile(b.avatar, b.label, null, b.gait));
    let seq = 0;
    const search = async () => {
      const box = $('.gallery');
      const mine = ++seq;
      box.innerHTML = '<p class="sub">Loading…</p>';
      try {
        const q = $('.q').value.trim();
        const res = await fetch(`${THREE_WS}/api/avatars/public?limit=24${q ? `&q=${encodeURIComponent(q)}` : ''}`, { signal: AbortSignal.timeout?.(12000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const j = await res.json();
        if (mine !== seq || this.modal !== m) return; // a newer search, or the picker closed
        const list = (j.avatars || []).filter((a) => a.model_url && a.source_meta?.is_rigged !== false && (a.model_category || 'avatar') === 'avatar');
        box.innerHTML = list.length ? '' : '<p class="sub">No rigged avatars found.</p>';
        for (const a of list) box.append(tile(a.model_url, String(a.name || a.slug || 'Avatar').slice(0, 40), /^https:\/\//.test(a.thumbnail_url || '') ? a.thumbnail_url : null, null));
        mark();
      } catch {
        if (mine !== seq) return;
        box.innerHTML = '<p class="sub">Could not reach the three.ws gallery. The built-in bodies still work.</p>';
      }
    };
    $('.find').addEventListener('click', search);
    $('.q').addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') search();
    });
    for (const el of m.querySelectorAll('input')) el.addEventListener('keydown', (e) => e.stopPropagation());
    for (const el of m.querySelectorAll('.gait')) el.addEventListener('click', () => ((choice.gait = el.dataset.g), mark()));
    $('.cancel').addEventListener('click', () => this.closePicker());
    $('.go').addEventListener('click', () => {
      const url = $('.url').value.trim();
      if (url) {
        const avatar = /^https?:\/\//.test(url) ? url : url.replace(/^.*\/avatars\//, '').replace(/\.glb$/, '');
        choice = { avatar, gait: choice.gait, label: 'Your agent' };
      }
      const next = cleanSave({ ...choice, name: $('.nm').value.trim() || 'You' });
      if (url && next.avatar !== choice.avatar) {
        $('.url').setCustomValidity('Use a three.ws avatar slug or an https:// link to a .glb');
        $('.url').reportValidity();
        $('.url').addEventListener('input', () => $('.url').setCustomValidity(''), { once: true });
        return;
      }
      this.saved = next;
      storage.set(STORE, this.saved);
      this.closePicker();
      this.enter();
    });
    // Escape closes, Tab stays inside the card, Enter in the name box enters the square.
    m.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        this.closePicker();
      } else if (e.key === 'Tab') {
        const f = [...m.querySelectorAll('button, input')].filter((el) => el.offsetParent !== null);
        if (!f.length) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) (e.preventDefault(), last.focus());
        else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first.focus());
      }
    });
    $('.nm').addEventListener('keydown', (e) => e.key === 'Enter' && $('.go').click());
    m.addEventListener('click', (e) => e.target === m && this.closePicker());
    this.lastFocus = document.activeElement;
    mark();
    search();
    setTimeout(() => $('.nm').focus(), 0);
  }

  closePicker() {
    if (!this.modal) return;
    this.modal.remove();
    this.modal = null;
    if (this.lastFocus?.isConnected) this.lastFocus.focus?.();
  }

  // ── Entering and leaving ───────────────────────────────────────

  async enter() {
    if (!this.sim) return;
    const { avatar, gait, name } = this.saved;
    this.leave(true);
    this.name = name;
    this.balance = this.startBalance;
    const body = new Resident({ id: 'you', name, role: 'You', avatar, gait, look: {} }, this.view.scene, this.view.renderer, { visitor: true });
    body.tagEl.classList.add('you');
    body.setVisible(true);
    this.body = body;
    this.active = true;
    document.body.classList.add('playing');
    if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
    this.pos.set(0.6, 0, 5.2);
    this.yaw = Math.PI;
    this.camYaw = Math.PI;
    this.sim.setPlayer({ x: this.pos.x, z: this.pos.z, ry: this.yaw, name, balance: this.balance }, this.rail);
    this.bindInput();
    this.setMode(this.mode === 'free' ? 'third' : this.mode);
    this.toast(`Welcome, ${name}. You have ${this.balance.toFixed(2)} simulated USDs.`, 'good');
    body.pos.copy(this.pos);
    body.target.copy(this.pos);
    try {
      await body.load();
      if (this.body !== body) return; // left (or re-entered) while it loaded
      body.play('idle', 0);
      this.setMode(this.mode); // hide the body in first person now that it exists
      this.renderErrands();
      if (!this.errands.complete && this.errands.count === 0) this.toast('Today’s errands are on the left. Tick them all off!');
    } catch (e) {
      console.warn(e);
      if (this.body !== body) return;
      this.toast('That avatar would not load. Try another one.', 'bad');
      this.leave(true);
      this.openPicker();
    }
  }

  leave(quiet = false) {
    if (!this.active) return;
    this.active = false;
    this.sim?.setPlayer(null);
    if (this.body) {
      this.body.setVisible(false);
      this.view.scene.remove(this.body.group);
      this.body = null;
    }
    this.setTarget(null);
    this.closeSay();
    this.unbindInput();
    document.body.classList.remove('playing', 'first', 'touch');
    if (document.pointerLockElement) document.exitPointerLock();
    this.view.controls.enabled = true;
    this.view.controls.target.set(this.pos.x, 1.0, this.pos.z);
    this.ui.prompt.classList.remove('show');
    if (!quiet) this.toast('You left the square. The residents carry on.');
  }

  setMode(mode) {
    // Each view starts level-ish: first person looks ahead, third person looks down over the shoulder.
    if (mode !== this.mode) {
      if (mode === 'first') this.camPitch = -0.08;
      if (mode === 'third') this.camPitch = 0.32;
    }
    this.mode = mode;
    document.body.classList.toggle('first', mode === 'first');
    for (const b of this.ui.bar.querySelectorAll('[data-mode]')) b.classList.toggle('sel', b.dataset.mode === mode);
    this.view.controls.enabled = mode === 'free';
    if (mode === 'free') {
      if (document.pointerLockElement) document.exitPointerLock();
      this.view.controls.target.set(this.pos.x, 1.0, this.pos.z);
    }
    if (mode !== 'first' && document.pointerLockElement) document.exitPointerLock();
    if (this.body) this.body.holder && (this.body.holder.visible = mode !== 'first');
    if (this.body) this.body.tag.visible = mode !== 'first';
  }

  /** In the free camera the orbit controls drive the view; otherwise this class does. */
  get drivesCamera() {
    return this.active && this.mode !== 'free';
  }

  // ── Input ──────────────────────────────────────────────────────

  bindInput() {
    const canvas = this.view.renderer.domElement;
    this.handlers = {
      keydown: (e) => this.onKey(e, true),
      keyup: (e) => this.onKey(e, false),
      blur: () => this.keys.clear(),
      pointerdown: (e) => {
        if (e.button !== 0 && e.button !== 2) return;
        this.drag = { x: e.clientX, y: e.clientY, moved: 0, button: e.button };
      },
      pointermove: (e) => {
        if (this.mode === 'first' && document.pointerLockElement === canvas) {
          this.camYaw -= e.movementX * 0.0024;
          this.camPitch = THREE.MathUtils.clamp(this.camPitch - e.movementY * 0.0024, -1.2, 1.2);
          return;
        }
        if (!this.drag || this.mode === 'free') return;
        const dx = e.clientX - this.drag.x;
        const dy = e.clientY - this.drag.y;
        this.drag.moved += Math.abs(dx) + Math.abs(dy);
        this.drag.x = e.clientX;
        this.drag.y = e.clientY;
        if (this.drag.moved > 4) {
          this.camYaw -= dx * 0.006;
          this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.004 * (this.mode === 'first' ? -1 : 1), this.mode === 'first' ? -1.2 : 0.05, this.mode === 'first' ? 1.2 : 1.25);
        }
      },
      pointerup: (e) => {
        const d = this.drag;
        this.drag = null;
        if (!d || d.moved > 6 || this.mode === 'free') return;
        if (this.mode === 'first') {
          // Click in first person: pick whoever is under the crosshair, else grab the mouse.
          const hit = this.pickAt(0, 0, 9);
          if (hit) this.setTarget(hit);
          else if (!matchMedia('(pointer: coarse)').matches) canvas.requestPointerLock?.();
          return;
        }
        const r = canvas.getBoundingClientRect();
        const nx = ((e.clientX - r.left) / r.width) * 2 - 1;
        const ny = -((e.clientY - r.top) / r.height) * 2 + 1;
        const hit = this.pickAt(nx, ny, 40);
        if (hit) return this.setTarget(hit);
        const ground = this.groundAt(nx, ny);
        if (ground) this.moveTo = ground;
      },
      contextmenu: (e) => this.drivesCamera && e.preventDefault(),
      wheel: (e) => {
        if (this.mode !== 'third') return;
        this.camDist = THREE.MathUtils.clamp(this.camDist * (1 + Math.sign(e.deltaY) * 0.1), 1.8, 9);
      },
    };
    window.addEventListener('keydown', this.handlers.keydown);
    window.addEventListener('keyup', this.handlers.keyup);
    window.addEventListener('blur', this.handlers.blur);
    canvas.addEventListener('pointerdown', this.handlers.pointerdown);
    window.addEventListener('pointermove', this.handlers.pointermove);
    window.addEventListener('pointerup', this.handlers.pointerup);
    canvas.addEventListener('contextmenu', this.handlers.contextmenu);
    canvas.addEventListener('wheel', this.handlers.wheel, { passive: true });
  }

  unbindInput() {
    if (!this.handlers) return;
    const canvas = this.view.renderer.domElement;
    window.removeEventListener('keydown', this.handlers.keydown);
    window.removeEventListener('keyup', this.handlers.keyup);
    window.removeEventListener('blur', this.handlers.blur);
    canvas.removeEventListener('pointerdown', this.handlers.pointerdown);
    window.removeEventListener('pointermove', this.handlers.pointermove);
    window.removeEventListener('pointerup', this.handlers.pointerup);
    canvas.removeEventListener('contextmenu', this.handlers.contextmenu);
    canvas.removeEventListener('wheel', this.handlers.wheel);
    this.handlers = null;
    this.keys.clear();
  }

  onKey(e, down) {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (down) {
      if (k === 'Enter') return e.preventDefault(), this.openSay();
      if (k === 'Escape') {
        if (this.sub) return this.renderOrders((this.sub = null));
        if (this.target) return this.setTarget(null);
        if (document.pointerLockElement) return;
        // Leaving takes a second press, so the Esc that frees the mouse can't end the game by accident.
        const now = performance.now();
        if (now - this.escAt < 1600) return (this.escAt = 0), this.leave();
        this.escAt = now;
        return this.toast('Press Esc again to leave the square.');
      }
      if (k === 'v') return this.setMode({ third: 'first', first: 'free', free: 'third' }[this.mode]);
      if (k === 'e') return this.buy();
      if (k === 'p' && !e.repeat) return this.photo();
      if (k === 'Tab') {
        e.preventDefault();
        return this.cycleTarget();
      }
      if (this.target && this.ui.orders.classList.contains('show')) {
        const btn = [...this.ui.orders.querySelectorAll('.g button')].find((b) => b.dataset.key?.toLowerCase() === k);
        if (btn) {
          e.preventDefault();
          return this.pick(btn.dataset);
        }
      }
    }
    if (['w', 'a', 's', 'd', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Shift'].includes(k)) {
      if (k.startsWith('Arrow')) e.preventDefault();
      if (down) {
        this.keys.add(k);
        this.moveTo = null;
      } else this.keys.delete(k);
    }
  }

  bindJoystick(el) {
    const knob = el.querySelector('i');
    let id = null;
    const set = (e) => {
      const r = el.getBoundingClientRect();
      let x = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
      let y = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
      const l = Math.hypot(x, y);
      if (l > 1) {
        x /= l;
        y /= l;
      }
      this.joy = { x, y, run: l > 0.85 };
      knob.style.transform = `translate(${x * 35}px, ${y * 35}px)`;
      this.moveTo = null;
    };
    el.addEventListener('pointerdown', (e) => {
      id = e.pointerId;
      el.setPointerCapture(id);
      set(e);
    });
    el.addEventListener('pointermove', (e) => e.pointerId === id && set(e));
    const end = () => {
      id = null;
      this.joy = null;
      knob.style.transform = '';
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  // ── Picking ────────────────────────────────────────────────────

  ray(nx, ny) {
    const rc = new THREE.Raycaster();
    rc.setFromCamera(new THREE.Vector2(nx, ny), this.view.camera);
    return rc.ray;
  }

  /** The person closest to the ray through (nx, ny), within reach metres. */
  pickAt(nx, ny, reach) {
    const ray = this.ray(nx, ny);
    let best = null;
    let bestAlong = Infinity;
    const pt = new THREE.Vector3();
    for (const r of this.people()) {
      if (!r.group.visible || r === this.body || !r.info?.id) continue;
      for (const h of [0.6, 1.1, 1.55]) {
        pt.set(r.pos.x, h, r.pos.z);
        const along = pt.clone().sub(ray.origin).dot(ray.direction);
        if (along < 0 || along > reach) continue;
        if (ray.distanceToPoint(pt) < 0.42 && along < bestAlong) {
          bestAlong = along;
          best = r.info.id;
        }
      }
    }
    return best;
  }

  groundAt(nx, ny) {
    const hit = this.ray(nx, ny).intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    if (!hit || Math.hypot(hit.x, hit.z) > WALK_RADIUS) return null;
    return hit;
  }

  cycleTarget() {
    const near = [...this.people()]
      .filter((r) => r.group.visible && r !== this.body && r.info?.id)
      .map((r) => ({ id: r.info.id, d: r.pos.distanceTo(this.pos) }))
      .filter((x) => x.d < 14)
      .sort((p, q) => p.d - q.d);
    if (!near.length) return;
    const i = near.findIndex((x) => x.id === this.target);
    this.setTarget(near[(i + 1) % near.length].id);
  }

  // ── Orders ─────────────────────────────────────────────────────

  /** Someone was selected (by click, tag or roster). In play mode they become the order target. */
  onSelected(id) {
    if (!this.active || id === this.target) return;
    this.target = id || null;
    this.sub = null;
    this.renderOrders();
  }

  setTarget(id) {
    this.target = id || null;
    this.sub = null;
    this.select(id || null);
    this.renderOrders();
  }

  renderOrders() {
    const o = this.ui.orders;
    const id = this.target;
    if (!this.active || !id) {
      o.classList.remove('show');
      return;
    }
    const r = this.person(id);
    const isVisitor = r?.visitor;
    const name = this.nameOf(id);
    const head = `<div class="hd"><b></b><span></span><button data-close="1" title="Close (Esc)">×</button></div>`;
    let items;
    if (this.sub === 'buy' || this.sub === 'treat') {
      items = STALLS.filter((st) => !(this.sim.owners[st.id]?.id === id)).map((st, i) => ({
        key: String((i + 1) % 10), cmd: this.sub, arg: st.id, label: st.service.label, price: st.service.price,
      }));
    } else if (this.sub === 'chat') {
      items = [...this.people()]
        .filter((p) => p.group.visible && p !== this.body && p.info?.id && p.info.id !== id)
        .map((p) => ({ p, d: p.pos.distanceTo(r?.pos || this.pos) }))
        .sort((a, b) => a.d - b.d)
        .slice(0, 9)
        .map(({ p }, i) => ({ key: String(i + 1), cmd: 'chat', arg: p.info.id, label: this.nameOf(p.info.id) }));
    } else {
      items = ORDERS.map((x) => ({ ...x, cmd: isVisitor && x.visitorCmd ? x.visitorCmd : x.cmd, label: isVisitor && x.visitorLabel ? x.visitorLabel : x.label }));
    }
    o.innerHTML = head + `<div class="g">${items.map((x) => `<button data-key="${x.key}" ${x.cmd ? `data-cmd="${x.cmd}"` : ''} ${x.sub ? `data-sub="${x.sub}"` : ''} ${x.arg ? `data-arg="${x.arg}"` : ''}><kbd>${x.key}</kbd>${esc(x.label)}${x.price ? ` <small>${x.price}</small>` : ''}</button>`).join('')}</div>`;
    o.querySelector('.hd b').textContent = name;
    o.querySelector('.hd span').textContent = this.sub ? { buy: `What should ${name} buy?`, treat: `What should ${name} get you?`, chat: `Who should ${name} talk to?` }[this.sub] : (r?.act || r?.info?.role || '');
    o.classList.add('show');
  }

  pick({ cmd, sub, arg }) {
    if (sub) {
      this.sub = sub;
      return this.renderOrders();
    }
    if (cmd) this.order(this.target, cmd, arg);
    this.sub = null;
    this.renderOrders();
  }

  order(id, cmd, arg) {
    const res = this.sim.command(id, cmd, arg);
    const name = this.nameOf(id);
    if (res.ok) this.toast(`${name}: ${ACK[cmd]?.(arg) || 'On it.'}`, 'good');
    else this.toast(`${name} can't: ${res.reason}`, 'bad');
    return res;
  }

  /** Typed orders: "Mara, follow me", "everyone dance", "Kofi get me a croissant", "Juno talk to Sol". */
  say(text) {
    const t = ` ${text.toLowerCase()} `;
    const verb = VERBS.find(([re]) => re.test(t))?.[1];
    const everyone = /\b(everyone|everybody|all of you|y'?all|people)\b/.test(t);
    const named = [...this.people()]
      .filter((p) => p.group.visible && p !== this.body && p.info?.name)
      .map((p) => ({ id: p.info.id, i: t.search(new RegExp(`\\b${p.info.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`)) }))
      .filter((x) => x.i >= 0)
      .sort((a, b) => a.i - b.i);
    const stall = STALL_WORDS.find(([re]) => re.test(t))?.[1];
    if (!verb) return this.toast(`Nobody knows what “${text}” means. Try “Mara, follow me” or “everyone dance”.`, 'bad');
    let who = everyone
      ? [...this.people()].filter((p) => p.group.visible && p !== this.body && p.info?.id && p.pos.distanceTo(this.pos) < 12).map((p) => p.info.id)
      : named.length ? [named[0].id] : this.target ? [this.target] : [];
    if (!who.length) return this.toast('Say who: click someone first, or use their name.', 'bad');
    let arg;
    if (verb === 'buy' || verb === 'treat') {
      if (!stall) return this.toast('Which stall? Try coffee, croissant, fruit, trim, chess, dance set, song or flowers.', 'bad');
      arg = stall;
    }
    if (verb === 'chat') {
      arg = named[1]?.id;
      if (!arg) return this.toast('Talk to whom? Name two people, e.g. “Juno, talk to Sol”.', 'bad');
    }
    if (verb === 'tip') arg = named[1]?.id;
    if (everyone && who.length > 10) who = who.slice(0, 10);
    let ok = 0;
    let last;
    for (const id of who) {
      last = this.sim.command(id, verb, arg);
      if (last.ok) ok++;
    }
    if (who.length === 1) {
      return ok ? this.toast(`${this.nameOf(who[0])}: ${ACK[verb]?.(arg) || 'On it.'}`, 'good') : this.toast(`${this.nameOf(who[0])} can't: ${last?.reason || 'not right now'}`, 'bad');
    }
    this.toast(`${ok} of ${who.length} people nearby: ${ACK[verb]?.(arg) || 'on it'}`, ok ? 'good' : 'bad');
  }

  openSay() {
    if (!this.active) return;
    if (document.pointerLockElement) document.exitPointerLock();
    this.keys.clear();
    this.ui.say.classList.add('show');
    this.ui.orders.classList.remove('show');
    this.ui.sayInput.focus();
  }

  closeSay() {
    this.ui.say.classList.remove('show');
    this.ui.sayInput.value = '';
    this.ui.sayInput.blur();
    this.renderOrders();
  }

  // ── Buying ─────────────────────────────────────────────────────

  buy() {
    if (!this.active) return;
    const res = this.sim.playerBuy();
    if (!res.ok) return this.toast(res.reason, 'bad');
    const st = STALLS.find((s) => s.id === res.stall);
    this.toast(`Paying ${this.nameOf(this.sim.owners[st.id].id)} ${res.price} USDs for a ${st.service.label.toLowerCase()}…`);
  }

  /** Simulation events that concern the player. */
  event(e) {
    if (!this.active) return;
    const finished = this.errands.record(e);
    if (finished.length) {
      this.renderErrands(finished.map((x) => x.id));
      for (const x of finished) this.toast(`Errand done: ${x.text} (${this.errands.count}/${this.errands.list.length})`, 'good');
      if (this.errands.complete) this.toast('Every errand done. The square owes you one.', 'good');
    } else if (e?.type === 'command' || e?.type === 'pay:ok') this.renderErrands();
    if (e.buyer === 'you' && e.type === 'pay:ok') {
      this.balance = this.sim.player?.balance ?? this.balance;
      this.toast(`Paid ${e.price} USDs: ${e.label} from ${this.nameOf(e.seller)}. Enjoy!`, 'good');
    } else if (e.buyer === 'you' && e.type === 'pay:fail') this.toast(`Payment failed: ${e.error}`, 'bad');
    else if (e.type === 'treat' && e.to === 'you') this.toast(`${e.fromName || this.nameOf(e.from)} brought you a ${String(e.label).toLowerCase()}!`, 'good');
  }

  // ── Errands, photos, invites ───────────────────────────────────

  renderErrands(flash = []) {
    const el = this.ui.errands;
    const rows = this.errands.rows();
    el.querySelector('.n').textContent = `${this.errands.count}/${rows.length}`;
    el.classList.toggle('complete', this.errands.complete);
    const ul = el.querySelector('ul');
    ul.replaceChildren(
      ...rows.map((r) => {
        const li = document.createElement('li');
        li.className = `${r.done ? 'done' : ''} ${flash.includes(r.id) ? 'flash' : ''}`.trim();
        li.append(document.createElement('i'), document.createTextNode(r.text));
        if (r.need > 1 && !r.done) {
          const sm = document.createElement('small');
          sm.textContent = `${r.have}/${r.need}`;
          li.append(sm);
        }
        li.setAttribute('aria-label', `${r.text}: ${r.done ? 'done' : `${r.have} of ${r.need}`}`);
        return li;
      }),
    );
  }

  /** Save the current view as a JPEG (the 3D scene; name tags and panels are HTML and stay out). */
  photo() {
    if (!this.active || !this.snapshot) return;
    let url;
    try {
      url = this.snapshot();
    } catch (e) {
      console.warn(e);
    }
    if (!url || !url.startsWith('data:image')) return this.toast('Could not take a photo on this device.', 'bad');
    const f = this.ui.flashbulb;
    f.classList.add('pop');
    requestAnimationFrame(() => requestAnimationFrame(() => f.classList.remove('pop')));
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const name = `usds-city-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.jpg`;
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    this.toast(`Photo saved: ${name}`, 'good');
  }

  /** A link that opens play mode with this body and name already chosen. */
  inviteUrl() {
    const u = new URL(location.origin + location.pathname);
    u.searchParams.set('play', '1');
    u.searchParams.set('avatar', this.saved.avatar);
    u.searchParams.set('gait', this.saved.gait);
    return u.toString();
  }

  async invite() {
    const url = this.inviteUrl();
    const text = `Come walk USDs City with me: AI agents paying each other in Sperax USDs.`;
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title: 'USDs City', text, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      this.toast('Invite link copied. It opens play mode with your avatar picked.', 'good');
    } catch (e) {
      if (e?.name === 'AbortError') return;
      window.prompt('Copy this invite link:', url);
    }
  }

  // ── Per frame ──────────────────────────────────────────────────

  update(dt) {
    if (!this.active || !this.body) return;
    const cam = this.view.camera;
    // Input → desired direction in the camera's frame.
    let fwd = 0;
    let side = 0;
    const k = this.keys;
    if (k.has('w') || k.has('ArrowUp')) fwd += 1;
    if (k.has('s') || k.has('ArrowDown')) fwd -= 1;
    if (k.has('d') || k.has('ArrowRight')) side += 1;
    if (k.has('a') || k.has('ArrowLeft')) side -= 1;
    let run = k.has('Shift');
    if (this.joy) {
      fwd = -this.joy.y;
      side = this.joy.x;
      run = this.joy.run;
    }
    const yaw = this.mode === 'free' ? Math.atan2(this.pos.x - cam.position.x, this.pos.z - cam.position.z) : this.camYaw;
    const f = new THREE.Vector2(Math.sin(yaw), Math.cos(yaw));
    const r = new THREE.Vector2(-Math.cos(yaw), Math.sin(yaw));
    let mx = f.x * fwd + r.x * side;
    let mz = f.y * fwd + r.y * side;
    if (!fwd && !side && this.moveTo) {
      const dx = this.moveTo.x - this.pos.x;
      const dz = this.moveTo.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.15) this.moveTo = null;
      else {
        mx = dx / d;
        mz = dz / d;
        run = d > 6;
      }
    }
    const len = Math.hypot(mx, mz);
    const want = len > 0.01 ? (run ? RUN : WALK) : 0;
    this.speed += (want - this.speed) * (1 - Math.exp(-dt * 10));
    if (len > 0.01) {
      mx /= len;
      mz /= len;
      this.pos.x += mx * this.speed * dt;
      this.pos.z += mz * this.speed * dt;
      if (this.mode !== 'first') this.yaw = turn(this.yaw, Math.atan2(mx, mz), dt * 10);
    }
    if (this.mode === 'first') this.yaw = this.camYaw;
    this.collide();

    // Body: position, facing and the matching animation.
    const b = this.body;
    b.pos.copy(this.pos);
    b.target.copy(this.pos);
    b.yaw = this.yaw;
    b.targetYaw = this.yaw;
    const anim = this.speed > 2.6 ? 'run' : this.speed > 0.25 ? 'walk' : 'idle';
    if (anim !== b.anim) b.play(anim, 0.2);
    b.update(dt);
    this.sim.setPlayer({ x: this.pos.x, z: this.pos.z, ry: this.yaw });

    // Camera.
    const eye = (b.height || 1.75) * 0.93;
    if (this.mode === 'first') {
      cam.position.set(this.pos.x + Math.sin(this.yaw) * 0.12, eye, this.pos.z + Math.cos(this.yaw) * 0.12);
      const look = new THREE.Vector3(Math.sin(this.camYaw) * Math.cos(this.camPitch), Math.sin(this.camPitch), Math.cos(this.camYaw) * Math.cos(this.camPitch));
      cam.lookAt(cam.position.clone().add(look));
    } else if (this.mode === 'third') {
      const tgt = new THREE.Vector3(this.pos.x, eye * 0.88, this.pos.z);
      const back = new THREE.Vector3(-Math.sin(this.camYaw) * Math.cos(this.camPitch), Math.sin(this.camPitch), -Math.cos(this.camYaw) * Math.cos(this.camPitch));
      const want3 = tgt.clone().addScaledVector(back, this.camDist);
      // Keep a little off the player's shoulder so the square ahead stays in view.
      want3.x += Math.cos(this.camYaw) * -0.35;
      want3.z += Math.sin(this.camYaw) * 0.35;
      want3.y = Math.max(0.4, want3.y);
      cam.position.lerp(want3, 1 - Math.exp(-dt * 10));
      cam.lookAt(tgt);
    } else {
      this.view.controls.target.lerp(new THREE.Vector3(this.pos.x, 1.0, this.pos.z), 1 - Math.exp(-dt * 3));
    }

    this.updatePrompt();
    this.uiTimer = (this.uiTimer || 0) + dt;
    if (this.uiTimer > 0.25) {
      this.uiTimer = 0;
      this.balance = this.sim.player?.balance ?? this.balance;
      this.ui.bar.querySelector('.nm').textContent = this.name;
      this.ui.bar.querySelector('.w').textContent = `${this.balance.toFixed(3)} USDs`;
      if (this.target && !this.sub) {
        const span = this.ui.orders.querySelector('.hd span');
        if (span) span.textContent = this.person(this.target)?.act || '';
        if (!this.person(this.target)?.group.visible) this.setTarget(null);
      }
    }
  }

  collide() {
    const p = this.pos;
    for (const o of OBSTACLES) {
      const dx = p.x - o.x;
      const dz = p.z - o.z;
      const d = Math.hypot(dx, dz);
      const min = o.r + 0.3;
      if (d < min && d > 1e-4) {
        p.x = o.x + (dx / d) * min;
        p.z = o.z + (dz / d) * min;
      }
    }
    for (const r of this.people()) {
      if (r === this.body || !r.group.visible) continue;
      const dx = p.x - r.pos.x;
      const dz = p.z - r.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.5 && d > 1e-4) {
        p.x = r.pos.x + (dx / d) * 0.5;
        p.z = r.pos.z + (dz / d) * 0.5;
      }
    }
    const rr = Math.hypot(p.x, p.z);
    if (rr > WALK_RADIUS) {
      p.x *= WALK_RADIUS / rr;
      p.z *= WALK_RADIUS / rr;
    }
  }

  updatePrompt() {
    const el = this.ui.prompt;
    const st = this.sim.stallNearPlayer(2.4);
    if (!st) {
      el.classList.remove('show');
      return;
    }
    const owner = this.sim.owners[st.id];
    const away = owner.state !== 'work';
    const busy = owner.customer && owner.customer !== 'you';
    const text = away ? `${owner.def.name} is away from the ${st.name}` : busy ? `${owner.def.name} is serving someone…` : null;
    el.classList.toggle('off', !!text);
    const html = text ? esc(text) : `<kbd>E</kbd>Buy a ${esc(st.service.label.toLowerCase())} · <b>${st.service.price} USDs</b> from ${esc(owner.def.name)}`;
    if (el.dataset.html !== html) {
      el.innerHTML = html;
      el.dataset.html = html;
    }
    el.classList.add('show');
  }
}

const ACK = {
  come: () => 'Coming over.',
  follow: () => 'Right behind you.',
  wait: () => 'I’ll wait here.',
  dance: () => 'Watch this!',
  wave: () => '👋',
  cheer: () => 'Woo!',
  laugh: () => 'Ha!',
  think: () => 'Hmm…',
  point: () => 'Over there!',
  shrug: () => '¯\\_(ツ)_/¯',
  nod: () => 'Mm-hm.',
  facepalm: () => 'Oh no.',
  sit: () => 'Taking a seat.',
  fire: () => 'Off to the fire.',
  work: () => 'Back to the stall.',
  leave: () => 'Heading home. Bye!',
  buy: (arg) => `Off to buy a ${STALLS.find((s) => s.id === arg)?.service.label.toLowerCase() || 'something'}.`,
  treat: (arg) => `I’ll get you a ${STALLS.find((s) => s.id === arg)?.service.label.toLowerCase() || 'treat'}.`,
  tip: () => 'Tipping the performer.',
  chat: () => 'Going to say hello.',
};

function esc(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

function turn(from, to, k) {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return from + d * Math.min(1, k);
}

