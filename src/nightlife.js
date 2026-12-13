/**
 * Night on the square: festoon string lights strung between the street lamps
 * and across the middle, neon signs on posts at the edge, and party lights at
 * the DJ's corner that pulse with a 124 BPM beat.
 *
 * Bulbs and neon are unlit emissive meshes that the scene's bloom pass turns
 * into glow, so they cost almost nothing; only the DJ corner adds real lights
 * (and not on ?quality=low).
 */
import * as THREE from 'three';
import { QUALITY } from './scene.js';
import { STALLS } from '../shared/world.js';

const BPM = 124;
const LAMPS = [[-11.2, -5.5], [11.2, -5.5], [-11.5, 6.5], [11.5, 6.5], [-4.2, -11.6], [4.4, -11.6]];
const WARM = [0xffd9a0, 0xffe7c2, 0xffc77a];
const PARTY = [0xff6fb5, 0x7cf2c8, 0xffd36b, 0x8ab4ff, 0xc792ff];

/** Points along a sagging wire between a and b (each [x, y, z]). */
function catenary(a, b, sag, n) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push(new THREE.Vector3(
      THREE.MathUtils.lerp(a[0], b[0], t),
      THREE.MathUtils.lerp(a[1], b[1], t) - sag * 4 * t * (1 - t),
      THREE.MathUtils.lerp(a[2], b[2], t),
    ));
  }
  return pts;
}

