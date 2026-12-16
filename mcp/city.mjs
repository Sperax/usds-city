// USDs City domain logic for the MCP server: the world catalogue, a headless
// run of the real life simulation, x402 payment terms, world-server reads and
// USDs reads from Arbitrum One. No dependencies: runs in Node and in a
// Cloudflare Worker.

import { AGENTS, NEEDS, SIM_SECONDS_PER_HOUR, STALLS, THREE_WS, stallById } from './shared/world.js';
import { CitySim } from './shared/sim.js';

export const SITE = 'https://usds-city.pages.dev';
export const REPO = 'https://github.com/nirholas/usds-city';
export const ARBITRUM_ONE = 'eip155:42161';
export const USDS = { symbol: 'USDs', address: '0xD74f5255D557944cf7Dd0E45FF521520002D5748', decimals: 18, network: ARBITRUM_ONE };
export const FACILITATOR_REPO = 'https://github.com/Sperax/USDs-x402-facilitator';

// Settings come from the Worker's env bindings or, under Node, process.env.
let ENV = null;
export const useEnv = (e) => {
	if (e && typeof e === 'object') ENV = e;
};
const env = (k) => ENV?.[k] ?? (typeof process !== 'undefined' ? process.env?.[k] : undefined);

export class UserError extends Error {
	constructor(message) {
		super(message);
		this.expose = true;
	}
}

// ── Money ───────────────────────────────────────────────────────

/** Decimal USDs string → atomic units (18 decimals) as a bigint, exactly. */
export function toAtomic(amount) {
	const s = String(amount).trim();
	if (!/^\d+(\.\d{1,18})?$/.test(s)) throw new UserError(`Invalid USDs amount "${amount}"`);
	const [whole, frac = ''] = s.split('.');
	return BigInt(whole) * 10n ** 18n + BigInt(frac.padEnd(18, '0'));
}

/** Atomic units → decimal string without trailing zeros. */
export function fromAtomic(atomic) {
	const v = BigInt(atomic);
	const neg = v < 0n;
	const a = neg ? -v : v;
	const whole = a / 10n ** 18n;
	const frac = (a % 10n ** 18n).toString().padStart(18, '0').replace(/0+$/, '');
	return `${neg ? '-' : ''}${whole}${frac ? `.${frac}` : ''}`;
}

// Simulation ledgers in micro-USDs (1e-6): exact for every price in the world.
const MICRO = 1_000_000;
const toMicro = (usds) => Math.round(Number(usds) * MICRO);
const fromMicro = (m) => (m / MICRO).toFixed(6).replace(/\.?0+$/, '') || '0';

// ── World catalogue ─────────────────────────────────────────────

export const routePath = (agentId, serviceId) => `/x402/${agentId}/${serviceId}`;

export function residentInfo(def) {
	const stall = stallById[def.stall];
	return {
		id: def.id,
		name: def.name,
		role: def.role,
		stall: { id: stall.id, name: stall.name, position: { x: stall.x, z: stall.z } },
		service: serviceInfo(stall, def),
		avatar: { slug: def.avatar, provider: 'three.ws', glb: `${THREE_WS}/avatars/${def.avatar}.glb` },
	};
}

export function serviceInfo(stall, owner = AGENTS.find((a) => a.stall === stall.id)) {
	const svc = stall.service;
	return {
		id: svc.id,
		label: svc.label,
		stall: stall.id,
		seller: owner.id,
		price: svc.price,
		priceAtomic: toAtomic(svc.price).toString(),
		currency: 'USDs',
		seconds: svc.seconds,
		gains: svc.gains,
		x402: { method: 'GET', path: routePath(owner.id, svc.id) },
	};
}

export const listResidents = () => AGENTS.map(residentInfo);
export const listServices = () => STALLS.map((s) => serviceInfo(s));

/** Find a resident by id, name or role, case-insensitively. */
export function findResident(query) {
	const q = String(query).trim().toLowerCase();
	const def =
		AGENTS.find((a) => a.id === q || a.name.toLowerCase() === q) ||
		AGENTS.find((a) => a.role.toLowerCase() === q || a.stall === q || stallById[a.stall].service.id === q) ||
		AGENTS.find((a) => a.role.toLowerCase().includes(q) || stallById[a.stall].name.toLowerCase().includes(q));
	if (!def) throw new UserError(`No resident matches "${query}". Residents: ${AGENTS.map((a) => `${a.id} (${a.role})`).join(', ')}.`);
	return def;
}

