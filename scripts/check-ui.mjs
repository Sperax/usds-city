#!/usr/bin/env node
/**
 * Use the site like a new visitor and screenshot it: desktop main flow, the
 * about page, and a phone. Prints PASS/FAIL per check; exits 1 on any FAIL.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   npm i --no-save playwright@1 && npx playwright install chromium-headless-shell
 *   node scripts/check-ui.mjs http://localhost:4173 shots/
 *
 * Works on CPU-only machines through SwiftShader, but slowly (minutes per
 * screenshot under load). Playwright is not a dependency of this repo.
 */
import { mkdirSync } from 'node:fs';

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  console.error('Playwright is not installed: npm i --no-save playwright@1 && npx playwright install chromium-headless-shell');
  process.exit(2);
}

const BASE = (process.argv[2] || 'http://localhost:4173').replace(/\/$/, '');
const OUT = process.argv[3] || 'shots';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const report = [];
const ok = (cond, msg) => { const line = `${cond ? 'PASS' : 'FAIL'} ${msg}`; report.push(line); console.log(line); };
/** Freeze the render loop, then screenshot; a timeout is reported, not fatal. */
async function shot(pg, path) {
  await pg.evaluate(() => { window.__still = true; }).catch(() => {});
  await pg.waitForTimeout(3000);
  try { await pg.screenshot({ path, timeout: 300000 }); console.log(`SHOT ${path}`); } catch (e) { console.log(`SKIP screenshot ${path}: ${e.message.split('\n')[0]}`); }
  await pg.evaluate(() => { window.__still = false; }).catch(() => {});
}

async function page(viewport) {
  const p = await browser.newPage({ viewport });
  p.setDefaultTimeout(420000);
  p.on('crash', () => p.errors.push('PAGE CRASHED'));
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(`pageerror: ${e.message}`));
  p.on('console', (m) => {
    if (m.type() === 'error' && !/WebSocket|ERR_CONNECTION_REFUSED/.test(m.text())) p.errors.push(`console: ${m.text().slice(0, 200)}`);
  });
  return p;
}

// Desktop main flow
const p = await page({ width: 1280, height: 720 });
await p.goto(`${BASE}/?offline=1&quality=low&capture=1`, { waitUntil: 'load', timeout: 120000 });
await p.waitForSelector('#loading', { state: 'detached', timeout: 300000 }).then(() => ok(true, 'loading screen clears'), () => ok(false, 'loading screen clears'));
await p.waitForTimeout(8000);
ok(/OFFLINE SIM/.test(await p.textContent('#mode')), 'mode badge says OFFLINE SIM');
ok((await p.$$('#roster .card')).length === 8, 'eight resident cards');
await p.click('#roster .card >> nth=0');
await p.waitForTimeout(1500);
ok(await p.isVisible('#detail'), 'clicking a card opens the detail panel');
ok(/Mara/.test(await p.textContent('#detail-body')), 'detail panel shows Mara');
await shot(p, `${OUT}/desktop.png`);
await p.keyboard.press('Escape');
await p.waitForTimeout(800);
ok(!(await p.isVisible('#detail')), 'Escape closes the detail panel');
await p.click('#feed-toggle');
ok((await p.getAttribute('#feed-toggle', 'aria-expanded')) === 'false', 'feed toggle reports collapsed');
ok(p.errors.length === 0, `no page errors on the square ${p.errors.join(' | ')}`);
await p.close();

// About and 404
const a = await page({ width: 1280, height: 900 });
const res = await a.goto(`${BASE}/about/`);
ok(res.status() === 200 && (await a.$$('h1')).length === 1, 'about page loads with one h1');
await shot(a, `${OUT}/about.png`);
ok(a.errors.length === 0, `no errors on about ${a.errors.join(' | ')}`);
await a.close();

// Mobile
const m = await page({ width: 390, height: 844 });
await m.goto(`${BASE}/?offline=1&quality=low&capture=1`, { waitUntil: 'load' });
await m.waitForSelector('#loading', { state: 'detached', timeout: 300000 }).catch(() => {});
await m.waitForTimeout(6000);
await shot(m, `${OUT}/mobile.png`);
const overflow = await m.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
ok(!overflow, 'no horizontal overflow on a phone');
ok(m.errors.length === 0, `no errors on mobile ${m.errors.join(' | ')}`);
await browser.close();
const failures = report.filter((l) => l.startsWith('FAIL')).length;
console.log(`DONE ${failures} failures`);
process.exit(failures ? 1 : 0);
