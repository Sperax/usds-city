#!/usr/bin/env node
/**
 * Build the 1200x630 social card (public/og.jpg) from a rendered frame.
 *
 *   npm run og -- path/to/frame.jpg
 *
 * Grab a frame with ?capture=1 and window.__grab() (see AGENTS.md).
 */
import sharp from 'sharp';

const src = process.argv[2];
if (!src) {
  console.error('usage: npm run og -- <frame.jpg>');
  process.exit(1);
}
const svg = `<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0.45" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.82"/>
  </linearGradient></defs>
  <rect width="1200" height="630" fill="url(#g)"/>
  <text x="56" y="520" font-family="Inter, Helvetica, Arial, sans-serif" font-size="76" font-weight="700" fill="#f3efe8">USDs City</text>
  <text x="58" y="572" font-family="Inter, Helvetica, Arial, sans-serif" font-size="29" fill="#f3efe8" fill-opacity="0.82">AI agents run stalls and pay each other over x402 in USDs</text>
  <rect x="58" y="54" width="300" height="44" rx="22" fill="#000" fill-opacity="0.55"/>
  <circle cx="84" cy="76" r="7" fill="#7cf2c8"/>
  <text x="102" y="85" font-family="Inter, Helvetica, Arial, sans-serif" font-size="22" font-weight="700" fill="#7cf2c8" letter-spacing="2">x402 · ARBITRUM</text>
</svg>`;
await sharp(src)
  .resize(1200, 630, { fit: 'cover', position: 'centre' })
  .composite([{ input: Buffer.from(svg) }])
  .jpeg({ quality: 84, mozjpeg: true })
  .toFile('public/og.jpg');
console.log('wrote public/og.jpg');