export function worldDocument() {
	return {
		name: 'USDs City',
		place: 'Hansaplatz, Hamburg (night HDRI)',
		site: SITE,
		repository: REPO,
		money: { ...USDS, transfer: 'Permit2 (USDs has no EIP-3009)', note: 'USDs is a rebasing, yield-bearing stablecoin by Sperax.' },
		clock: { simSecondsPerHour: SIM_SECONDS_PER_HOUR, note: `One simulated hour passes every ${SIM_SECONDS_PER_HOUR} real seconds.` },
		needs: NEEDS,
		residents: listResidents(),
	};
}

// ── x402 terms ──────────────────────────────────────────────────

/**
 * The x402 v2 PaymentRequirements a resident's route answers with. payTo is
 * the resident's wallet on the world server you name; without a server it is
 * left null because every deployment generates its own resident keys.
 */
export async function paymentTerms(query, { server } = {}) {
	const def = findResident(query);
	const svc = stallById[def.stall].service;
	let payTo = null;
	let origin = null;
	if (server) {
		origin = normaliseServer(server);
		const state = await getJson(`${origin}/api/state`);
		payTo = state?.agents?.find((a) => a.id === def.id)?.address ?? null;
	}
	return {
		resident: def.id,
		service: svc.id,
		resource: origin ? `${origin}${routePath(def.id, svc.id)}` : routePath(def.id, svc.id),
		method: 'GET',
		accepts: {
			scheme: 'exact',
			network: ARBITRUM_ONE,
			amount: toAtomic(svc.price).toString(),
			asset: USDS.address,
			payTo,
			extra: { assetTransferMethod: 'permit2' },
		},
		price: `${svc.price} USDs`,
		description: `${svc.label} from ${def.name}, ${def.role} in USDs City`,
		extensions: ['erc20ApprovalGasSponsoring'],
		howToPay: [
			'GET the resource; it answers 402 with these terms in the PAYMENT-REQUIRED header.',
			'Sign a Permit2 witness transfer for the amount with a wallet holding USDs on Arbitrum One. No ETH is needed: the facilitator sponsors the one-time approve(Permit2).',
			'Retry the GET with the PAYMENT-SIGNATURE header. The facilitator verifies and settles on Arbitrum; the 200 response carries the transaction in PAYMENT-RESPONSE.',
			'USDs is not a default x402 asset: allowlist it in your x402 client spend controls (see usdsSpendControl in the facilitator repository).',
		],
		facilitator: FACILITATOR_REPO,
		...(payTo === null ? { note: 'payTo is per deployment. Pass server to read the resident wallet from a running world server.' } : {}),
	};
}

// ── Headless simulation ─────────────────────────────────────────

/**
 * Run the same CitySim the server and browser run, with simulated payments.
 * Deterministic for a given seed and settings. Nothing touches a chain.
 */
