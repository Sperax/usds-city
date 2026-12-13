/**
 * The residents as three.ws avatars.
 *
 * Avatars and animation clips are loaded live from three.ws (served with open
 * CORS) and retargeted per rig with three.ws's own retargeting code, vendored
 * in src/vendor/three-ws. The server (or the offline sim) says where each
 * resident is and what they are doing; this module smooths the motion and
 * blends the matching animation. Visitors use the same class with a lighter
 * name tag, and each visitor slot is restyled in place for every new arrival.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import {
  clipHipBaselineY, hipRestLocalHeight, parseClipJSON, retargetClipToObject,
} from './vendor/three-ws/animation-retarget.js';
import { THREE_WS } from '../shared/world.js';

/** Semantic animation names from the sim → three.ws clip names (male / female gait). */
const CLIPS = {
  walk: { m: 'walk', f: 'av-walk-feminine' },
  run: { m: 'jog', f: 'jog' },
  idle: { m: 'av-idle-male', f: 'av-idle-female' },
  work: { m: 'av-idle-breath', f: 'av-idle-breath' },
  serve: { m: 'xbot-agree', f: 'xbot-agree' },
  pay: { m: 'think', f: 'think' },
  sit: { m: 'sitidle', f: 'sitidle' },
  'sit-think': { m: 'sitloop', f: 'sitloop' },
  dance: { m: ['av-dance-shuffle', 'av-rap-dance', 'dance'], f: ['av-dance-shuffle', 'rumba', 'av-offabean-dance'] },
  groove: { m: 'av-listening-music', f: 'av-listening-music' },
  dj: { m: 'av-banging-tunes', f: 'av-banging-tunes' },
  play: { m: 'av-conductor', f: 'av-conductor' },
  cut: { m: 'xbot-agree', f: 'xbot-agree' },
  chat: { m: ['nod', 'shrug', 'xbot-agree', 'think'], f: ['nod', 'xbot-agree', 'shrug', 'think'] },
  cheer: { m: 'av-cheering', f: 'av-cheering' },
  shrug: { m: 'shrug', f: 'shrug' },
  wave: { m: 'wave', f: 'wave' },
  // Conversation emotes.
  laugh: { m: 'av-joy', f: 'av-joy' },
  nod: { m: 'nod', f: 'nod' },
  point: { m: 'point', f: 'point' },
  think: { m: 'think', f: 'think' },
  facepalm: { m: 'facepalm', f: 'facepalm' },
  phone: { m: 'av-call-me', f: 'av-call-me' },
  sigh: { m: 'xbot-sad-pose', f: 'xbot-sad-pose' },
};
const IN_PLACE = new Set(['walk', 'av-walk-feminine', 'jog']);

