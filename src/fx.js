/**
 * Payment effects: a dotted arc between buyer and seller while an x402 payment
 * is settling, then a coin that flies along it when settlement lands, and a
 * floating amount above the seller.
 */
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

export class PaymentFx {
  constructor(scene) {
    this.scene = scene;
    this.live = [];
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255,255,235,1)');
    grad.addColorStop(0.35, 'rgba(150,255,210,0.95)');
    grad.addColorStop(1, 'rgba(40,200,150,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    this.glow = new THREE.CanvasTexture(c);
    this.glow.colorSpace = THREE.SRGBColorSpace;
  }

  curve(a, b) {
    const p0 = new THREE.Vector3(a.x, 1.35, a.z);
    const p2 = new THREE.Vector3(b.x, 1.35, b.z);
    const mid = p0.clone().lerp(p2, 0.5);
    mid.y += 0.9 + p0.distanceTo(p2) * 0.25;
    return new THREE.QuadraticBezierCurve3(p0, mid, p2);
  }

  /** Show a pending arc; returns a key for resolve(). */
  pending(key, a, b) {
    this.clear(key);
    const curve = this.curve(a, b);
    const geo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(40));
    const mat = new THREE.PointsMaterial({ size: 0.06, map: this.glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0x9fffd8 });
    const dots = new THREE.Points(geo, mat);
    this.scene.add(dots);
    this.live.push({ key, kind: 'pending', obj: dots, curve, t: 0 });
  }

  settle(key, a, b, label) {
    const prev = this.live.find((l) => l.key === key);
    const curve = prev?.curve || this.curve(a, b);
    this.clear(key);
    const coin = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: new THREE.Color(1.6, 2.2, 1.8) }));
    coin.scale.setScalar(0.45);
    this.scene.add(coin);
    this.live.push({ key, kind: 'coin', obj: coin, curve, t: 0, label, end: b });
  }

  fail(key) {
    this.clear(key);
  }

  clear(key) {
    for (const l of this.live.filter((x) => x.key === key)) this.dispose(l);
    this.live = this.live.filter((x) => x.key !== key);
  }

  dispose(l) {
    this.scene.remove(l.obj);
    l.obj.geometry?.dispose?.();
    l.obj.material?.dispose?.();
    if (l.tagObj) l.tagObj.parent?.remove(l.tagObj);
  }

  floatLabel(pos, text) {
    const el = document.createElement('div');
    el.className = 'float-amount';
    el.textContent = text;
    const obj = new CSS2DObject(el);
    obj.position.set(pos.x, 2.3, pos.z);
    this.scene.add(obj);
    this.live.push({ key: Symbol('float'), kind: 'float', obj, t: 0 });
  }

  update(dt) {
    const done = [];
    for (const l of this.live) {
      l.t += dt;
      if (l.kind === 'pending') {
        l.obj.material.opacity = 0.45 + Math.sin(l.t * 6) * 0.35;
        if (l.t > 120) done.push(l);
      } else if (l.kind === 'coin') {
        const u = Math.min(1, l.t / 1.1);
        const e = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
        l.obj.position.copy(l.curve.getPoint(e));
        if (u >= 1) {
          done.push(l);
          if (l.label) this.floatLabel(l.end, l.label);
        }
      } else if (l.kind === 'float') {
        l.obj.position.y += dt * 0.35;
        l.obj.element.style.opacity = String(Math.max(0, 1 - l.t / 2.6));
        if (l.t > 2.6) done.push(l);
      }
    }
    for (const l of done) this.dispose(l);
    this.live = this.live.filter((l) => !done.includes(l));
  }
}