export function simulate({ hours = 2, seed = 402, startBalance = '5', payIntervalSeconds = 25, startHour = 17.5, receiptLimit = 20 } = {}) {
	const maxHours = Number(env('SIM_MAX_HOURS') || 168);
	const requested = hours;
	const capped = hours > maxHours;
	if (capped) hours = maxHours;
	const start = toMicro(startBalance);
	const ledger = Object.fromEntries(AGENTS.map((a) => [a.id, { balance: start, earned: 0, spent: 0, bought: 0, sold: 0 }]));
	let now = 0;
	let lastPay = -1e9;
	let inFlight = false;
	const sim = new CitySim({
		seed,
		startHour,
		canPay: (a, price, phase) => {
			if (ledger[a.id].balance < toMicro(price)) return { ok: false, reason: 'not enough USDs' };
			if (phase !== 'counter') return { ok: true };
			if (inFlight) return { ok: false, reason: 'another payment is settling' };
			if (now - lastPay < payIntervalSeconds) return { ok: false, reason: 'payment rail cooling down' };
			return { ok: true };
		},
		pay: async (buyer, seller, svc) => {
			inFlight = true;
			lastPay = now;
			const m = toMicro(svc.price);
			ledger[buyer.id].balance -= m;
			ledger[buyer.id].spent += m;
			ledger[buyer.id].bought++;
			ledger[seller.id].balance += m;
			ledger[seller.id].earned += m;
			ledger[seller.id].sold++;
			buyer.balance = ledger[buyer.id].balance / MICRO;
			seller.balance = ledger[seller.id].balance / MICRO;
			inFlight = false;
			return { tx: null, network: 'simulated' };
		},
	});
	for (const a of sim.agents) a.balance = start / MICRO;

	const dt = 1;
	const ticks = Math.round(hours * SIM_SECONDS_PER_HOUR);
	const counts = { payments: 0, failed: 0, chats: 0, gifts: 0 };
	const byService = {};
	const receipts = [];
	let volume = 0;
	const drain = () => {
		for (const e of sim.drainEvents()) {
			if (e.type === 'pay:ok') {
				counts.payments++;
				volume += toMicro(e.price);
				byService[e.service] = (byService[e.service] || 0) + 1;
				if (receipts.length < receiptLimit) receipts.push({ simHour: +((startHour + now / SIM_SECONDS_PER_HOUR) % 24).toFixed(2), buyer: e.buyer, seller: e.seller, service: e.service, price: e.price });
			} else if (e.type === 'pay:fail') counts.failed++;
			else if (e.type === 'chat') counts.chats++;
			else if (e.type === 'gift') counts.gifts++;
		}
	};
	// pay() resolves on the microtask queue; the sim reacts on the next tick.
	const step = () => {
		now += dt;
		sim.tick(dt);
	};
	return (async () => {
		for (let i = 0; i < ticks; i++) {
			step();
			await null;
			await null;
			drain();
		}
		const residents = sim.agents.map((a) => ({
			id: a.id,
			name: a.def.name,
			role: a.def.role,
			balance: fromMicro(ledger[a.id].balance),
			earned: fromMicro(ledger[a.id].earned),
			spent: fromMicro(ledger[a.id].spent),
			purchases: ledger[a.id].bought,
			sales: ledger[a.id].sold,
			doing: a.act,
			needs: Object.fromEntries(NEEDS.map((n) => [n, Math.round(a.needs[n])])),
			mood: a.life.mood,
			goal: sim.lifeOf(a.id).goal,
			friends: sim.lifeOf(a.id).people.filter((p) => p.score >= 20).map((p) => p.id),
		}));
		const total = Object.values(ledger).reduce((s, l) => s + l.balance, 0);
		return {
			simulated: true,
			note: 'Simulated payments with the real USDs City life simulation. No money moved and no chain was touched.',
			...(capped ? { capped: { requestedHours: requested, ranHours: hours, why: `This server runs at most ${maxHours} simulated hours per call. Run the MCP server locally (npx -y @nirholas/usds-city-mcp) for up to 168.` } } : {}),
			settings: { hours, seed, startBalance: String(startBalance), payIntervalSeconds, startHour, realSecondsSimulated: ticks },
			clock: { endedAtSimHour: +sim.hour.toFixed(2) },
			totals: {
				payments: counts.payments,
				failedPayments: counts.failed,
				volume: fromMicro(volume),
				currency: 'USDs',
				chats: counts.chats,
				gifts: counts.gifts,
				moneySupply: fromMicro(total),
				conserved: total === start * AGENTS.length,
			},
			services: Object.entries(byService)
				.sort((a, b) => b[1] - a[1])
				.map(([service, sold]) => ({ service, sold })),
			residents: residents.sort((a, b) => Number(b.earned) - Number(a.earned)),
			receipts,
		};
	})();
}

// ── World server reads ──────────────────────────────────────────

const TIMEOUT = () => Number(env('USDS_CITY_TIMEOUT_MS') || 10_000);

/**
 * Hosts a world server may never be: cloud instance-metadata endpoints and the
 * link-local range they live in. A hostile "world server" could otherwise point
 * a locally installed MCP server at them and have the JSON handed back.
 */
const FORBIDDEN_HOST = /^(169\.254\.\d+\.\d+|\[fe80:[^\]]*\]|\[fd00:ec2::254\]|metadata|metadata\.google\.internal|100\.100\.100\.200)$/i;
/** Largest world-server reply read, in bytes. /api/state and /api/receipts are a few tens of KB. */
export const MAX_REPLY_BYTES = 2_000_000;