const gltf = new GLTFLoader()
  .setMeshoptDecoder(MeshoptDecoder)
  .setDRACOLoader(new DRACOLoader().setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/'));

const avatarCache = new Map();
const clipJsonCache = new Map();
/** Retargeted clips per avatar body: every clone of one avatar shares bone names and rest pose. */
const retargetCache = new Map();

function loadAvatar(slug, renderer) {
  if (!avatarCache.has(slug)) {
    if (!gltf.ktx2) {
      gltf.setKTX2Loader(new KTX2Loader().setTranscoderPath('https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/libs/basis/').detectSupport(renderer));
      gltf.ktx2 = true;
    }
    // A three.ws avatar slug, or the full URL of any GLB (e.g. one from the three.ws gallery).
    const url = /^https?:\/\//.test(slug) ? slug : `${THREE_WS}/avatars/${slug}.glb`;
    avatarCache.set(slug, gltf.loadAsync(url).then((g) => g.scene));
  }
  return avatarCache.get(slug);
}

function loadClipJson(name) {
  if (!clipJsonCache.has(name)) {
    clipJsonCache.set(name, fetch(`${THREE_WS}/animations/clips/${name}.json`).then((r) => {
      if (!r.ok) throw new Error(`clip ${name}: HTTP ${r.status}`);
      return r.json();
    }));
  }
  return clipJsonCache.get(name);
}

/** Remove a looping clip's forward drift from the Hips track, keeping the bob. */
function makeInPlace(clip) {
  for (const t of clip.tracks) {
    if (!t.name.endsWith('.position')) continue;
    const v = t.values;
    const n = v.length / 3;
    if (n < 2) continue;
    const T = t.times[n - 1] - t.times[0] || 1;
    // The track is in the rig's hips-parent frame, where "forward" may be any
    // axis, so remove the net drift on all three. A loop's net vertical drift is
    // zero, so the bob survives.
    const drift = [0, 1, 2].map((c) => v[(n - 1) * 3 + c] - v[c]);
    const start = [v[0], v[1], v[2]];
    const horizontalStart = [0, 1, 2].map((c) => (Math.abs(drift[c]) > 0.05 ? start[c] : 0));
    for (let i = 0; i < n; i++) {
      const k = (t.times[i] - t.times[0]) / T;
      for (let c = 0; c < 3; c++) v[i * 3 + c] -= drift[c] * k + horizontalStart[c];
    }
  }
  return clip;
}

/** Scale the model so its height is about `meters`; returns the factor. */
function normalizeHeight(obj, meters) {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  const h = box.max.y - box.min.y;
  if (!(h > 0.1)) return 1;
  const s = meters / h;
  obj.scale.multiplyScalar(s);
  obj.position.y -= box.min.y * s;
  return s;
}

export class Resident {
  constructor(info, scene, renderer, { visitor = false } = {}) {
    this.info = info;
    this.visitor = visitor;
    this.scene = scene;
    this.renderer = renderer;
    this.group = new THREE.Group();
    this.group.name = info.id;
    this.pos = new THREE.Vector3();
    this.target = new THREE.Vector3();
    this.yaw = 0;
    this.targetYaw = 0;
    this.anim = 'idle';
    this.actions = new Map();
    this.current = null;
    this.ready = false;
    this.variant = Math.floor(Math.random() * 3);
    scene.add(this.group);

    // Soft contact shadow under the feet.
    const blob = new THREE.Mesh(new THREE.CircleGeometry(0.42, 32).rotateX(-Math.PI / 2), blobMaterial());
    blob.position.y = 0.004;
    blob.renderOrder = 1;
    this.group.add(blob);

    // Selection ring.
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.46, 0.54, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x7cf2c8, transparent: true, opacity: 0.85, depthWrite: false }),
    );
    this.ring.position.y = 0.006;
    this.ring.visible = false;
    this.group.add(this.ring);

    // Name tag. Visitors get a small one that only says more while they pay.
    const el = document.createElement('div');
    if (visitor) {
      el.className = 'tag visitor';
      el.innerHTML = '<b></b><span class="act"></span>';
      el.querySelector('b').textContent = info.name;
      this.group.visible = false;
    } else {
      el.className = 'tag';
      el.innerHTML = `<b>${info.name}</b><span class="role">${info.role}</span><span class="bal"></span><span class="act"></span>`;
      el.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        this.onSelect?.(this);
      });
    }
    this.tagEl = el;
    this.tag = new CSS2DObject(el);
    this.tag.position.set(0, visitor ? 1.95 : 2.05, 0);
    this.group.add(this.tag);
  }

  async load() {
    const src = await loadAvatar(this.info.avatar, this.renderer);
    const model = SkeletonUtils.clone(src);
    const look = this.info.look || {};
    model.traverse((o) => {
      if (o.isMesh || o.isSkinnedMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false;
        if (!o.material) return;
        // Clones share materials; give each resident their own before recolouring.
        o.material = o.material.clone();
        o.material.envMapIntensity = 1.0;
        const name = o.material.name || '';
        if (look.glasses === false && /Glasses/i.test(name)) o.visible = false;
        const tint = /Outfit_Top/.test(name) ? look.top : /Outfit_Bottom/.test(name) ? look.bottom
          : /Outfit_Footwear/.test(name) ? look.shoes : /Hair/.test(name) ? look.hair : null;
        if (tint) recolor(o.material, tint);
      }
    });
    this.holder = new THREE.Group();
    this.holder.add(model);
    this.height = look.height || (this.info.gait === 'f' ? 1.68 : 1.8);
    normalizeHeight(this.holder, this.height);
    // Hidden until its first clip plays, so nobody shows up in a T-pose.
    model.visible = false;
    this.revealTimer = setTimeout(() => (model.visible = true), 8000);
    this.group.add(this.holder);
    this.model = model;
    this.mixer = new THREE.AnimationMixer(model);
    this.hipHeight = hipRestLocalHeight(model);
    this.ready = true;
    this.play(this.anim, 0);
  }

  async clipFor(semantic) {
    const entry = CLIPS[semantic] || CLIPS.idle;
    let name = entry[this.info.gait] || entry.m;
    if (Array.isArray(name)) name = name[this.variant % name.length];
    if (this.actions.has(name)) return this.actions.get(name);
    const key = `${this.info.avatar}|${name}`;
    if (!retargetCache.has(key)) {
      retargetCache.set(key, (async () => {
        const json = await loadClipJson(name);
        const clip = parseClipJSON(json, name);
        const base = clipHipBaselineY(clip);
        const hipScale = base > 0 && this.hipHeight > 0 ? this.hipHeight / base : 1;
        const res = retargetClipToObject(clip, this.model, { hipScale });
        if (!res.clip) throw new Error(`clip ${name} does not fit ${this.info.avatar} (${Math.round(res.coverage * 100)}%)`);
        if (IN_PLACE.has(name)) makeInPlace(res.clip);
        return res.clip;
      })());
    }
    const promise = (async () => {
      const clip = await retargetCache.get(key);
      const action = this.mixer.clipAction(clip);
      action.setLoop(THREE.LoopRepeat, Infinity);
      return action;
    })();
    this.actions.set(name, promise);
    return promise;
  }

  async play(semantic, fade = 0.35) {
    this.anim = semantic;
    if (!this.ready) return;
    let action;
    try {
      action = await this.clipFor(semantic);
    } catch (e) {
      console.warn(e.message);
      if (semantic !== 'idle') return this.play('idle', fade);
      return;
    }
    if (this.anim !== semantic || action === this.current) return;
    action.reset().setEffectiveWeight(1).fadeIn(this.current ? fade : 0).play();
    if (this.current) this.current.fadeOut(fade);
    this.current = action;
    if (!this.model.visible) {
      clearTimeout(this.revealTimer);
      this.mixer.update(0);
      this.model.visible = true;
    }
  }

  /** Apply one server snapshot of this resident. */
  apply(s, first) {
    this.target.set(s.x, 0, s.z);
    this.targetYaw = s.ry;
    if (first) {
      this.pos.copy(this.target);
      this.yaw = s.ry;
    }
    if (s.anim !== this.anim) this.play(s.anim);
    this.act = s.act;
    this.state = s.state;
    this.needs = s.needs;
    this.tagEl.querySelector('.act').textContent = s.act || '';
    if (this.visitor) this.tagEl.classList.toggle('paying', s.state === 'pay');
  }

  /** A new visitor takes over this slot: same body, new clothes, hair, height and name. */
  restyle(info) {
    this.info = { ...this.info, ...info };
    this.tagEl.querySelector('b').textContent = info.name;
    if (!this.model) return;
    const look = info.look || {};
    this.model.traverse((o) => {
      const tint = o.material?.userData.tint;
      if (!tint) return;
      const name = o.material.name || '';
      const hex = /Outfit_Top/.test(name) ? look.top : /Outfit_Bottom/.test(name) ? look.bottom
        : /Outfit_Footwear/.test(name) ? look.shoes : /Hair/.test(name) ? look.hair : null;
      if (hex) tint.set(hex);
    });
    if (look.height && this.height) {
      const k = look.height / this.height;
      this.holder.scale.multiplyScalar(k);
      this.holder.position.y *= k;
      this.height = look.height;
    }
  }

  setVisible(on) {
    this.group.visible = on;
    this.tag.visible = on;
    this.tagEl.style.display = on ? '' : 'none';
  }

  setBalance(text) {
    this.tagEl.querySelector('.bal').textContent = text;
  }

  update(dt) {
    // Ease toward the authoritative position; snapshots arrive at 5 Hz.
    const k = 1 - Math.exp(-dt * 8);
    const d = this.pos.distanceTo(this.target);
    if (d > 3) this.pos.copy(this.target);
    else this.pos.lerp(this.target, k);
    let dy = this.targetYaw - this.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    this.yaw += dy * (1 - Math.exp(-dt * 7));
    this.group.position.copy(this.pos);
    if (this.holder) this.holder.rotation.y = this.yaw;
    this.mixer?.update(dt);
  }
}

/**
 * Recolour a garment or hair: keep the texture's light and dark detail (its
 * luminance) and replace its hue with `hex`, so folds and stitching survive.
 */
function recolor(material, hex) {
  const tint = new THREE.Color(hex);
  material.userData.tint = tint;
  material.color.set(0xffffff);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTint = { value: tint };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uTint;')
      .replace('#include <map_fragment>', `#include <map_fragment>
float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
diffuseColor.rgb = uTint * clamp(lum * 2.2, 0.0, 1.6);`);
  };
  // One program for every tint: the colour is a per-material uniform, so restyling never recompiles.
  material.customProgramCacheKey = () => 'recolor';
  material.needsUpdate = true;
}

let _blob = null;
function blobMaterial() {
  if (_blob) return _blob;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,0.55)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  _blob = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false });
  return _blob;
}
