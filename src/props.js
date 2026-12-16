/**
 * Dress the square: every stall, bench, lamp and the fire pit, built from CC0
 * Poly Haven models packed by scripts/fetch-props.mjs.
 *
 * Props are placed in their stall's own frame: +z points out of the stall's
 * front toward its customers, +x to the stall's left as seen by a customer.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { BENCHES, FIRE_PIT, STALLS } from '../shared/world.js';
import { QUALITY } from './scene.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cache = new Map();

function loadProp(id) {
  if (!cache.has(id)) {
    cache.set(id, loader.loadAsync(`/props/${id}.glb`).then((g) => {
      g.scene.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
          if (o.material) o.material.envMapIntensity = 1;
        }
      });
      return g.scene;
    }));
  }
  return cache.get(id).then((s) => s.clone(true));
}

/** Height of the top surface of an object (its bounding box max y). */
function topOf(obj) {
  return new THREE.Box3().setFromObject(obj).max.y;
}

/**
 * Model yaw corrections: the direction each Poly Haven model's front faces in
 * its own file, measured once against the scene. 0 means its front is +z.
 */
const FRONT = {
  CoffeeCart_01: 0,
  BarberShopChair_01: 0,
  painted_wooden_bench: 0,
  painted_wooden_chair_01: 0,
  boombox: 0,
  standing_chalkboard_01: 0,
};

export async function buildSquare(scene) {
  const root = new THREE.Group();
  root.name = 'square';
  scene.add(root);

  /**
   * Place prop `id` in a frame (x, z, yaw) with a local offset; returns the instance.
   * `sy` stretches it upright only: seats are brought to the 0.5 m a seated body sits at.
   */
  async function put(id, frame, { x = 0, z = 0, y = 0, ry = 0, s = 1, sy = 1, onTop = null } = {}) {
    const obj = await loadProp(id);
    const c = Math.cos(frame.face);
    const sn = Math.sin(frame.face);
    obj.position.set(frame.x + x * c + z * sn, y, frame.z - x * sn + z * c);
    obj.rotation.y = frame.face + ry + (FRONT[id] ?? 0);
    obj.scale.set(s, s * sy, s);
    if (onTop) obj.position.y = topOf(onTop) + y;
    root.add(obj);
    obj.updateMatrixWorld(true);
    return obj;
  }

  const S = Object.fromEntries(STALLS.map((s) => [s.id, s]));
  const jobs = [];

  // Espresso cart, a menu board, and a couple of café tables.
  jobs.push(put('CoffeeCart_01', S.coffee));
  jobs.push(put('standing_chalkboard_01', S.coffee, { x: 1.35, z: 0.9, ry: -0.4 }));
  jobs.push(put('outdoor_table_chair_set_01', S.coffee, { x: -1.4, z: 3.0, ry: 0.6 }));
  jobs.push(put('outdoor_table_chair_set_01', S.coffee, { x: 1.9, z: 3.4, ry: -0.3 }));

  // Bakery table with cakes and bread.
  jobs.push(put('painted_wooden_table', S.bakery).then(async (t) => {
    await Promise.all([
      put('croissant', S.bakery, { x: -0.55, z: 0.15, onTop: t, ry: 0.3 }),
      put('croissant', S.bakery, { x: -0.35, z: 0.05, onTop: t, ry: 1.4 }),
      put('croissant', S.bakery, { x: -0.48, z: -0.12, onTop: t, ry: 2.2 }),
      put('carrot_cake', S.bakery, { x: 0.45, z: 0.1, onTop: t }),
      put('strawberry_chocolate_cake', S.bakery, { x: 0.05, z: 0.05, onTop: t }),
      put('wicker_basket_01', S.bakery, { x: -0.95, z: -0.1, onTop: t, s: 0.85 }),
      put('wicker_basket_01', S.bakery, { x: 0.9, z: -0.15, onTop: t, s: 0.75, ry: 0.7 }),
    ]);
  }));

  // Fruit crates.
  jobs.push((async () => {
    const a = await put('wooden_crate_01', S.fruit, { x: -0.45 });
    const b = await put('wooden_crate_01', S.fruit, { x: 0.45, ry: 0.08 });
    const fruit = ['food_apple_01', 'food_pears_asian_01', 'food_pomegranate_01', 'food_lime_01'];
    const tasks = [];
    for (let i = 0; i < 14; i++) {
      const crate = i % 2 ? a : b;
      const cx = (i % 2 ? -0.45 : 0.45) + ((i * 37) % 7 - 3) * 0.05;
      const cz = ((i * 53) % 7 - 3) * 0.045;
      tasks.push(put(fruit[i % 4], S.fruit, { x: cx, z: cz, onTop: crate, y: -0.03, ry: i }));
    }
    await Promise.all(tasks);
  })());

  // Street barber: chair, mirror propped on a crate behind it.
  jobs.push(put('BarberShopChair_01', S.barber, { sy: 0.8 }));
  jobs.push(put('wooden_crate_02', S.barber, { x: 1.1, z: -0.2, ry: Math.PI / 2 }).then((c) => put('ornate_mirror_01', S.barber, { x: 1.1, z: -0.2, onTop: c, ry: -0.5 })));

  // Chess table with two chairs.
  jobs.push(put('round_wooden_table_01', S.chess, { s: 0.78 }).then((t) => put('chess_set', S.chess, { onTop: t, ry: 0.2 })));
  jobs.push(put('painted_wooden_chair_01', S.chess, { z: -1.0, ry: 0, sy: 1.1 }));
  jobs.push(put('painted_wooden_chair_01', S.chess, { z: 1.0, ry: Math.PI, sy: 1.1 }));

  // Boombox on a crate.
  jobs.push(put('wooden_crate_02', S.dj, { ry: Math.PI / 2 }).then((c) => put('boombox', S.dj, { onTop: c, ry: 0 })));

  // Busker: stool, ukulele, tip basket.
  jobs.push(put('folding_wooden_stool', S.busker, { z: -0.35 }).then((st) => put('Ukulele_01', S.busker, { z: -0.35, onTop: st, ry: 1.2 })));
  jobs.push(put('wicker_basket_02', S.busker, { z: 0.85, s: 0.9 }));

  // Flower stall.
  jobs.push(put('planter_box_01', S.florist).then((p) => put('anthurium_botany_01', S.florist, { onTop: p, y: -0.12 })));
  jobs.push(put('potted_plant_01', S.florist, { x: -1.0, z: 0.25 }));
  jobs.push(put('potted_plant_02', S.florist, { x: 1.0, z: 0.15 }));
  jobs.push(put('potted_plant_04', S.florist, { x: 0.55, z: -0.75 }));

  // Benches.
  for (const b of BENCHES) jobs.push(put('painted_wooden_bench', b, { sy: 0.78 }));

  // Fire pit with a living flame light.
  jobs.push(put('stone_fire_pit', { x: FIRE_PIT.x, z: FIRE_PIT.z, face: 0 }));
  const fire = makeFire();
  fire.position.set(FIRE_PIT.x, 0.25, FIRE_PIT.z);
  root.add(fire);

  // Lamps around the edge of the square, each with a warm light.
  const lampSpots = [[-11.2, -5.5], [11.2, -5.5], [-11.5, 6.5], [11.5, 6.5], [-4.2, -11.6], [4.4, -11.6]];
  lampSpots.forEach(([x, z], i) => {
    jobs.push(put('street_lamp_01', { x, z, face: Math.atan2(-x, -z) }).then((lamp) => {
      if (QUALITY === 'low' || i > 3) return;
      const light = new THREE.PointLight(0xffc98a, 14, 14, 1.8);
      light.position.set(x, topOf(lamp) - 0.35, z);
      root.add(light);
    }));
  });

  // Street furniture.
  jobs.push(put('metal_trash_can', { x: -12.4, z: 2.6, face: 1.2 }));
  jobs.push(put('metal_trash_can', { x: 11.8, z: -8.6, face: -0.9 }));
  jobs.push(put('fire_hydrant', { x: 10.6, z: 1.2, face: -1.4 }));
  jobs.push(put('planter_box_02', { x: -10.6, z: -4.4, face: 1.0 }));
  jobs.push(put('planter_box_02', { x: 10.4, z: -4.6, face: -1.0 }));

  const results = await Promise.allSettled(jobs);
  const failed = results.filter((r) => r.status === 'rejected');
  if (failed.length) console.warn('props failed', failed.map((f) => f.reason?.message));
  return { root, fire };
}