export function normaliseServer(server) {
	let u;
	try {
		u = new URL(String(server).trim());
	} catch {
		throw new UserError(`server must be a URL like https://city.example.com, got "${server}"`);
	}
	if (!/^https?:$/.test(u.protocol)) throw new UserError('server must be an http(s) URL');
	if (u.username || u.password) throw new UserError('server must not contain credentials');
	if (FORBIDDEN_HOST.test(u.hostname)) throw new UserError(`server ${u.hostname} is a metadata or link-local address, not a world server`);
	return u.origin;
}

export function resolveServer(server) {
	const s = server || env('USDS_CITY_SERVER');
	if (!s) throw new UserError('No world server given. Pass server (for example http://127.0.0.1:8402 after npm run server:sim), or set USDS_CITY_SERVER. The public demo at usds-city.pages.dev runs in the browser and has no server; use simulate_city instead.');
	return normaliseServer(s);
}

export async function getJson(url, { fetchImpl = fetch } = {}) {
	let res;
	try {
		// Redirects are refused: a world server answers its own /api routes, and a
		// redirect is how a hostile one would aim this request somewhere else.
		res = await fetchImpl(url, { headers: { accept: 'application/json', 'user-agent': 'usds-city-mcp' }, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT()) });
	} catch (e) {
		throw new UserError(`Could not reach ${url}: ${e?.message || e}`);
	}
	if (res.status >= 300 && res.status < 400) throw new UserError(`${url} redirected (HTTP ${res.status}); world servers must answer directly`);
	if (!res.ok) throw new UserError(`${url} answered HTTP ${res.status}`);
	const declared = Number(res.headers.get('content-length'));
	if (declared > MAX_REPLY_BYTES) throw new UserError(`${url} reply is too large (${declared} bytes)`);
	const text = await res.text();
	if (text.length > MAX_REPLY_BYTES) throw new UserError(`${url} reply is too large`);
	try {
		return JSON.parse(text);
	} catch {
		throw new UserError(`${url} did not return JSON`);
	}
}

export const worldState = (server) => getJson(`${resolveServer(server)}/api/state`);
export const worldReceipts = (server) => getJson(`${resolveServer(server)}/api/receipts`);

// ── Arbitrum reads (raw JSON-RPC) ───────────────────────────────

const TOTAL_SUPPLY_UPDATED = '0x99e56f783b536ffacf422d59183ea321dd80dcd6d23daa13023e8afea38c3df1';
const SEL_BALANCE_OF = '0x70a08231';
const SEL_CREDITS_BALANCE_OF = '0xf9854bfc';

// eth_call, blocks and the head go to ARBITRUM_RPC_URL (failing over in order).
// Rebase logs need a provider that serves wide eth_getLogs ranges; Arbitrum's
// own public RPC and Tenderly's public gateway allow 10M blocks a query; most
// free RPCs allow 10 to 100.
const list = (v) => String(v).split(',').map((s) => s.trim()).filter(Boolean);
const rpcUrls = () => list(env('ARBITRUM_RPC_URL') || 'https://arb1.arbitrum.io/rpc,https://arbitrum-one-rpc.publicnode.com');
const logsUrls = () => list(env('ARBITRUM_LOGS_RPC_URL') || 'https://arb1.arbitrum.io/rpc,https://arbitrum.gateway.tenderly.co');
const LOG_SPAN = 9_900_000n;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function rpc(method, params, urls = method === 'eth_getLogs' ? logsUrls() : rpcUrls()) {
	let last;
	for (const url of urls) {
		// Public RPCs rate-limit shared egress IPs (Cloudflare, CI): back off on 429.
		for (let attempt = 0; attempt < 3; attempt++) {
			try {
				const res = await fetch(url, {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
					signal: AbortSignal.timeout(TIMEOUT()),
				});
				if (res.status === 429) throw Object.assign(new Error('Too Many Requests'), { retry: true });
				const j = await res.json();
				if (j.error) throw new Error(j.error.message || JSON.stringify(j.error));
				return j.result;
			} catch (e) {
				last = e;
				if (!e.retry) break;
				await sleep(700 * 2 ** attempt + Math.random() * 300);
			}
		}
	}
	throw new UserError(`Arbitrum RPC failed (${method}): ${last?.message || last}`);
}

