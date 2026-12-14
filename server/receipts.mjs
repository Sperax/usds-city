/**
 * The receipt log: one JSON object per line in state/receipts.ndjson.
 *
 * Reading it must never stop the server (a line half-written when the disk
 * filled is skipped and reported), and today's count must come from the whole
 * file, not just the recent tail kept in memory, or a restart would reset the
 * daily payment cap.
 *
 * One state directory can serve several modes over time (sim, then testnet,
 * then mainnet). Only receipts of the current mode and network count toward
 * today's cap; an old receipt without those fields still counts, which errs
 * toward the cap.
 */
import { existsSync, readFileSync } from 'node:fs';

export const dayKey = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);

/**
 * @param {string} file
 * @param {{ keep?: number, today?: string, mode?: string, network?: string }} [opts]
 *   mode: 'sim' | 'live'; network: the receipt network ('simulated' or a CAIP-2 id).
 * @returns {{ recent: object[], okToday: number, skipped: number }}
 */
export function loadReceipts(file, { keep = 200, today = dayKey(), mode, network } = {}) {
  if (!existsSync(file)) return { recent: [], okToday: 0, skipped: 0 };
  const recent = [];
  let okToday = 0;
  let skipped = 0;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let r;
    try {
      r = JSON.parse(line);
    } catch {
      skipped++;
      continue;
    }
    if (!r || typeof r !== 'object') {
      skipped++;
      continue;
    }
    // The daily cap is for residents' payments; simulated visitor purchases do not count.
    const sameScope = (mode === undefined || r.mode === undefined || r.mode === mode) && (network === undefined || r.network === undefined || r.network === network);
    if (r.ok && !r.visitor && sameScope && typeof r.at === 'string' && r.at.startsWith(today)) okToday++;
    recent.push(r);
    if (recent.length > keep) recent.shift();
  }
  return { recent, okToday, skipped };
}