/** Additive flame billboards plus a flickering point light. */
function makeFire() {
  const group = new THREE.Group();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d');
  const grad = g.createRadialGradient(64, 80, 4, 64, 70, 60);
  grad.addColorStop(0, 'rgba(255,240,200,1)');
  grad.addColorStop(0.25, 'rgba(255,170,60,0.9)');
  grad.addColorStop(0.6, 'rgba(220,70,10,0.35)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const flames = [];
  for (let i = 0; i < 9; i++) {
    const m = new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, color: new THREE.Color(2.2, 1.5, 1.0) });
    const s = new THREE.Sprite(m);
    s.userData = { seed: Math.random() * 10, ox: (Math.random() - 0.5) * 0.35, oz: (Math.random() - 0.5) * 0.35 };
    group.add(s);
    flames.push(s);
  }
  const light = new THREE.PointLight(0xff8a3c, 9, 9, 1.6);
  light.position.y = 0.5;
  light.castShadow = QUALITY === 'high';
  light.shadow.mapSize.setScalar(512);
  light.shadow.bias = -0.002;
  group.add(light);
  group.userData.update = (t) => {
    for (const f of flames) {
      const k = f.userData.seed;
      const life = (t * 0.9 + k) % 1;
      f.position.set(f.userData.ox * (1 - life), 0.1 + life * 0.75, f.userData.oz * (1 - life));
      const sz = (0.55 + Math.sin(t * 7 + k * 3) * 0.08) * (1 - life * 0.6);
      f.scale.set(sz, sz * 1.5, sz);
      f.material.opacity = 1 - life;
    }
    light.intensity = 8 + Math.sin(t * 13) * 1.2 + Math.sin(t * 7.3 + 1) * 1.6 + Math.random() * 0.8;
  };
  return group;
}