function neonTexture(text, color, sub = '') {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 192;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(8,6,12,0.92)';
  g.beginPath();
  g.roundRect(6, 6, 500, 180, 26);
  g.fill();
  g.lineWidth = 5;
  g.strokeStyle = color;
  g.shadowColor = color;
  g.shadowBlur = 18;
  g.stroke();
  g.font = `700 ${sub ? 78 : 92}px "Inter", "Helvetica Neue", Arial, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  for (const blur of [34, 18, 6]) {
    g.shadowBlur = blur;
    g.fillText(text, 256, sub ? 82 : 98);
  }
  if (sub) {
    g.font = '600 30px "Inter", "Helvetica Neue", Arial, sans-serif';
    g.shadowBlur = 10;
    g.fillStyle = color;
    g.fillText(sub, 256, 148);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function addNightlife(scene) {
  // Visitors who ask the OS for less motion get steady lights: no beat pulse, flicker or twinkle.
  const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const group = new THREE.Group();
  group.name = 'nightlife';
  scene.add(group);
  const updates = [];

  // ── Festoon lights ───────────────────────────────────────────
  const H = 4.1; // lamp-arm height
  const strands = [];
  // Around the edge, lamp to lamp.
  const ring = [[-11.5, 6.5], [-11.2, -5.5], [-4.2, -11.6], [4.4, -11.6], [11.2, -5.5], [11.5, 6.5]];
  for (let i = 0; i < ring.length - 1; i++) strands.push({ a: [ring[i][0], H, ring[i][1]], b: [ring[i + 1][0], H, ring[i + 1][1]], sag: 0.9, party: false });
  // Across the middle, high enough to walk under, in party colours.
  strands.push({ a: [-11.2, H + 0.3, -5.5], b: [11.5, H + 0.3, 6.5], sag: 1.1, party: true });
  strands.push({ a: [11.2, H + 0.3, -5.5], b: [-11.5, H + 0.3, 6.5], sag: 1.1, party: true });
  strands.push({ a: [-4.2, H + 0.2, -11.6], b: [-11.5, H + 0.2, 6.5], sag: 1.0, party: false });
  strands.push({ a: [4.4, H + 0.2, -11.6], b: [11.5, H + 0.2, 6.5], sag: 1.0, party: false });

  const wireMat = new THREE.LineBasicMaterial({ color: 0x15120f });
  const bulbs = [];
  for (const s of strands) {
    const len = Math.hypot(s.b[0] - s.a[0], s.b[2] - s.a[2]);
    const n = Math.max(8, Math.round(len / 0.75));
    const pts = catenary(s.a, s.b, s.sag, n * 3);
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wireMat));
    for (let i = 1; i < n; i++) {
      const p = pts[i * 3];
      bulbs.push({ p: new THREE.Vector3(p.x, p.y - 0.09, p.z), color: s.party ? PARTY[i % PARTY.length] : WARM[i % WARM.length], phase: Math.random() * Math.PI * 2 });
    }
  }
  const bulbMat = new THREE.MeshBasicMaterial({ toneMapped: false });
  const bulbMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.055, 10, 8), bulbMat, bulbs.length);
  const m = new THREE.Matrix4();
  const col = new THREE.Color();
  bulbs.forEach((b, i) => {
    m.makeTranslation(b.p.x, b.p.y, b.p.z);
    bulbMesh.setMatrixAt(i, m);
    bulbMesh.setColorAt(i, col.set(b.color).multiplyScalar(2.6));
  });
  bulbMesh.frustumCulled = false;
  group.add(bulbMesh);
  let twinkleAt = 0;
  updates.push((t) => {
    if (t - twinkleAt < 0.12) return;
    twinkleAt = t;
    bulbs.forEach((b, i) => {
      const k = calm ? 2.2 : 2.2 + Math.sin(t * 1.7 + b.phase) * 0.45 + (Math.random() < 0.004 ? -1.6 : 0);
      bulbMesh.setColorAt(i, col.set(b.color).multiplyScalar(k));
    });
    bulbMesh.instanceColor.needsUpdate = true;
  });

  // ── Neon signs on posts at the edge ───────────────────────────
  const signs = [
    { text: 'SPÄTI', sub: 'open all night', color: '#ff5fa8', x: -13.2, z: 1.2 },
    { text: 'x402', sub: 'paid in USDs', color: '#7cf2c8', x: 0.4, z: -13.4 },
    { text: 'BAR', sub: 'Hansaplatz', color: '#ffb54a', x: 13.2, z: 1.6 },
  ];
  const postMat = new THREE.MeshStandardMaterial({ color: 0x1b1a1d, metalness: 0.6, roughness: 0.5 });
  for (const s of signs) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 2.6, 12), postMat);
    post.position.set(s.x, 1.3, s.z);
    post.castShadow = true;
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.71), new THREE.MeshBasicMaterial({ map: neonTexture(s.text, s.color, s.sub), toneMapped: false, transparent: true, side: THREE.DoubleSide }));
    panel.position.set(s.x, 2.95, s.z);
    panel.lookAt(0, 2.95, 0);
    panel.material.color.setScalar(1.6);
    group.add(post, panel);
    const base = 1.6;
    const phase = Math.random() * 10;
    updates.push((t) => {
      // Neon hum: a steady glow with the odd flicker.
      const flick = !calm && Math.sin(t * 31 + phase) > 0.985 ? 0.55 : 1;
      panel.material.color.setScalar(base * flick);
    });
  }

  // ── DJ corner: party lights on the beat ───────────────────────
  const dj = STALLS.find((s) => s.id === 'dj');
  if (dj && QUALITY !== 'low') {
    const beat = 60 / BPM;
    const target = new THREE.Object3D();
    target.position.set(dj.x + Math.sin(dj.face) * 2.6, 0, dj.z + Math.cos(dj.face) * 2.6);
    group.add(target);
    const spots = [0xff3fa4, 0x3fd8ff].map((c, i) => {
      const s = new THREE.SpotLight(c, 40, 14, 0.42, 0.6, 1.4);
      s.position.set(dj.x + (i ? 1.2 : -1.2), 3.6, dj.z - 0.4);
      s.target = target;
      s.castShadow = false;
      group.add(s);
      return s;
    });
    // A little LED bar on the booth.
    const leds = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.05, 0.05), new THREE.MeshBasicMaterial({ color: 0xff3fa4, toneMapped: false }));
    leds.position.set(dj.x, 1.02, dj.z);
    leds.rotation.y = dj.face;
    group.add(leds);
    const hue = new THREE.Color();
    updates.push((t) => {
      // Calm: a steady glow, with the swing and colours held where they start.
      const now = calm ? 0 : t;
      const kick = calm ? 0.3 : Math.exp(-((t % beat) / beat) * 6);
      spots.forEach((s, i) => {
        s.intensity = 18 + 46 * kick;
        const swing = Math.sin(now * 0.9 + i * Math.PI) * 1.8;
        s.position.x = dj.x + (i ? 1.2 : -1.2) + swing * 0.3;
        hue.setHSL(((now * 0.05 + i * 0.5) % 1), 0.85, 0.55);
        s.color.copy(hue);
      });
      target.position.x = dj.x + Math.sin(dj.face) * 2.6 + Math.sin(now * 0.7) * 1.2;
      leds.material.color.setHSL((now * 0.2) % 1, 0.9, 0.5).multiplyScalar(1.5 + kick * 2);
    });
  }

  return {
    group,
    update(t) {
      for (const u of updates) u(t);
    },
  };
}
