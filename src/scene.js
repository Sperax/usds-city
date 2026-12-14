/**
 * Renderer, lighting and the photographic backdrop.
 *
 * The square is a real place: Hansaplatz in Hamburg, photographed at night as
 * an HDRI by Greg Zaal (Poly Haven, CC0). The tonemapped 8k photo is projected
 * onto a ground-and-dome mesh (three's GroundedSkybox) so residents walk on
 * the real cobblestones, while the HDR version lights every material. Neutral
 * tone mapping is close to identity below the highlights, so the already
 * tonemapped photo passes through it almost unchanged and stays photographic.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { GroundedSkybox } from 'three/addons/objects/GroundedSkybox.js';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import {
  BloomEffect, EffectComposer, EffectPass, RenderPass, SMAAEffect, ToneMappingEffect, ToneMappingMode, VignetteEffect,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';

const params = new URLSearchParams(location.search);
export const QUALITY = params.get('quality') || (matchMedia('(pointer: coarse)').matches ? 'medium' : 'high');

/** Where the photo was taken from, in scene units (metres), and how far the ground reaches. */
const SKY_HEIGHT = Number(params.get('skyh') || 2.1);
const SKY_RADIUS = Number(params.get('skyr') || 70);
/** Turns the photo so the nicest facades sit behind the stalls. */
const SKY_YAW = Number(params.get('skyyaw') || 0.0);

export function createScene(container) {
  const renderer = new THREE.WebGLRenderer({
    antialias: false,
    stencil: false,
    depth: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: params.has('capture'),
  });
  renderer.setPixelRatio(Math.min(devicePixelRatio, QUALITY === 'high' ? 2 : 1.25));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping; // done in post
  renderer.shadowMap.enabled = QUALITY !== 'low';
  renderer.shadowMap.type = THREE.PCFShadowMap;
  container.appendChild(renderer.domElement);

  const labels = new CSS2DRenderer();
  labels.setSize(container.clientWidth, container.clientHeight);
  labels.domElement.className = 'labels';
  container.appendChild(labels.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, container.clientWidth / container.clientHeight, 0.1, 400);
  camera.position.set(1.2, 2.7, 10.5);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1.0, -2.8);
  // ?cam=x,y,z&look=x,y,z frames a shot (used for screenshots and sharing a view).
  if (params.get('cam')) camera.position.fromArray(params.get('cam').split(',').map(Number));
  if (params.get('look')) controls.target.fromArray(params.get('look').split(',').map(Number));
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.minDistance = 3;
  controls.maxDistance = 26;
  controls.minPolarAngle = 0.35;
  controls.maxPolarAngle = 1.5;
  controls.enablePan = true;
  controls.screenSpacePanning = false;
  controls.update();

  // Keep the camera inside the part of the square the photo holds up in.
  controls.addEventListener('change', () => {
    const t = controls.target;
    const r = Math.hypot(t.x, t.z);
    if (r > 10) {
      t.x *= 10 / r;
      t.z *= 10 / r;
    }
    t.y = THREE.MathUtils.clamp(t.y, 0.6, 2.5);
    const c = camera.position;
    const cr = Math.hypot(c.x, c.z);
    if (cr > 30) {
      c.x *= 30 / cr;
      c.z *= 30 / cr;
    }
    // Low and near the photo's capture height, the projection holds; high up it smears.
    c.y = THREE.MathUtils.clamp(c.y, 0.6, 7);
  });

  // Soft key light standing in for the street lamps above the square.
  const key = new THREE.DirectionalLight(0xffd7a8, 1.1);
  key.position.set(-2.5, 18, 3);
  key.castShadow = QUALITY !== 'low';
  key.shadow.mapSize.setScalar(QUALITY === 'high' ? 2048 : 1024);
  key.shadow.camera.left = -16;
  key.shadow.camera.right = 16;
  key.shadow.camera.top = 16;
  key.shadow.camera.bottom = -16;
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 40;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = 5;
  key.shadow.blurSamples = 16;
  scene.add(key);

  // Invisible ground that only shows the shadows falling on the photographed cobbles.
  const shadowCatcher = new THREE.Mesh(
    new THREE.CircleGeometry(30, 64).rotateX(-Math.PI / 2),
    new THREE.ShadowMaterial({ opacity: 0.42, color: 0x0b0806 }),
  );
  shadowCatcher.position.y = 0.002;
  shadowCatcher.receiveShadow = true;
  shadowCatcher.renderOrder = 1;
  scene.add(shadowCatcher);

  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
  composer.addPass(new RenderPass(scene, camera));
  let ao = null;
  // Full-resolution AO on high only. N8AO's halfRes mode breaks three r187's
  // render-target state, and the next PMREM bake (the HDRI) then throws, so
  // medium (the default on phones and tablets) leaves AO off. ?ao=1 forces it on.
  if ((QUALITY === 'high' || params.get('ao') === '1') && params.get('ao') !== '0') {
    ao = new N8AOPostPass(scene, camera, container.clientWidth, container.clientHeight);
    ao.configuration.aoRadius = 1.2;
    ao.configuration.distanceFalloff = 0.6;
    ao.configuration.intensity = 2.4;
    ao.configuration.halfRes = false;
    ao.configuration.gammaCorrection = false;
    composer.addPass(ao);
  }
  const effects = [
    new BloomEffect({ intensity: QUALITY === 'low' ? 0 : 0.9, luminanceThreshold: 0.72, luminanceSmoothing: 0.25, mipmapBlur: true }),
    new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL }),
    new VignetteEffect({ offset: 0.32, darkness: 0.55 }),
  ];
  if (QUALITY !== 'low') effects.push(new SMAAEffect());
  composer.addPass(new EffectPass(camera, ...effects));

  function resize() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    composer.setSize(w, h);
    labels.setSize(w, h);
  }
  addEventListener('resize', resize);

  async function loadEnvironment(base = '') {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const [hdr, photo] = await Promise.all([
      new HDRLoader().loadAsync(`${base}/env/hansaplatz_1k.hdr`),
      new THREE.TextureLoader().loadAsync(`${base}/env/hansaplatz_${QUALITY === 'high' ? 8 : QUALITY === 'medium' ? 4 : 2}k.jpg`),
    ]);
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    const envMap = pmrem.fromEquirectangular(hdr).texture;
    scene.environment = envMap;
    scene.environmentIntensity = 0.9;
    scene.environmentRotation.y = SKY_YAW;
    hdr.dispose();
    pmrem.dispose();

    photo.mapping = THREE.EquirectangularReflectionMapping;
    photo.colorSpace = THREE.SRGBColorSpace;
    photo.anisotropy = renderer.capabilities.getMaxAnisotropy();
    photo.generateMipmaps = true;
    photo.minFilter = THREE.LinearMipmapLinearFilter;
    const sky = new GroundedSkybox(photo, SKY_HEIGHT, SKY_RADIUS, 128);
    sky.position.y = SKY_HEIGHT - 0.01;
    sky.rotation.y = SKY_YAW;
    sky.material.depthWrite = false;
    sky.renderOrder = -1;
    scene.add(sky);

    scene.add(await makePaving(base, renderer));
    return { envMap, sky };
  }

  return { renderer, scene, camera, controls, composer, labels, key, ao, resize, loadEnvironment };
}

