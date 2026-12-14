/**
 * World server configuration, validated before anything starts.
 *
 * Every safety limit is checked here. A limit that does not parse must stop the
 * server, never fall through: `Number('720/day')` is NaN, and every comparison
 * against NaN is false, so an unvalidated cap would silently switch itself off.
 */
import { isAddress, parseEther } from 'viem';
import { join } from 'node:path';
import { NETWORKS } from './networks.mjs';

const DECIMAL = /^\d+(\.\d{1,18})?$/;

/**
 * Parse and validate the environment. Throws one Error listing every problem.
 * @param {Record<string, string | undefined>} env
 * @param {string} cwd
 */
export function loadConfig(env = process.env, cwd = process.cwd()) {
  const problems = [];
  const get = (k) => (env[k] === undefined || String(env[k]).trim() === '' ? undefined : String(env[k]).trim());

  const num = (k, dflt, { min = -Infinity, max = Infinity, int = false } = {}) => {
    const raw = get(k);
    if (raw === undefined) return dflt;
    const v = Number(raw);
    if (!Number.isFinite(v) || (int && !Number.isInteger(v)) || v < min || v > max) {
      problems.push(`${k}=${JSON.stringify(raw)}: expected ${int ? 'an integer' : 'a number'} from ${min} to ${max}`);
      return dflt;
    }
    return v;
  };
  const decimal = (k, dflt, { positive = false } = {}) => {
    const raw = get(k) ?? dflt;
    if (!DECIMAL.test(raw) || (positive && Number(raw) <= 0)) {
      problems.push(`${k}=${JSON.stringify(raw)}: expected a ${positive ? 'positive ' : ''}decimal such as ${dflt}`);
      return dflt;
    }
    return raw;
  };
  const urls = (k, dflt) => {
    const list = (get(k) ?? dflt).split(',').map((s) => s.trim()).filter(Boolean);
    for (const u of list) {
      try {
        if (!/^https?:$/.test(new URL(u).protocol)) throw new Error();
      } catch {
        problems.push(`${k}: ${JSON.stringify(u)} is not an http(s) URL`);
      }
    }
    if (!list.length) problems.push(`${k}: at least one URL is required`);
    return list;
  };

  const modeRaw = (get('WORLD_MODE') ?? 'sim').toLowerCase();
  if (!['sim', 'live'].includes(modeRaw)) problems.push(`WORLD_MODE=${JSON.stringify(get('WORLD_MODE'))}: expected sim or live`);
  const mode = modeRaw === 'live' ? 'live' : 'sim';

  const networkId = (get('NETWORK') ?? 'arbitrum').toLowerCase();
  if (!NETWORKS[networkId]) problems.push(`NETWORK=${JSON.stringify(get('NETWORK'))}: expected ${Object.keys(NETWORKS).join(' or ')}`);
  const net = NETWORKS[networkId] ?? NETWORKS.arbitrum;

  const facilitatorAddress = get('FACILITATOR_ADDRESS') ?? '';
  if (facilitatorAddress && !isAddress(facilitatorAddress)) problems.push(`FACILITATOR_ADDRESS: ${JSON.stringify(facilitatorAddress)} is not an address`);

  const minFacilitatorEth = decimal('MIN_FACILITATOR_ETH', '0.0004');
  const config = {
    mode,
    network: net,
    port: num('PORT', 8402, { min: 1, max: 65535, int: true }),
    stateDir: get('STATE_DIR') ?? join(cwd, 'state'),
    keysFile: get('KEYS_FILE') ?? join(cwd, 'keys', 'agents.env'),
    rpcUrls: urls('ARBITRUM_RPC_URL', net.rpc),
    facilitatorUrl: urls('FACILITATOR_URL', 'http://127.0.0.1:3402')[0],
    facilitatorAddress,
    payMinIntervalS: num('PAY_MIN_INTERVAL_S', 120, { min: 0, max: 86_400 }),
    maxPaymentsPerDay: num('MAX_PAYMENTS_PER_DAY', 720, { min: 0, max: 1_000_000, int: true }),
    maxPrice: decimal('MAX_PRICE', '0.10', { positive: true }),
    minFacilitatorWei: parseEther(minFacilitatorEth),
    simStartBalance: num('SIM_START_BALANCE', 5, { min: 0, max: 1_000_000 }),
    corsOrigins: (get('CORS_ORIGINS') ?? '*').split(',').map((s) => s.trim()).filter(Boolean),
    visitors: mode === 'sim' ? num('VISITORS', 10, { min: 0, max: 24, int: true }) : 0,
    maxSpectators: num('MAX_SPECTATORS', 500, { min: 1, max: 100_000, int: true }),
    paused: get('PAUSED') === '1',
    seed: num('SEED', Date.now() % 1e9, { min: 0, int: true }),
  };
  if (problems.length) throw new Error(`Invalid configuration:\n  - ${problems.join('\n  - ')}`);
  return config;
}
