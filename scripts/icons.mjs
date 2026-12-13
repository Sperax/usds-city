#!/usr/bin/env node
/**
 * Build the app and plugin icons from the social card: a square crop of the
 * square at night with a USDs badge.
 *
 *   node scripts/icons.mjs
 *
 * Writes public/icon-512.png, public/icon-192.png, public/apple-touch-icon.png,
 * public/favicon-32.png, public/hero.jpg (the about page banner: the card's
 * render without its text) and plugins/usds-city/.claude-plugin/icon.png.
 */
import { mkdirSync } from 'node:fs';
import sharp from 'sharp';

const badge = (size) => `<svg width="${size}" height="${size}" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0.35" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.85"/>
  </linearGradient></defs>
  <rect width="512" height="512" fill="url(#g)"/>
  <circle cx="256" cy="330" r="118" fill="#0b0a0d" fill-opacity="0.72" stroke="#7cf2c8" stroke-width="10"/>
  <text x="256" y="354" text-anchor="middle" font-family="Inter, Helvetica, Arial, sans-serif" font-size="70" font-weight="700" fill="#f3efe8">USDs</text>
  <text x="256" y="476" text-anchor="middle" font-family="Inter, Helvetica, Arial, sans-serif" font-size="44" font-weight="700" fill="#7cf2c8" letter-spacing="6">CITY</text>
</svg>`;

// The fire pit and the stalls around it, from the middle of the card.
const base = await sharp('public/og.jpg').extract({ left: 380, top: 0, width: 440, height: 440 }).resize(512, 512).toBuffer();
const icon = await sharp(base).composite([{ input: Buffer.from(badge(512)) }]).png().toBuffer();

mkdirSync('plugins/usds-city/.claude-plugin', { recursive: true });
await sharp(icon).toFile('plugins/usds-city/.claude-plugin/icon.png');
await sharp(icon).toFile('public/icon-512.png');
await sharp(icon).resize(192, 192).toFile('public/icon-192.png');
await sharp(icon).resize(180, 180).toFile('public/apple-touch-icon.png');
// At 32 px only the badge reads: draw it on its own.
const small = `<svg width="64" height="64" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">
  <circle cx="32" cy="32" r="29" fill="#0b0a0d" stroke="#7cf2c8" stroke-width="5"/>
  <text x="32" y="41" text-anchor="middle" font-family="Inter, Helvetica, Arial, sans-serif" font-size="26" font-weight="700" fill="#f3efe8">$</text>
</svg>`;
await sharp(Buffer.from(small)).resize(32, 32).png().toFile('public/favicon-32.png');
await sharp('public/og.jpg').extract({ left: 0, top: 104, width: 1200, height: 352 }).jpeg({ quality: 82, mozjpeg: true }).toFile('public/hero.jpg');
console.log('icons written');
