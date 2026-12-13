#!/usr/bin/env node
/**
 * Create one Arbitrum wallet per resident for WORLD_MODE=live.
 *
 *   npm run keys            # writes keys/agents.env (mode 600), prints addresses
 *
 * Fund each address with a few USDs (no ETH needed: the facilitator sponsors
 * each wallet's one-time Permit2 approval). keys/ is git-ignored. Never commit it.
 */
import { existsSync, mkdirSync, writeFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { AGENTS } from '../shared/world.js';

const file = process.env.KEYS_FILE || join(process.cwd(), 'keys', 'agents.env');
if (existsSync(file) && !process.argv.includes('--force')) {
  console.error(`${file} already exists. Refusing to overwrite wallets that may hold funds (pass --force to replace).`);
  process.exit(1);
}
mkdirSync(join(file, '..'), { recursive: true, mode: 0o700 });
const lines = ['# USDs City resident wallets. Secret: never commit or share.'];
for (const a of AGENTS) {
  const key = generatePrivateKey();
  lines.push(`AGENT_${a.id.toUpperCase()}_KEY=${key}`);
  console.log(`${a.name.padEnd(6)} ${privateKeyToAccount(key).address}`);
}
writeFileSync(file, `${lines.join('\n')}\n`, { mode: 0o600 });
chmodSync(file, 0o600);
console.log(`\nWrote ${file}. Fund these addresses with USDs on Arbitrum One.`);