const hex = (n) => `0x${BigInt(n).toString(16)}`;
const word = (data, i) => BigInt(`0x${data.slice(2 + i * 64, 2 + (i + 1) * 64)}`);

export function checkAddress(address) {
	if (!/^0x[0-9a-fA-F]{40}$/.test(String(address))) throw new UserError(`"${address}" is not an EVM address`);
	return address;
}

/** USDs balance and rebasing credits for an address, read at one block. */
export async function usdsBalance(address) {
	checkAddress(address);
	const arg = address.slice(2).toLowerCase().padStart(64, '0');
	const block = await rpc('eth_blockNumber', []);
	const [bal, credits] = await Promise.all([
		rpc('eth_call', [{ to: USDS.address, data: SEL_BALANCE_OF + arg }, block]),
		rpc('eth_call', [{ to: USDS.address, data: SEL_CREDITS_BALANCE_OF + arg }, block]),
	]);
	return {
		address,
		network: ARBITRUM_ONE,
		block: Number(BigInt(block)),
		balance: fromAtomic(BigInt(bal)),
		balanceAtomic: BigInt(bal).toString(),
		credits: word(credits, 0).toString(),
		creditsPerToken: word(credits, 1).toString(),
		token: USDS.address,
		explorer: `https://arbiscan.io/token/${USDS.address}?a=${address}`,
	};
}

const aprCache = new Map();

/**
 * Realised USDs APR from the token's own TotalSupplyUpdated (rebase) events
 * over the last `days`: growth = oldCreditsPerToken / newCreditsPerToken - 1,
 * annualised. Same method as the world server's HUD.
 */
export async function usdsApr(days = 7) {
	const hit = aprCache.get(days);
	if (hit && Date.now() - hit.at < 10 * 60_000) return { ...hit.value, cached: true };
	const head = BigInt(await rpc('eth_blockNumber', []));
	const headBlock = await rpc('eth_getBlockByNumber', [hex(head), false]);
	// Arbitrum One makes about 4 blocks a second; refine the start from timestamps.
	let start = head - BigInt(Math.round(days * 86400 * 4));
	if (start < 0n) start = 0n;
	// Providers' heads differ by a few blocks: stop the log range a little behind ours.
	const logHead = head > 64n ? head - 64n : head;
	const logs = [];
	for (let from = start; from <= logHead; from += LOG_SPAN + 1n) {
		const to = from + LOG_SPAN < logHead ? from + LOG_SPAN : logHead;
		logs.push(...(await rpc('eth_getLogs', [{ address: USDS.address, topics: [TOTAL_SUPPLY_UPDATED], fromBlock: hex(from), toBlock: hex(to) }])));
	}
	const points = [];
	for (const l of logs) {
		const cpt = word(l.data, 2);
		if (points.length && points.at(-1).cpt === cpt) continue;
		points.push({ block: BigInt(l.blockNumber), cpt });
	}
	let value;
	if (points.length < 2) {
		value = { percent: null, rebases: points.length, windowDays: days, note: 'Fewer than two rebases in the window; widen days.' };
	} else {
		const [first, last] = [points[0], points.at(-1)];
		const [b0, b1] = await Promise.all([rpc('eth_getBlockByNumber', [hex(first.block), false]), rpc('eth_getBlockByNumber', [hex(last.block), false])]);
		const elapsed = Number(BigInt(b1.timestamp) - BigInt(b0.timestamp));
		const growth = Number(((first.cpt - last.cpt) * 10n ** 18n) / last.cpt) / 1e18;
		value = {
			percent: elapsed > 0 ? +(growth * ((365 * 86400) / elapsed) * 100).toFixed(4) : null,
			rebases: points.length,
			windowDays: days,
			measuredOverDays: +(elapsed / 86400).toFixed(2),
			lastRebaseAt: new Date(Number(BigInt(b1.timestamp)) * 1000).toISOString(),
		};
	}
	value = { ...value, token: USDS.address, network: ARBITRUM_ONE, block: Number(head), blockTime: new Date(Number(BigInt(headBlock.timestamp)) * 1000).toISOString(), method: 'Realised from USDs TotalSupplyUpdated rebase events (rebasingCreditsPerToken), annualised.' };
	aprCache.set(days, { at: Date.now(), value });
	return value;
}
