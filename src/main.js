import './style.css';
import * as THREE from 'three';
import { createScene } from './scene.js';
import { buildSquare } from './props.js';
import { Resident } from './residents.js';
import { PaymentFx } from './fx.js';
import { Hud } from './hud.js';
import { connect } from './net.js';
import { AGENTS } from '../shared/world.js';

const container = document.getElementById('world');
const loading = document.getElementById('loading');
const progress = (t) => (loading.querySelector('p').textContent = t);

const view = createScene(container);
const hud = new Hud();
const fx = new PaymentFx(view.scene);
const residents = new Map();
const snapById = new Map();
let fire = null;
let follow = null;

function select(id) {
  hud.select(id);
  follow = id ? residents.get(id) : null;
  for (const r of residents.values()) r.ring.visible = r.info.id === id;
}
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
    onHello(state, snap) {
      hud.setState(state);
      applySnap(snap, true);
    },
    onSnap: (snap) => applySnap(snap, false),
    onState: (state) => hud.setState(state),
    onEvent(e) {
      hud.event(e);
      const a = residents.get(e.buyer);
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
  if (hud.state) {
    for (const a of hud.state.agents) residents.get(a.id)?.setBalance(`${Number(a.balance).toFixed(4)} USDs`);
  }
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
      fire?.userData.update?.(i / 30);
      view.controls.update();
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
  for (const r of residents.values()) r.update(dt);
  fire?.userData.update?.(t);
  fx.update(dt);
  if (follow) {
    followTarget.set(follow.pos.x, 1.15, follow.pos.z);
    view.controls.target.lerp(followTarget, 1 - Math.exp(-dt * 3));
  }
  view.controls.update();
  view.composer.render(dt);
  view.labels.render(view.scene, view.camera);
  hudTimer += dt;
  if (hudTimer > 0.1) {
    hudTimer = 0;
    hud.tick(snapById);
  }
  requestAnimationFrame(frame);
}

boot().catch((e) => {
  console.error(e);
  progress(`Could not load the world: ${e.message}`);
});
requestAnimationFrame(frame);
