import './style.css';
import * as THREE from 'three';
import { createScene, QUALITY } from './scene.js';
import { buildSquare } from './props.js';
import { Resident } from './residents.js';
import { PaymentFx } from './fx.js';
import { Hud } from './hud.js';
import { connect } from './net.js';
import { Bubbles } from './bubbles.js';
import { Overheard } from './overheard.js';
import { Mind } from './mind.js';
import { LifePanel } from './life-panel.js';
import { addTimeControls } from './time-controls.js';
import { addNightlife } from './nightlife.js';
import { Player } from './player.js';
import { AGENTS, visitorLook } from '../shared/world.js';

const container = document.getElementById('world');
const loading = document.getElementById('loading');
const progress = (t) => (loading.querySelector('p').textContent = t);

const view = createScene(container);
const hud = new Hud();
const fx = new PaymentFx(view.scene);
const residents = new Map();
const visitors = new Map();
const snapById = new Map();
/** How many visitors the offline sim lets in at once: ?visitors=N, or by quality. */
const VISITORS = (() => {
  const v = Number(new URLSearchParams(location.search).get('visitors'));
  if (Number.isFinite(v) && new URLSearchParams(location.search).has('visitors')) return Math.max(0, Math.min(24, Math.floor(v)));
  return { high: 12, medium: 8, low: 4 }[QUALITY] ?? 8;
})();
let fire = null;
let follow = null;
/** How fast time runs: 0 is paused. Only the offline simulation can change it. */
let speed = 1;

function select(id) {
  hud.select(id);
  follow = id ? residents.get(id) || visitors.get(id) || null : null;
  for (const r of residents.values()) r.ring.visible = r.info.id === id;
  for (const v of visitors.values()) v.ring.visible = v.info.id === id;
  player?.onSelected(id);
  drawPanels();
}

/** Cards, the resident panel and what is on their mind. */
function drawPanels() {
  hud.tick(snapById);
  lifePanel.render(hud.selected);
  mind.render(hud.selected);
}

// ── Conversations and nightlife: speech bubbles, the Overheard log, the mind panel ──
const person = (id) => residents.get(id) || visitors.get(id);
const nameOf = (id) => (id === 'you' ? player?.name || 'You' : person(id)?.info?.name || hud.names?.[id] || id);
const bubbles = new Bubbles(person);
const overheard = new Overheard({ nameOf, onSelect: (id) => select(id) });
const mind = new Mind({
  nameOf,
  onSelect: (id) => select(id),
  // What the brain knows to answer in character: the person's look and role, plus their live needs and action.
  agentOf: (id) => {
    const info = person(id)?.info || {};
    const s = snapById.get(id) || {};
    return { id, name: info.name || nameOf(id), role: info.role, needs: s.needs, act: s.act };
  },
  whoOf: (id) => person(id)?.info,
  hourOf: () => {
    const m = /^(\d\d):(\d\d)$/.exec(document.getElementById('stat-clock')?.textContent || '');
    return m ? Number(m[1]) + Number(m[2]) / 60 : null;
  },
  hasLife: (id) => Boolean(hud.state?.agents.find((a) => a.id === id)?.life),
  onExchange: (id, said, r) => {
    bubbles.say(id, r.text);
    overheard.chat(id, said, r);
  },
});
// Created after the mind panel, so it sits right below the needs.
const lifePanel = new LifePanel({
  lifeOf: (id) => hud.state?.agents.find((a) => a.id === id)?.life || null,
  nameOf,
  onSelect: (id) => select(id),
});
let night = null;
hud.visitorInfo = (id) => visitors.get(id)?.info;
bubbles.onLine = (q) => overheard.line(q);
function conversationEvent(e) {
  if (e.type === 'chat') bubbles.typing(e.a, e.b);
  else if (e.type === 'talk') {
    overheard.begin(e);
    bubbles.play(e);
  } else if (e.type === 'treat') overheard.note(`${e.fromName || nameOf(e.from)} treated ${e.toName || nameOf(e.to)} to ${e.label}${e.price ? ` (${e.price} USDs)` : ''}`);
  else if (e.type === 'gift') overheard.note(`${nameOf(e.from)} gave ${nameOf(e.to)} a bouquet`);
  else if (e.type === 'life') {
    // Wishes come true often; the log keeps to the bigger news.
    if (e.kind !== 'want') overheard.note(String(e.text));
    mind.brain?.note?.(String(e.text), [e.who]);
  }
}
// ── end conversations and nightlife ──
// ── Play mode: walk the square as your own three.ws avatar and give people orders ──
// Photo mode: draw one frame and read it back in the same task (no preserveDrawingBuffer needed).
const snapshot = () => {
  view.composer.render(1 / 60);
  return view.renderer.domElement.toDataURL('image/jpeg', 0.92);
};
const player = new Player({ view, person, people: () => [...residents.values(), ...visitors.values()], select, nameOf, snapshot });
// ── end play mode ──
hud.onSelect = select;
view.renderer.domElement.addEventListener('dblclick', () => select(null));
// Grabbing the view by hand stops following.
view.controls.addEventListener('start', () => {
  if (follow) follow = null;
});

