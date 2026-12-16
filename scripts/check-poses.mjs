#!/usr/bin/env node
/**
 * Measure every animation the residents use on every body they wear, with the
 * real files from three.ws, and fail if a pose is broken: feet off the ground,
 * knees above the hips while standing, or a body carried away from its spot.
 *
 *   npm run check:poses
 */
import * as THREE from 'three';
import { fitClip, skeletonOf } from '../src/clips.js';
import { CLIPS, IN_PLACE, MOOD_IDLE } from '../src/clip-names.js';
import { canonicalNodeMapFromObject } from '../src/vendor/three-ws/animation-retarget.js';
import { AGENTS, THREE_WS } from '../shared/world.js';

const get = async (path) => {
  const r = await fetch(`${THREE_WS}${path}`);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r;
};

/** The node tree of a GLB, without meshes or textures (those need a browser). */
function nodesOf(buf) {
  const len = buf.readUInt32LE(12);
  const j = JSON.parse(buf.subarray(20, 20 + len));
  const joints = new Set((j.skins || []).flatMap((s) => s.joints));
  const nodes = j.nodes.map((d, i) => {
    const o = joints.has(i) ? new THREE.Bone() : new THREE.Object3D();
    o.name = THREE.PropertyBinding.sanitizeNodeName(d.name || '');
    if (d.matrix) o.applyMatrix4(new THREE.Matrix4().fromArray(d.matrix));
    if (d.translation) o.position.fromArray(d.translation);
    if (d.rotation) o.quaternion.fromArray(d.rotation);
    if (d.scale) o.scale.fromArray(d.scale);
    return o;
  });
  j.nodes.forEach((d, i) => (d.children || []).forEach((c) => nodes[i].add(nodes[c])));
  const root = new THREE.Group();
  for (const i of j.scenes[j.scene || 0].nodes) root.add(nodes[i]);
  root.updateMatrixWorld(true);
  return root;
}

const names = [...new Set([...Object.values(CLIPS).flatMap((e) => [e.m, e.f].flat()), ...Object.values(MOOD_IDLE)])];
const bodies = [...new Set(AGENTS.map((a) => a.avatar))];
const clips = new Map();
for (const n of names) clips.set(n, await (await get(`/animations/clips/${n}.json`)).json());

let bad = 0;
for (const slug of bodies) {
  const body = nodesOf(Buffer.from(await (await get(`/avatars/${slug}.glb`)).arrayBuffer()));
  const rig = skeletonOf(body);
  const map = canonicalNodeMapFromObject(rig);
  const y = (b) => rig.getObjectByName(map.get(b)).getWorldPosition(new THREE.Vector3());
  const restFoot = Math.min(y('LeftFoot').y, y('RightFoot').y);
  const restHips = y('Hips').y;
  for (const n of names) {
    const clip = fitClip(clips.get(n), n, body, { travels: IN_PLACE.has(n) });
    const still = skeletonOf(body);
    const at = (b) => still.getObjectByName(map.get(b)).getWorldPosition(new THREE.Vector3());
    const mixer = new THREE.AnimationMixer(still);
    mixer.clipAction(clip).play();
    const why = new Set();
    let low = Infinity;
    for (let i = 0; i < 16; i++) {
      mixer.setTime((clip.duration * i) / 16);
      still.updateMatrixWorld(true);
      const hips = at('Hips');
      const seated = hips.y < restHips * 0.75;
      low = Math.min(low, at('LeftFoot').y, at('RightFoot').y);
      if (at('Head').y < hips.y + 0.3) why.add('head below the shoulders');
      if (!seated && Math.min(at('LeftFoot').y, at('RightFoot').y) > hips.y - 0.4) why.add('both feet up at the hips');
      if (Math.hypot(hips.x, hips.z) > 0.55) why.add('wanders off its spot');
    }
    if (Math.abs(low - restFoot) > 0.06) why.add(`feet ${(low - restFoot).toFixed(2)} m off the ground`);
    if (why.size) {
      bad++;
      console.log(`✗ ${slug} / ${n}: ${[...why].join(', ')}`);
    }
  }
}
console.log(bad ? `${bad} broken poses` : `All ${names.length} clips stand, sit and dance properly on ${bodies.length} bodies.`);
process.exit(bad ? 1 : 0);
