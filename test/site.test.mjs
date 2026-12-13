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