async function boot() {
  progress('Loading Hansaplatz…');
  await view.loadEnvironment('');
  progress('Setting up the stalls…');
  const square = await buildSquare(view.scene);
  fire = square.fire;
  night = addNightlife(view.scene);
  progress('Waking the residents…');
  for (const def of AGENTS) {
    const r = new Resident(def, view.scene, view.renderer);
    r.onSelect = (res) => select(res.info.id);
    residents.set(def.id, r);
  }
  await Promise.allSettled([...residents.values()].map((r) => r.load()));
  loading.classList.add('done');
  setTimeout(() => loading.remove(), 900);

  connect({
    visitors: VISITORS,
    onHello(state, snap) {
      hud.setState(state);
      applySnap(snap, true);
    },
    onSnap: (snap) => applySnap(snap, false),
    onState: (state) => hud.setState(state),
    onBrain: (brain) => mind.setBrain(brain),
    onSim: (sim, opts) => player.attach(sim, opts),
    onTime: (time) => addTimeControls(document.querySelector('.brand'), time, (n) => (speed = n)),
    onEvent(e) {
      hud.event(e);
      conversationEvent(e);
      player.event(e);
      const a = residents.get(e.buyer) || visitors.get(e.buyer) || (e.buyer === 'you' ? player.body : null);
      const b = residents.get(e.seller);
      if (!a || !b) return;
      const key = `${e.buyer}:${e.seller}`;
      if (e.type === 'pay:start') fx.pending(key, a.pos, b.pos);
      else if (e.type === 'pay:ok') fx.settle(key, a.pos, b.pos, `+${e.price} USDs`);
      else if (e.type === 'pay:fail') fx.fail(key);
    },
    onDisconnect() {
      document.body.classList.add('reconnecting');
    },
  });
}

function applySnap(snap, first) {
  document.body.classList.remove('reconnecting');
  hud.clock(snap.hour);
  for (const s of snap.agents) {
    snapById.set(s.id, s);
    residents.get(s.id)?.apply(s, first);
  }
  applyVisitors(snap.visitors || []);
  if (hud.state) {
    for (const a of hud.state.agents) residents.get(a.id)?.setBalance(`${Number(a.balance).toFixed(4)} USDs`);
  }
}

/** One renderer per visitor slot, restyled whenever someone new walks in. */
function applyVisitors(list) {
  const here = new Set();
  for (const s of list) {
    here.add(s.id);
    snapById.set(s.id, s);
    const info = { id: s.id, ...visitorLook(s.slot, s.seed), role: 'Visitor' };
    let v = visitors.get(s.id);
    if (!v) {
      v = new Resident(info, view.scene, view.renderer, { visitor: true });
      v.seed = s.seed;
      v.onSelect = (res) => select(res.info.id);
      visitors.set(s.id, v);
      // load() dresses the body from the latest look, even if someone new arrived meanwhile.
      v.load().catch((e) => console.warn(e.message));
      v.apply(s, true);
    } else if (v.seed !== s.seed) {
      v.seed = s.seed;
      v.restyle(info);
      v.apply(s, true);
    } else {
      v.apply(s, !v.group.visible);
    }
    v.setVisible(true);
  }
  for (const [id, v] of visitors) if (!here.has(id) && v.group.visible) v.setVisible(false);
}

const clock = new THREE.Timer();
const followTarget = new THREE.Vector3();
let hudTimer = 0;
// ?capture=1: tests can freeze the loop and grab one rendered frame as JPEG.
const capture = new URLSearchParams(location.search).has('capture');
if (capture) {
  window.__grab = (steps = 1) => {
    window.__still = true;
    for (let i = 0; i < steps; i++) {
      for (const r of residents.values()) r.update(1 / 30);
      for (const v of visitors.values()) v.update(1 / 30);
      fire?.userData.update?.(i / 30);
      night?.update(i / 30 + 0.2);
      player.update(1 / 30);
      if (!player.drivesCamera) view.controls.update();
      view.composer.render(1 / 30);
    }
    return view.renderer.domElement.toDataURL('image/jpeg', 0.92);
  };
}

function frame() {
  if (window.__still) return requestAnimationFrame(frame);
  clock.update();
  const dt = Math.min(clock.getDelta(), 0.1);
  const t = clock.getElapsed();
  // Bodies keep up with the clock; past a point they only need to look quick, not move in jumps.
  const bodyDt = Math.min(dt * speed, 0.2);
  for (const r of residents.values()) r.update(bodyDt);
  for (const v of visitors.values()) if (v.group.visible) v.update(bodyDt);
  fire?.userData.update?.(t);
  night?.update(t);
  bubbles.update(dt);
  fx.update(dt);
  player.update(dt);
  if (follow && !player.active) {
    followTarget.set(follow.pos.x, 1.15, follow.pos.z);
    view.controls.target.lerp(followTarget, 1 - Math.exp(-dt * 3));
  }
  if (!player.drivesCamera) view.controls.update();
  view.composer.render(dt);
  view.labels.render(view.scene, view.camera);
  hudTimer += dt;
  if (hudTimer > 0.1) {
    hudTimer = 0;
    drawPanels();
  }
  requestAnimationFrame(frame);
}

boot().catch((e) => {
  console.error(e);
  progress(`Could not load the world: ${e.message}`);
});
requestAnimationFrame(frame);
