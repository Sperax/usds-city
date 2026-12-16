/**
 * Poses, measured: a body built from the canonical rig, small clips made from
 * it, and the joint heights that come out of fitClip(). `npm run check:poses`
 * runs the same measurements on every real clip and avatar from three.ws.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { fitClip, isWorldAligned, skeletonOf } from '../src/clips.js';
import { CANONICAL_PARENT, CANONICAL_REST, CANONICAL_REST_POSITION, CANONICAL_REST_WORLD } from '../src/vendor/three-ws/animation-canonical-rest.js';

const q = (a) => new THREE.Quaternion(...a);

/** The canonical skeleton as a bare node tree, in its rest pose. */
function makeBody() {
  const root = new THREE.Group();
  const bones = Object.fromEntries(Object.keys(CANONICAL_REST).map((n) => [n, Object.assign(new THREE.Bone(), { name: n })]));
  for (const [n, b] of Object.entries(bones)) {
    const parent = CANONICAL_PARENT[n];
    (parent ? bones[parent] : root).add(b);
    b.quaternion.copy(q(CANONICAL_REST[n]));
    const at = new THREE.Vector3(...(CANONICAL_REST_POSITION[n] || CANONICAL_REST_POSITION[parent] || [0, 0, 0]));
    const from = new THREE.Vector3(...(parent ? CANONICAL_REST_POSITION[parent] || [0, 0, 0] : [0, 0, 0]));
    b.position.copy(at.sub(from)).applyQuaternion(parent ? q(CANONICAL_REST_WORLD[parent]).invert() : new THREE.Quaternion());
  }
  root.updateMatrixWorld(true);
  return root;
}

/** A clip file with two identical frames. `rot` gives each bone's local rotation. */
function makeClip(rot, hips = [0, 0.984, 0], end = hips) {
  return {
    name: 't', duration: 1, uuid: 'x', blendMode: 2500,
    tracks: [
      { name: 'Hips.position', type: 'vector', times: [0, 1], values: [...hips, ...end] },
      ...Object.keys(CANONICAL_REST).map((n) => ({ name: `${n}.quaternion`, type: 'quaternion', times: [0, 1], values: [...rot(n), ...rot(n)] })),
    ],
  };
}

function pose(body, clip) {
  const rig = skeletonOf(body);
  const mixer = new THREE.AnimationMixer(rig);
  mixer.clipAction(clip).play();
  mixer.setTime(0.4);
  rig.updateMatrixWorld(true);
  const at = (n) => rig.getObjectByName(n).getWorldPosition(new THREE.Vector3());
  return { hips: at('Hips'), head: at('Head'), foot: at('LeftFoot'), hand: at('LeftHand') };
}

const restClip = (hips, end) => makeClip((n) => CANONICAL_REST[n], hips, end);

test('a clip authored on a world-aligned rig keeps its legs under the body', () => {
  const body = makeBody();
  const json = makeClip(() => [0, 0, 0, 1]);
  const p = pose(body, fitClip(json, 't', body));
  assert.ok(p.foot.y < p.hips.y - 0.6, `foot at ${p.foot.y}, hips at ${p.hips.y}`);
  assert.ok(p.head.y > p.hips.y + 0.4);
  const rest = pose(body, fitClip(restClip(), 't', body));
  for (const k of Object.keys(rest)) assert.ok(rest[k].distanceTo(p[k]) < 0.02, `${k} is ${rest[k].distanceTo(p[k])} m off its rest place`);
});

test('a canonical clip is not mistaken for a world-aligned one', () => {
  const t = (n, v) => new THREE.QuaternionKeyframeTrack(`${n}.quaternion`, [0], v);
  const mk = (v) => new THREE.AnimationClip('c', 1, [t('LeftUpLeg', v('LeftUpLeg')), t('RightUpLeg', v('RightUpLeg'))]);
  assert.equal(isWorldAligned(mk((n) => CANONICAL_REST[n])), false);
  assert.equal(isWorldAligned(mk(() => [0, 0, 0, 1])), true);
  // A seated thigh, swung forward 90 degrees, as in the sitidle clip.
  assert.equal(isWorldAligned(mk(() => [0.04, 0.69, 0.72, -0.1])), false);
});

test('feet stay at their rest height and the body stays on its spot', () => {
  const body = makeBody();
  const rest = skeletonOf(body).getObjectByName('LeftFoot').getWorldPosition(new THREE.Vector3()).y;
  const p = pose(body, fitClip(restClip([1.4, 1.1, -2]), 't', body));
  assert.ok(Math.abs(p.foot.y - rest) < 0.01, `foot at ${p.foot.y}, rest ${rest}`);
  assert.ok(Math.hypot(p.hips.x, p.hips.z) < 0.02);
});

test('a gait loses its forward travel', () => {
  const body = makeBody();
  const clip = fitClip(restClip([0, 0.984, 0], [0, 0.984, 1.6]), 't', body, { travels: true });
  const v = clip.tracks.find((t) => t.name === 'Hips.position').values;
  assert.ok(Math.abs(v[2] - v[v.length - 1]) < 0.01);
});

test('fitting never changes the body it is given', () => {
  const body = makeBody();
  const before = JSON.stringify(body.toJSON().object);
  fitClip(makeClip(() => [0, 0, 0, 1]), 't', body);
  assert.equal(JSON.stringify(body.toJSON().object), before);
});
