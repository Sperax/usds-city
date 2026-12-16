// The crawlable pages and agent files must list the same prices and routes as the world.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AGENTS, stallById } from '../shared/world.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('about page, llms.txt and README list every resident, price and route', () => {
  const about = read('about/index.html');
  const llms = read('llms.txt');
  const readme = read('README.md');
  for (const a of AGENTS) {
    const svc = stallById[a.stall].service;
    const route = `/x402/${a.id}/${svc.id}`;
    const price = Number(svc.price).toFixed(2);
    assert.ok(about.includes(`<td class="num">${price} USDs</td><td><code>${route}</code>`), `about: ${route} at ${price}`);
    assert.ok(llms.includes(`${svc.label}, ${price}, \`${route}\``), `llms.txt: ${route}`);
    assert.ok(readme.includes(`| ${price} | \`${route}\` |`), `README: ${route}`);
  }
});

test('structured data parses', () => {
  for (const page of ['index.html', 'about/index.html']) {
    const blocks = [...read(page).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    assert.ok(blocks.length > 0, page);
    for (const [, json] of blocks) JSON.parse(json);
  }
});

test('JSON manifests parse and versions agree', () => {
  const v = JSON.parse(read('mcp/package.json')).version;
  for (const f of ['server.json', 'gemini-extension.json', 'plugins/usds-city/plugin.json', 'plugins/usds-city/.claude-plugin/plugin.json', 'plugins/usds-city/.cursor-plugin/plugin.json']) {
    assert.equal(JSON.parse(read(f)).version, v, `${f} version`);
  }
  const server = JSON.parse(read('server.json'));
  assert.equal(server.packages[0].version, v);
  assert.ok(server.description.length <= 100, 'MCP Registry description is at most 100 characters');
  for (const f of ['.claude-plugin/marketplace.json', '.cursor-plugin/marketplace.json', '.agents/plugins/marketplace.json', 'plugins/usds-city/mcp.json', '.mcp.json', '.vscode/mcp.json', 'public/site.webmanifest', 'public/.well-known/api-catalog', 'public/.well-known/mcp/server-card.json']) JSON.parse(read(f));
});

test('each page has exactly one h1, a title and a description', () => {
  for (const page of ['index.html', 'about/index.html', 'public/404.html']) {
    const html = read(page);
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, `${page}: one h1`);
    assert.match(html, /<title>[^<]{10,}<\/title>/, `${page}: title`);
    if (page !== 'public/404.html') assert.match(html, /<meta name="description" content="[^"]{50,}"/, `${page}: description`);
  }
});

test('the 404 page is not indexed and leads back to the square', () => {
  // Without a 404.html, Cloudflare Pages answers every unknown path with the
  // home page and a 200, which search engines index as duplicate pages.
  const html = read('public/404.html');
  assert.match(html, /<meta name="robots" content="noindex"/);
  assert.match(html, /href="\/"/);
});

test('README badges only claim what exists', () => {
  // Regression: an "MCP Registry" badge was shown before the server was listed there.
  const readme = read('README.md');
  assert.doesNotMatch(readme, /badge\/MCP%20Registry/);
});

test('the hidden attribute beats any display a class sets', () => {
  // Regression: `.stats .wide { display: flex }` kept the "Facilitator gas" row
  // visible in offline and sim mode although the HUD set it hidden.
  assert.match(read('src/style.css'), /\[hidden\]\s*\{\s*display:\s*none\s*!important;?\s*\}/);
});

test('each README links the other languages and keeps the honest status', () => {
  const pages = {
    'README.md': [/no real money moves there/, /has not yet settled a real payment/],
    'README.zh-CN.md': [/不会动用任何真实资金/, /至今尚未结算过任何一笔真实付款/],
    'README.es.md': [/no mueve dinero real/, /todavía no ha liquidado ningún pago real/],
  };
  for (const [page, status] of Object.entries(pages)) {
    const text = read(page);
    const switcher = text.split('\n')[2];
    for (const other of Object.keys(pages)) assert.equal(switcher.includes(`](${other})`), other !== page, `${page} links ${other}`);
    for (const re of status) assert.match(text, re, page);
    // The commands must match the English README, whatever the language.
    for (const cmd of ['npm install', 'npm run dev', 'npm run server:sim', 'npm test', 'npm run build', 'npm run doctor', 'npm run keys']) assert.ok(text.includes(`\n${cmd}`), `${page}: ${cmd}`);
    for (const mode of ['`offline`', '`sim`', '`live`', 'NETWORK=arbitrum-sepolia', 'OFFLINE SIM']) assert.ok(text.includes(mode), `${page}: ${mode}`);
  }
});
