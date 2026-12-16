/**
 * Fit a three.ws animation clip to an avatar body, so feet stay on the ground
 * and limbs bend the way the clip was authored. DOM-free, so the poses can be
 * measured in Node (test/clips.test.mjs).
 *
 * Four things can go wrong between a clip file and a body, and each is handled here:
 *
 * 1. The retargeter reads the body's rest pose from the object it is given, so
 *    it must be given one that has never been animated: pass the loaded avatar
 *    itself, not the clone that is playing. Fitting against a body in motion
 *    bakes that moment's pose into every later clip.
 * 2. Some clips (the `xbot-*` ones) were authored on a rig whose bones all rest
 *    aligned with the world. Played as they are, the legs point at the sky.
 * 3. Seated clips start with the hips already low, so scaling them by their
 *    first frame would lift a seated person to standing height.
 * 4. Clips start and wander off-centre, which slides a body away from where the
 *    simulation says it is standing.
 */
import * as THREE from 'three';
import {
  canonicalNodeMapFromObject, clipHipBaselineY, hipRestLocalHeight, parseClipJSON, retargetClipToObject,
} from './vendor/three-ws/animation-retarget.js';
import { CANONICAL_PARENT, CANONICAL_REST_POSITION, CANONICAL_REST_WORLD } from './vendor/three-ws/animation-canonical-rest.js';

const STANDING_HIPS = CANONICAL_REST_POSITION.Hips[1];
/** A clip whose hips start below this share of standing height is a seated or lying one. */
const LOWERED = 0.8;
/** How far a clip may carry a body from its spot, in metres. */
const MAX_ROAM = 0.45;
const IDENTITY = new THREE.Quaternion();
const quat = (a) => (a ? new THREE.Quaternion(a[0], a[1], a[2], a[3]) : IDENTITY);

/**
 * True for a clip authored on a world-aligned rig. The canonical thigh rests
 * turned half way round, so a clip that keeps both thighs near no rotation at
 * all was not authored on it.
 */
export function isWorldAligned(clip) {
  return ['LeftUpLeg', 'RightUpLeg'].every((bone) => {
    const t = clip.tracks.find((x) => x.name === `${bone}.quaternion`);
    if (!t) return false;
    return quat(t.values).angleTo(quat(CANONICAL_REST_WORLD[bone])) > (2 * Math.PI) / 3;
  });
}

/** Re-express a world-aligned clip's rotations in the canonical rig's bone frames. */
export function rebaseWorldAligned(clip) {
  const q = new THREE.Quaternion();
  for (const t of clip.tracks) {
    const [bone, prop] = t.name.split('.');
    if (prop !== 'quaternion' || !CANONICAL_REST_WORLD[bone]) continue;
    const own = quat(CANONICAL_REST_WORLD[bone]);
    const parentInv = quat(CANONICAL_REST_WORLD[CANONICAL_PARENT[bone]]).clone().invert();
    for (let i = 0; i < t.values.length; i += 4) {
      q.fromArray(t.values, i).premultiply(parentInv).multiply(own).normalize().toArray(t.values, i);
    }
  }
  return clip;
}

/** A bare copy of a body's node tree (no meshes), for posing without touching the original. */
export function skeletonOf(root) {
  const copy = (n) => {
    const o = n.isBone ? new THREE.Bone() : new THREE.Object3D();
    o.name = n.name;
    o.position.copy(n.position);
    o.quaternion.copy(n.quaternion);
    o.scale.copy(n.scale);
    for (const c of n.children) o.add(copy(c));
    return o;
  };
  const rig = copy(root);
  rig.position.set(0, 0, 0);
  rig.quaternion.identity();
  rig.scale.set(1, 1, 1);
  rig.updateMatrixWorld(true);
  return rig;
}

/**
 * Centre a fitted clip on the spot it plays at and put its lowest foot at the
 * height the feet rest at. Edits the Hips track in place.
 */
function settle(clip, rig, { travels }) {
  const names = canonicalNodeMapFromObject(rig);
  const node = (bone) => rig.getObjectByName(names.get(bone) || '');
  const hips = node('Hips');
  const feet = [node('LeftFoot'), node('RightFoot')].filter(Boolean);
  const track = hips && clip.tracks.find((t) => t.name === `${hips.name}.position`);
  if (!track) return clip;

  const v = track.values;
  const n = v.length / 3;
  const world = Array.from({ length: n }, (_, i) => new THREE.Vector3().fromArray(v, i * 3).applyMatrix4(hips.parent.matrixWorld));

  // Walks and runs: the simulation does the travelling, so take out the net drift.
  if (travels && n > 1) {
    const span = track.times[n - 1] - track.times[0] || 1;
    const dx = world[n - 1].x - world[0].x;
    const dz = world[n - 1].z - world[0].z;
    world.forEach((p, i) => {
      const k = (track.times[i] - track.times[0]) / span;
      p.x -= dx * k;
      p.z -= dz * k;
    });
  }
  // Centre it, and shrink the steps of a dance that covers too much floor.
  const mid = (c) => (Math.min(...world.map((p) => p[c])) + Math.max(...world.map((p) => p[c]))) / 2;
  const mx = mid('x');
  const mz = mid('z');
  const reach = Math.max(...world.map((p) => Math.hypot(p.x - mx, p.z - mz)));
  const shrink = reach > MAX_ROAM ? MAX_ROAM / reach : 1;
  for (const p of world) {
    p.x = (p.x - mx) * shrink;
    p.z = (p.z - mz) * shrink;
  }

  // Feet: the lowest the ankles get over the clip should be where they rest.
  if (feet.length) {
    const at = new THREE.Vector3();
    const lowest = () => Math.min(...feet.map((f) => f.getWorldPosition(at).y));
    const rest = lowest();
    const mixer = new THREE.AnimationMixer(rig);
    mixer.clipAction(clip).play();
    let low = Infinity;
    const steps = Math.max(8, Math.min(48, Math.ceil(clip.duration * 8)));
    for (let i = 0; i < steps; i++) {
      mixer.setTime((clip.duration * i) / steps);
      rig.updateMatrixWorld(true);
      low = Math.min(low, lowest());
    }
    mixer.stopAllAction();
    for (const p of world) p.y += rest - low;
  }

  const inv = hips.parent.matrixWorld.clone();
  // The skeleton is posed by now only below the hips, so its parent frame is still at rest.
  inv.invert();
  world.forEach((p, i) => p.applyMatrix4(inv).toArray(v, i * 3));
  return clip;
}

/**
 * Turn a clip file into an AnimationClip that plays correctly on `body`.
 *
 * @param {object} json  the clip as three.ws serves it
 * @param {string} name
 * @param {THREE.Object3D} body  the avatar as loaded, never animated
 * @param {{travels?: boolean}} [opts]  travels: a gait whose forward motion the simulation supplies
 */
export function fitClip(json, name, body, { travels = false } = {}) {
  const source = parseClipJSON(json, name);
  if (isWorldAligned(source)) rebaseWorldAligned(source);
  const hipHeight = hipRestLocalHeight(body);
  const start = clipHipBaselineY(source);
  const from = start < STANDING_HIPS * LOWERED ? STANDING_HIPS : start;
  const hipScale = start > 0 && hipHeight > 0 ? hipHeight / from : 1;
  const res = retargetClipToObject(source, body, { hipScale });
  if (!res.clip) throw new Error(`clip ${name} does not fit this avatar (${Math.round(res.coverage * 100)}%)`);
  return settle(res.clip, skeletonOf(body), { travels });
}
