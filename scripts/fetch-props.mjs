#!/usr/bin/env node
/**
 * Download the CC0 Poly Haven assets the square uses and pack each model into
 * one GLB under public/props (geometry meshopt-compressed, 1k JPG textures).
 * Also fetches the Hansaplatz HDRI (lighting) and its tonemapped backplate.
 *
 *   npm run props
 *
 * Everything here is CC0 (https://polyhaven.com/license); credits are still
 * listed in public/LICENSES.md.
 */
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { mkdtemp, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, meshopt, textureCompress } from '@gltf-transform/functions';
import sharp from 'sharp';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';

export const PROPS = [
  'CoffeeCart_01', 'outdoor_table_chair_set_01', 'standing_chalkboard_01',
  'croissant', 'carrot_cake', 'strawberry_chocolate_cake', 'wicker_basket_01',
  'wooden_crate_01', 'food_apple_01', 'food_pears_asian_01', 'food_pomegranate_01', 'food_lime_01',
  'BarberShopChair_01', 'ornate_mirror_01',
  'round_wooden_table_01', 'chess_set', 'painted_wooden_chair_01',
  'boombox', 'wooden_crate_02',
  'Ukulele_01', 'folding_wooden_stool', 'wicker_basket_02',
  'planter_box_01', 'potted_plant_01', 'potted_plant_02', 'potted_plant_04', 'anthurium_botany_01',
  'painted_wooden_bench', 'painted_wooden_table', 'street_lamp_01', 'stone_fire_pit', 'metal_trash_can', 'fire_hydrant', 'planter_box_02',
];

/** Props seen up close get 1024 px textures; the rest get 512 px. */
const BIG = new Set(['CoffeeCart_01', 'BarberShopChair_01', 'painted_wooden_bench', 'stone_fire_pit', 'WoodenTable_02', 'round_wooden_table_01', 'outdoor_table_chair_set_01', 'street_lamp_01']);

const HDRI = 'hansaplatz';
const PAVING = 'square_cobblestone';
const OUT = join(process.cwd(), 'public');
const RES = process.env.PROP_RES || '1k';

async function get(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

async function packModel(id, io) {
  const out = join(OUT, 'props', `${id}.glb`);
  if (existsSync(out) && !process.env.FORCE) return 'cached';
  const files = await (await fetch(`https://api.polyhaven.com/files/${id}`)).json();
  const entry = files.gltf?.[RES]?.gltf;
  if (!entry) throw new Error(`no ${RES} glTF for ${id}`);
  const dir = await mkdtemp(join(tmpdir(), `ph-${id}-`));
  const gltfPath = join(dir, `${id}.gltf`);
  await writeFile(gltfPath, await get(entry.url));
  await Promise.all(
    Object.entries(entry.include).map(async ([rel, f]) => {
      const p = join(dir, rel);
      await mkdir(dirname(p), { recursive: true });
      await writeFile(p, await get(f.url));
    }),
  );
  const doc = await io.read(gltfPath);
  const size = BIG.has(id) ? 1024 : 512;
  await doc.transform(
    dedup(), prune(), weld(),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [size, size], quality: 82 }),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  );
  writeFileSync(out, await io.writeBinary(doc));
  return 'packed';
}

async function main() {
  mkdirSync(join(OUT, 'props'), { recursive: true });
  mkdirSync(join(OUT, 'env'), { recursive: true });
  await MeshoptEncoder.ready;
  await MeshoptDecoder.ready;
  const io = new NodeIO(fetch).registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.encoder': MeshoptEncoder,
    'meshopt.decoder': MeshoptDecoder,
  });

  const hdr = join(OUT, 'env', `${HDRI}_1k.hdr`);
  if (!existsSync(hdr)) writeFileSync(hdr, await get(`https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/${HDRI}_1k.hdr`));
  // Tonemapped 8k backplate, re-encoded at 8k / 4k / 2k for the quality levels.
  if (!existsSync(join(OUT, 'env', `${HDRI}_8k.jpg`))) {
    const src = await get(`https://dl.polyhaven.org/file/ph-assets/HDRIs/extra/Tonemapped%20JPG/${HDRI}.jpg`);
    await sharp(src).jpeg({ quality: 84, mozjpeg: true }).toFile(join(OUT, 'env', `${HDRI}_8k.jpg`));
    for (const w of [4096, 2048]) {
      await sharp(src).resize(w, w / 2).jpeg({ quality: 86, mozjpeg: true }).toFile(join(OUT, 'env', `${HDRI}_${w / 1024}k.jpg`));
    }
  }
  // Paving for the walkable middle of the square (2 m x 2 m tile), blended into the photo.
  for (const map of ['diff', 'nor_gl', 'arm']) {
    const out = join(OUT, 'env', `paving_${map}.jpg`);
    if (existsSync(out)) continue;
    const src = await get(`https://dl.polyhaven.org/file/ph-assets/Textures/jpg/2k/${PAVING}/${PAVING}_${map}_2k.jpg`);
    await sharp(src).jpeg({ quality: map === 'diff' ? 84 : 88, mozjpeg: true }).toFile(out);
  }
  console.log('env ok');

  for (const id of PROPS) {
    try {
      console.log(id, await packModel(id, io));
    } catch (e) {
      console.error(id, 'FAILED', e.message);
      process.exitCode = 1;
    }
  }
}

main();