/**
 * Real paving under the walkable middle of the square. Up close a projected
 * photo smears, so a PBR concrete-block material (Poly Haven "square
 * cobblestone", CC0, 2 m tile) takes over near the residents and fades into the
 * photographed ground between PAVE_INNER and PAVE_OUTER metres, with a little
 * noise in the edge so no ring shows.
 */
const PAVE_INNER = Number(params.get('pavein') || 8);
const PAVE_OUTER = Number(params.get('paveout') || 14);
const PAVE_TINT = (params.get('pavetint') || '0.50,0.45,0.38').split(',').map(Number);

async function makePaving(base, renderer) {
  const tl = new THREE.TextureLoader();
  const [diff, nor, arm] = await Promise.all(['diff', 'nor_gl', 'arm'].map((m) => tl.loadAsync(`${base}/env/paving_${m}.jpg`)));
  const size = PAVE_OUTER * 2 + 2;
  for (const t of [diff, nor, arm]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.setScalar(size / 2);
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  }
  diff.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({
    map: diff,
    normalMap: nor,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: arm,
    aoMap: arm,
    aoMapIntensity: 1,
    metalness: 0,
    roughness: 1,
    color: new THREE.Color(...PAVE_TINT),
    transparent: true,
    depthWrite: true,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uInner = { value: PAVE_INNER };
    shader.uniforms.uOuter = { value: PAVE_OUTER };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPaveXZ;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvPaveXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vPaveXZ;
uniform float uInner;
uniform float uOuter;
float paveHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float paveNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(paveHash(i), paveHash(i + vec2(1, 0)), u.x), mix(paveHash(i + vec2(0, 1)), paveHash(i + vec2(1, 1)), u.x), u.y);
}`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
float r = length(vPaveXZ) + (paveNoise(vPaveXZ * 0.35) - 0.5) * 3.0;
gl_FragColor.a *= 1.0 - smoothstep(uInner, uOuter, r);`);
  };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), mat);
  mesh.position.y = 0.001;
  mesh.renderOrder = 0;
  mesh.name = 'paving';
  return mesh;
}
