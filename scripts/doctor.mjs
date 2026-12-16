#!/usr/bin/env node
/**
 * Check that this checkout is ready to run, and print a fix for whatever is not.
 *
 *   npm run doctor
 *
 * Reads the environment the world server would get, plus .env if there is one
 * (variables that are already set win, as with `node --env-file=.env`). Exits 1
 * if any check fails. Nothing is changed, and keys are never read or printed.
 *
 * Only Node built-ins are imported up front, so it still runs when the
 * dependencies are missing.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

/** Does a version such as v22.1.0 satisfy a ">=22" or ">=20.10" range? */
export function satisfiesMinimum(version, range) {
  const min = /^>=\s*(\d+(?:\.\d+){0,2})$/.exec(String(range).trim());
  if (!min) throw new Error(`cannot read the engines range ${JSON.stringify(range)}`);
  const parts = (v) => v.replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  const have = parts(version);
  const want = parts(min[1]);
  for (let i = 0; i < 3; i++) {
    const d = (have[i] || 0) - (want[i] || 0);
    if (d) return d > 0;
  }
  return true;
}

export function checkNode(root, version = process.version) {
  const range = readJson(join(root, 'package.json')).engines.node;
  return { name: 'Node version', ok: satisfiesMinimum(version, range), detail: `${version}, needs ${range}`, fix: `Install Node ${range.replace(/^>=\s*/, '')} or newer: https://nodejs.org/en/download` };
}

/** Every runtime dependency must be there, not just the folder: an interrupted install leaves half of them. */
export function checkModules(root, dir = '.') {
  const at = join(root, dir);
  const name = dir === '.' ? 'Dependencies' : `Dependencies in ${dir}/`;
  const fix = dir === '.' ? 'npm install' : `npm install --prefix ${dir}`;
  if (!existsSync(join(at, 'node_modules'))) return { name, ok: false, detail: 'node_modules is missing', fix };
  const wanted = Object.keys(readJson(join(at, 'package.json')).dependencies || {});
  const missing = wanted.filter((d) => !existsSync(join(at, 'node_modules', d, 'package.json')));
  return { name, ok: missing.length === 0, detail: missing.length ? `not installed: ${missing.join(', ')}` : 'installed', fix };
}

export function checkKeys(root, env, platform = process.platform) {
  const name = 'Resident keys';
  const set = (env.KEYS_FILE || '').trim() || join('keys', 'agents.env');
  const file = isAbsolute(set) ? set : join(root, set);
  if (!existsSync(file)) {
    const live = (env.WORLD_MODE || '').trim().toLowerCase() === 'live';
    return { name, ok: !live, detail: `no ${set}${live ? ', which WORLD_MODE=live needs' : ' (only live mode needs it)'}`, fix: 'npm run keys' };
  }
  if (platform === 'win32') return { name, ok: true, detail: `${set} exists (Windows has no file modes to check)` };
  const mode = statSync(file).mode & 0o777;
  return { name, ok: mode === 0o600, detail: `${set} has mode ${mode.toString(8).padStart(3, '0')}`, fix: `chmod 600 '${file}'` };
}

/** Load the configuration exactly as the server does. Returns it too, for the facilitator check. */
export async function checkConfig(root, env) {
  const name = 'Configuration';
  let loadConfig;
  try {
    ({ loadConfig } = await import(pathToFileURL(join(root, 'server', 'config.mjs'))));
  } catch (e) {
    return { name, ok: false, detail: `server/config.mjs does not load: ${e.message.split('\n')[0]}`, fix: 'npm install, then run the doctor again' };
  }
  try {
    const config = loadConfig(env, root);
    return { name, ok: true, detail: `WORLD_MODE=${config.mode}${config.mode === 'live' ? `, NETWORK=${config.network.id}` : ''}`, config };
  } catch (e) {
    return { name, ok: false, detail: e.message, fix: 'Correct those values in .env or your shell; .env.example documents each one' };
  }
}

export async function checkFacilitator(config, { fetch = globalThis.fetch, timeoutMs = 10_000 } = {}) {
  const name = 'Facilitator';
  // The host only: a hosted facilitator's URL may carry a key.
  const { origin } = new URL(config.facilitatorUrl);
  const fix = 'Start a USDs x402 facilitator (https://github.com/Sperax/USDs-x402-facilitator) or correct FACILITATOR_URL';
  try {
    const res = await fetch(`${config.facilitatorUrl.replace(/\/+$/, '')}/supported`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return { name, ok: false, detail: `${origin} answered /supported with HTTP ${res.status}`, fix };
    const { kinds } = (await res.json()) ?? {};
    if (!Array.isArray(kinds)) return { name, ok: false, detail: `${origin} answered /supported, but not as an x402 facilitator`, fix };
    return { name, ok: true, detail: `${origin} answers /supported` };
  } catch (e) {
    return { name, ok: false, detail: `${origin} did not answer /supported: ${e.cause?.code || e.name}`, fix };
  }
}

export async function runChecks({ root = ROOT, env = process.env, version, platform, fetch } = {}) {
  const config = await checkConfig(root, env);
  const checks = [checkNode(root, version), checkModules(root), checkModules(root, 'mcp'), checkKeys(root, env, platform), config];
  if (config.config?.mode === 'live') checks.push(await checkFacilitator(config.config, { fetch }));
  return checks;
}

export function report(checks) {
  const lines = [];
  for (const c of checks) {
    lines.push(`${c.ok ? 'ok  ' : 'FAIL'}  ${c.name}: ${c.detail.replace(/\n/g, '\n      ')}`);
    if (!c.ok) lines.push(`      Fix: ${c.fix}`);
  }
  const failed = checks.filter((c) => !c.ok).length;
  lines.push('', failed ? `${failed} of ${checks.length} checks failed.` : 'Everything checks out.');
  return lines.join('\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const envFile = join(ROOT, '.env');
  if (existsSync(envFile)) {
    if (process.loadEnvFile) {
      process.loadEnvFile(envFile);
      console.log('Using .env (the server reads it when started with node --env-file=.env server/index.mjs)\n');
    } else console.log('.env not read: this Node version is too old for it\n');
  }
  const checks = await runChecks();
  console.log(report(checks));
  process.exitCode = checks.every((c) => c.ok) ? 0 : 1;
}
