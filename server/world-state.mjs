/**
 * The residents' lives between restarts: moods, skills, friendships, goals and
 * the clock, as `CitySim.save()` gives them.
 *
 * Each mode and network has its own file, so a simulation run never touches
 * the world of a live one. Simulated balances are kept with it; live balances
 * never are, because the chain is the only record of those.
 *
 * A save must never stop the server or be lost by one: writes go to a temporary
 * file first, and a file that can't be read is moved aside, not overwritten.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ATOMIC = /^\d{1,30}$/;

/** Where this world is kept: `world-sim.json`, `world-live-arbitrum.json`, … */
export const worldFile = (dir, { mode, networkId }) => join(dir, mode === 'live' ? `world-live-${networkId}.json` : 'world-sim.json');

/**
 * Read a save and hand it to the simulation.
 * @param {string} file
 * @param {{ load(data: unknown): boolean }} sim
 * @returns {{ resumed: boolean, savedAt?: string, balances: Record<string, bigint>, problem?: string }}
 *   balances: simulated balances by resident id, in atomic units (empty for a live world).
 */
export function loadWorld(file, sim) {
  if (!existsSync(file)) return { resumed: false, balances: {} };
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    if (!sim.load(saved?.sim)) throw new Error('not a saved world');
    const balances = {};
    for (const [id, v] of Object.entries(saved.balances || {})) if (typeof v === 'string' && ATOMIC.test(v)) balances[id] = BigInt(v);
    return { resumed: true, savedAt: typeof saved.savedAt === 'string' ? saved.savedAt : undefined, balances };
  } catch (e) {
    let problem = e.message;
    try {
      renameSync(file, `${file}.bad`);
      problem += `; moved to ${file}.bad`;
    } catch (err) {
      problem += `; could not move it aside: ${err.message}`;
    }
    return { resumed: false, balances: {}, problem };
  }
}

/**
 * Write a save. Throws when the disk refuses; the previous save is then still whole.
 * @param {string} file
 * @param {{ save(): object }} sim
 * @param {Record<string, bigint>} [balances] simulated balances only
 */
export function saveWorld(file, sim, balances) {
  const data = { savedAt: new Date().toISOString(), sim: sim.save() };
  if (balances) data.balances = Object.fromEntries(Object.entries(balances).map(([id, v]) => [id, v.toString()]));
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(data));
  renameSync(tmp, file);
}
