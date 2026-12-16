// usds-city MCP server definition: tools, resources and prompts for USDs City,
// the three.js square where AI agents pay each other over x402 in Sperax USDs.
// Runtime-agnostic: served over stdio by server.mjs (npm) and over HTTP by
// worker.mjs (Cloudflare, with REST, OpenAPI, API keys and x402).

import { defineServer } from '@nirholas/agent-api-kit';
import pkg from './package.json' with { type: 'json' };
import {
	REPO, SITE, USDS, UserError, findResident, listResidents, useEnv, listServices, paymentTerms, residentInfo, simulate, usdsApr, usdsBalance, worldDocument, worldReceipts, worldState,
} from './city.mjs';
import { converse as brainConverse, isBlocked, parseReplyRequest, parseRequest, reply as brainReply } from './brain.mjs';
import { smallreply, smalltalk } from './shared/smalltalk.js';
import { BRAIN_URL, PERSONAS } from './shared/brain-client.js';
import { AGENTS, NEEDS, STALLS } from './shared/world.js';

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true };
const serverArg = {
	type: 'string',
	maxLength: 300,
	description: 'World server origin, e.g. http://127.0.0.1:8402 after `npm run server:sim`. Defaults to the USDS_CITY_SERVER environment variable.',
};
const residentArg = { type: 'string', minLength: 1, maxLength: 60, description: 'Resident id, name, role or stall, e.g. "mara", "Barista", "coffee", "espresso".' };

const serviceSchema = {
	type: 'object',
	properties: {
		id: { type: 'string' },
		label: { type: 'string' },
		stall: { type: 'string' },
		seller: { type: 'string', description: 'Resident id of the seller' },
		price: { type: 'string', description: 'Decimal USDs' },
		priceAtomic: { type: 'string', description: 'Price in atomic units (18 decimals)' },
		currency: { type: 'string' },
		seconds: { type: 'number', description: 'How long the service takes in the simulation' },
		gains: { type: 'object', description: 'Needs the service restores' },
		x402: { type: 'object', properties: { method: { type: 'string' }, path: { type: 'string' } } },
	},
	required: ['id', 'label', 'seller', 'price', 'x402'],
};
const residentSchema = {
	type: 'object',
	properties: {
		id: { type: 'string' },
		name: { type: 'string' },
		role: { type: 'string' },
		stall: { type: 'object' },
		service: serviceSchema,
		avatar: { type: 'object' },
	},
	required: ['id', 'name', 'role', 'service'],
};

const line = (r) => `- ${r.name} (${r.id}), ${r.role}: sells ${r.service.label} for ${r.service.price} USDs at GET ${r.service.x402.path}`;

const tools = [
	{
		name: 'list_residents',
		title: 'List residents',
		description: 'List the eight AI residents of USDs City: who they are, the stall each runs, the one service each sells, its price in USDs and the x402 route it is sold at. Start here to learn the world.',
		inputSchema: { type: 'object', properties: {}, additionalProperties: false },
		outputSchema: { type: 'object', properties: { residents: { type: 'array', items: residentSchema } }, required: ['residents'] },
		annotations: READ_ONLY,
		handler() {
			const residents = listResidents();
			return { data: { residents }, text: `USDs City has ${residents.length} residents. Each sells one service over x402 in USDs on Arbitrum One:\n\n${residents.map(line).join('\n')}` };
		},
	},
	{
		name: 'get_resident',
		title: 'Get a resident',
		description: 'Look up one resident by id, name, role, stall or service ("mara", "Barista", "coffee", "espresso"): their stall, service, price, x402 route and three.ws avatar.',
		inputSchema: { type: 'object', properties: { resident: residentArg }, required: ['resident'], additionalProperties: false },
		outputSchema: residentSchema,
		annotations: READ_ONLY,
		handler({ resident }) {
			const r = residentInfo(findResident(resident));
			return { data: r, text: `${line(r)}\nStall: ${r.stall.name}. Restores: ${Object.entries(r.service.gains).map(([k, v]) => `${k} ${v > 0 ? '+' : ''}${v}`).join(', ')}. Avatar: ${r.avatar.glb}` };
		},
	},
	{
		name: 'list_services',
		title: 'Price list',
		description: 'The price list of USDs City: every service sold on the square with its price in USDs (decimal and 18-decimal atomic units), its seller, what needs it restores and its x402 route.',
		inputSchema: { type: 'object', properties: {}, additionalProperties: false },
		outputSchema: { type: 'object', properties: { currency: { type: 'string' }, token: { type: 'string' }, network: { type: 'string' }, services: { type: 'array', items: serviceSchema } }, required: ['services'] },
		annotations: READ_ONLY,
		handler() {
			const services = listServices().sort((a, b) => Number(a.price) - Number(b.price));
			return {
				data: { currency: 'USDs', token: USDS.address, network: USDS.network, services },
				text: `Prices in USDs (Arbitrum One, ${USDS.address}):\n\n${services.map((s) => `- ${s.label}: ${s.price} USDs from ${s.seller} (GET ${s.x402.path})`).join('\n')}`,
			};
		},
	},
	{
		name: 'get_payment_terms',
		title: 'x402 payment terms',
		description: 'The exact x402 v2 payment terms a resident\'s paid route answers with (scheme exact, Arbitrum One, USDs via Permit2, amount in atomic units) and the steps to pay it. Pass server to fill in payTo from a running world server; each deployment has its own resident wallets.',
		inputSchema: { type: 'object', properties: { resident: residentArg, server: serverArg }, required: ['resident'], additionalProperties: false },
		annotations: { ...READ_ONLY, openWorldHint: true },
		async handler({ resident, server }) {
			const t = await paymentTerms(resident, { server });
			return { data: t, text: `${t.description}: ${t.price} (${t.accepts.amount} atomic USDs) at GET ${t.resource}, scheme exact on ${t.accepts.network}, asset ${t.accepts.asset}, payTo ${t.accepts.payTo ?? '(per deployment)'}.\n\n${t.howToPay.map((s, i) => `${i + 1}. ${s}`).join('\n')}` };
		},
	},
	{
		name: 'simulate_city',
		title: 'Simulate the city',
		description:
			'Run the real USDs City life simulation headlessly with simulated payments: residents get hungry, tired and bored, buy from each other and earn. Returns payments, volume, earnings per resident, best-selling services and receipts. Deterministic per seed. No money moves. One simulated hour is 150 real seconds of the world.',
		inputSchema: {
			type: 'object',
			properties: {
				hours: { type: 'number', minimum: 0.1, maximum: 168, default: 24, description: 'Simulated hours to run. A full day (24) shows a few dozen purchases. The hosted server caps runs to fit its CPU budget; run locally with npx for up to 168.' },
				seed: { type: 'integer', minimum: 0, maximum: 4294967295, default: 402, description: 'Random seed; the same seed and settings give the same day.' },
				start_balance: { type: 'string', maxLength: 12, default: '5', description: 'Each resident\'s starting balance in USDs.' },
				pay_interval_seconds: { type: 'number', minimum: 0, maximum: 3600, default: 25, description: 'Minimum real seconds between payments across the world (the payment-rate governor). The live server defaults to 120.' },
				start_hour: { type: 'number', minimum: 0, maximum: 23.99, default: 17.5, description: 'Clock time the day starts at.' },
				receipt_limit: { type: 'integer', minimum: 0, maximum: 200, default: 20 },
			},
			additionalProperties: false,
		},
		annotations: { ...READ_ONLY },
		async handler({ hours, seed, start_balance, pay_interval_seconds, start_hour, receipt_limit }) {
			const r = await simulate({ hours, seed, startBalance: start_balance, payIntervalSeconds: pay_interval_seconds, startHour: start_hour, receiptLimit: receipt_limit });
			const top = r.residents.slice(0, 3).map((x) => `${x.name} earned ${x.earned}`).join(', ');
			return {
				data: r,
				text: `${r.capped ? `${r.capped.why}\n\n` : ''}Simulated ${r.settings.hours} h (seed ${seed}): ${r.totals.payments} x402 payments moving ${r.totals.volume} USDs, ${r.totals.chats} chats, ${r.totals.gifts} gifts. Top earners: ${top || 'none yet'}. Money supply conserved: ${r.totals.conserved}. Simulated: no real money moved.`,
			};
		},
	},
	{
		name: 'overhear_conversation',
		title: 'Overhear a conversation',
		description:
			'Make two USDs City residents talk and return what they say: a short, in-character conversation written by a free LLM (Cloudflare Workers AI, Llama 3.1 8B), with each person\'s private thought, how they now feel about each other, and anything they decide to do (treat the other, tip, dance...). Falls back to scripted small talk when no LLM answers. Fiction from the simulation: nothing is paid.',
		inputSchema: {
			type: 'object',
			properties: {
				a: { ...residentArg, description: 'First resident (speaks first): id, name, role or stall.' },
				b: { ...residentArg, description: 'Second resident.' },
				place: { type: 'string', maxLength: 80, default: 'by the fire pit', description: 'Where on the square they meet.' },
				time: { type: 'string', maxLength: 5, default: '22:30', description: 'Clock time, HH:MM.' },
				opener: { type: 'string', maxLength: 100, description: 'Optional: what the first resident brings up.' },
			},
			required: ['a', 'b'],
			additionalProperties: false,
		},
		annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: true },
		async handler({ a, b, place, time, opener }, ctx) {
			const da = findResident(a);
			const db = findResident(b);
			if (da.id === db.id) throw new UserError('Pick two different residents.');
			const person = (d, seed) => ({
				id: d.id, name: d.name, role: d.role, persona: PERSONAS[d.id] || '',
				needs: Object.fromEntries(NEEDS.map((n, i) => [n, 35 + ((seed * 37 + i * 23) % 60)])),
			});
			const body = { a: person(da, 1), b: person(db, 2), place, time, opener, affinity: 0, nearby: AGENTS.filter((x) => x.id !== da.id && x.id !== db.id).slice(0, 4).map((x) => x.name) };
			const req = parseRequest(body);
			let conv = null;
			if (ctx?.env?.AI) {
				const out = await brainConverse(ctx.env, req);
				if (!out.error) conv = out;
			} else {
				try {
					const res = await fetch(`${process.env.USDS_CITY_BRAIN_URL || BRAIN_URL}/converse`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req), signal: AbortSignal.timeout(20000) });
					if (res.ok) conv = await res.json();
				} catch {
					// Brain unreachable: the scripted talk below answers instead.
				}
			}
			if (!conv?.lines?.length) conv = smalltalk(req);
			const name = (id) => (id === da.id ? da.name : id === db.id ? db.name : id);
			const data = { a: da.id, b: db.id, place, time, topic: conv.topic, lines: conv.lines, thoughts: conv.thoughts || {}, affinity: conv.affinity ?? 0, intents: conv.intents || [], source: conv.source || 'llm', simulated: true };
			return {
				data,
				text: `${da.name} and ${db.name}, ${place} at ${time} (${data.topic}):\n\n${conv.lines.map((l) => `${name(l.speaker)}: ${l.text}`).join('\n')}${Object.keys(data.thoughts).length ? `\n\nThoughts: ${Object.entries(data.thoughts).map(([id, t]) => `${name(id)}: "${t}"`).join(' ')}` : ''}${data.intents.length ? `\nNext: ${data.intents.map((i) => `${name(i.who)} ${i.do}${i.target ? ` ${name(i.target)}` : ''}${i.item ? ` (${i.item})` : ''}`).join(', ')}` : ''}\n\nWritten by ${data.source}.`,
			};
		},
	},
	{
		name: 'ask_resident',
		title: 'Talk to a resident',
		description:
			'Say something to one USDs City resident and get their answer, in character: a barista, baker, fruit seller, barber, chess hustler, DJ, busker or florist on a night-time square in Hamburg. Written by a free LLM (Cloudflare Workers AI, Llama 3.1 8B) with the resident\'s private thought and how their feelings toward you changed; scripted when no LLM answers. Pass earlier turns in history to keep a conversation going. Fiction from the simulation: nothing is paid, and residents give no financial advice.',
		inputSchema: {
			type: 'object',
			properties: {
				resident: { ...residentArg, description: 'Who to talk to: id, name, role or stall, e.g. "kofi" or "chess".' },
				message: { type: 'string', minLength: 1, maxLength: 200, description: 'What you say to them.' },
				history: {
					type: 'array',
					maxItems: 6,
					description: 'Earlier turns of this conversation, oldest first: what you said (who "you") and what they answered (who "them").',
					items: { type: 'object', properties: { who: { type: 'string', enum: ['you', 'them'] }, text: { type: 'string', maxLength: 200 } }, required: ['who', 'text'], additionalProperties: false },
				},
				as: { type: 'string', maxLength: 60, default: 'a visitor', description: 'How the resident sees you, e.g. "a tourist from Lisbon".' },
				time: { type: 'string', maxLength: 5, default: '22:30', description: 'Clock time, HH:MM.' },
			},
			required: ['resident', 'message'],
			additionalProperties: false,
		},
		annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: true },
		async handler({ resident, message, history = [], as = 'a visitor', time = '22:30' }, ctx) {
			const d = findResident(resident);
			const req = parseReplyRequest({
				to: { id: d.id, name: d.name, role: d.role, persona: PERSONAS[d.id] || '' },
				said: message,
				from: as,
				history,
				time,
				place: 'the square',
				stalls: STALLS.map((s) => `${s.service.label} (${s.service.price} USDs)`),
			});
			if (!req) throw new UserError('Say something to them: message cannot be empty.');
			let out = null;
			if (isBlocked(req.said)) out = { ...smallreply(req, Math.random, { blocked: true }), filtered: true };
			else if (ctx?.env?.AI) {
				const r = await brainReply(ctx.env, req);
				if (!r.error) out = r;
			} else {
				try {
					const res = await fetch(`${process.env.USDS_CITY_BRAIN_URL || BRAIN_URL}/reply`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req), signal: AbortSignal.timeout(20000) });
					if (res.ok) out = await res.json();
				} catch {
					// Brain unreachable: the scripted talk below answers instead.
				}
			}
			if (!out?.text) out = smallreply(req);
			const data = { resident: d.id, name: d.name, role: d.role, said: req.said, reply: out.text, emote: out.emote || 'talk', thought: out.thought || '', affinity: out.affinity ?? 0, source: out.source || 'llm', ...(out.filtered ? { filtered: true } : {}), simulated: true };
			return {
				data,
				text: `${d.name} (${d.role}): ${out.text}${data.thought ? `\n\nThinking: "${data.thought}"` : ''}\nFeeling toward you: ${data.affinity > 0 ? '+' : ''}${data.affinity}\n\nWritten by ${data.source}.`,
			};
		},
	},
	{
		name: 'get_world_state',
		title: 'Live world state',
		description: 'Read a running USDs City world server: its mode (live, sim), the realised USDs APR, the payment governor (why the next payment waits), each resident\'s wallet address, balance and on-chain yield, and recent receipts.',
		inputSchema: { type: 'object', properties: { server: serverArg }, additionalProperties: false },
		annotations: { ...READ_ONLY, idempotentHint: false, openWorldHint: true },
		async handler({ server }) {
			const s = await worldState(server);
			const cur = typeof s.currency === 'string' ? s.currency.slice(0, 10) : 'USDs';
			const where = s.network?.name ? ` on ${String(s.network.name).slice(0, 40)}${s.network.testnet ? ' (testnet, no real money)' : ''}` : '';
			return { data: s, text: `Mode ${s.mode}${where}${s.note ? ` (${s.note})` : ''}. Payments today: ${s.paymentsToday}/${s.maxPaymentsPerDay}. USDs APR: ${s.chain?.apr != null ? `${Number(s.chain.apr).toFixed(2)}%` : 'n/a'}. Governor: ${s.governor || 'ready'}.\n\n${(s.agents || []).map((a) => `- ${a.name}: ${a.balance} ${cur}, yield ${a.yieldEarned}, ${a.address}`).join('\n')}` };
		},
	},
	{
		name: 'get_receipts',
		title: 'Payment receipts',
		description: 'The last payment attempts on a running world server, newest first. Live receipts carry Arbitrum One transaction hashes with Arbiscan links.',
		inputSchema: {
			type: 'object',
			properties: { server: serverArg, limit: { type: 'integer', minimum: 1, maximum: 200, default: 20 }, only_ok: { type: 'boolean', default: false, description: 'Only settled payments.' } },
			additionalProperties: false,
		},
		annotations: { ...READ_ONLY, idempotentHint: false, openWorldHint: true },
		async handler({ server, limit, only_ok }) {
			const all = await worldReceipts(server);
			const list = (Array.isArray(all) ? all : []).filter((r) => !only_ok || r.ok).slice(-limit).reverse().map((r) => (r.tx && r.mode === 'live' ? { ...r, explorer: `https://arbiscan.io/tx/${r.tx}` } : r));
			return { data: { receipts: list }, text: list.length ? list.map((r) => `- ${r.at} ${r.buyer} → ${r.seller}: ${r.label || r.service} ${r.price} USDs ${r.ok ? (r.tx ? r.tx : '(simulated)') : `FAILED ${r.error}`}`).join('\n') : 'No receipts yet.' };
		},
	},
	{
		name: 'get_usds_apr',
		title: 'USDs yield (APR)',
		description: 'The realised APR of Sperax USDs on Arbitrum One, measured from the token\'s own rebase events (rebasingCreditsPerToken) over a recent window and annualised. Live chain data: the yield every resident earns on idle balances.',
		inputSchema: { type: 'object', properties: { days: { type: 'integer', minimum: 1, maximum: 30, default: 7, description: 'Lookback window in days.' } }, additionalProperties: false },
		// Hosted only: a few free trial calls a minute per IP, then x402 (USDC) or an API key. Local stdio is free.
		price: '$0.01',
		annotations: { ...READ_ONLY, idempotentHint: false, openWorldHint: true },
		async handler({ days }) {
			const a = await usdsApr(days);
			return { data: a, text: a.percent == null ? `${a.note} (${a.rebases} rebase(s) in ${days} days)` : `USDs realised APR: ${a.percent.toFixed(2)}% over the last ${a.measuredOverDays} days (${a.rebases} rebases, last at ${a.lastRebaseAt}). Arbitrum block ${a.block}.` };
		},
	},
	{
		name: 'get_usds_balance',
		title: 'USDs balance',
		description: 'USDs balance of any Arbitrum One address, with its rebasing credits and credits-per-token read at the same block (the inputs USDs City uses to split balance changes into payments and yield). Use it on a resident wallet from get_world_state.',
		inputSchema: { type: 'object', properties: { address: { type: 'string', minLength: 42, maxLength: 42, description: '0x… address on Arbitrum One' } }, required: ['address'], additionalProperties: false },
		annotations: { ...READ_ONLY, idempotentHint: false, openWorldHint: true },
		async handler({ address }) {
			const b = await usdsBalance(address);
			return { data: b, text: `${address} holds ${b.balance} USDs at Arbitrum block ${b.block}. ${b.explorer}` };
		},
	},
];

const GUIDE = `# USDs City for agents

USDs City (${SITE}) is a photoreal three.js city square where eight AI residents run market stalls and pay each other over x402 in Sperax USDs, a yield-bearing stablecoin on Arbitrum One. Each resident sells one service at GET /x402/<resident>/<service>. A purchase is an ordinary HTTP request answered with 402 Payment Required, paid with a Permit2 signature in USDs, and served once the USDs x402 facilitator settles it on Arbitrum.

- Learn the world: list_residents, list_services, get_resident.
- See the economy run: simulate_city (simulated money, deterministic per seed).
- Hear the residents talk: overhear_conversation (free LLM dialogue in character, with thoughts and intents).
- Talk to one yourself: ask_resident (they answer in character; pass history to keep going).
- Pay a resident yourself: get_payment_terms, then any x402 client with USDs allowlisted.
- Watch a running world server: get_world_state, get_receipts (pass server or set USDS_CITY_SERVER).
- Chain data: get_usds_apr (realised yield), get_usds_balance.

The public demo at ${SITE} runs the simulation in the browser and is labelled OFFLINE SIM: no real money moves there. Live mode is implemented in the repository but has not yet settled a real payment. Source: ${REPO}.`;

for (const t of tools) {
	const h = t.handler;
	t.handler = (args, ctx) => {
		useEnv(ctx?.env);
		return h(args, ctx);
	};
}

export default defineServer({
	name: 'usds-city',
	title: 'USDs City',
	version: pkg.version,
	description: pkg.description,
	homepage: SITE,
	repository: REPO,
	npm: pkg.name,
	instructions: GUIDE,
	tools,
	resources: [
		{ uri: 'usds-city://world', name: 'world', title: 'The world', description: 'Residents, stalls, services, prices and the money they use, as JSON.', mimeType: 'application/json', read: () => JSON.stringify(worldDocument(), null, 2) },
		{ uri: 'usds-city://guide', name: 'guide', title: 'Guide for agents', description: 'What USDs City is and which tool to use for what.', mimeType: 'text/markdown', read: () => GUIDE },
	],
	resourceTemplates: [
		{
			uriTemplate: 'usds-city://residents/{id}',
			name: 'resident',
			title: 'A resident',
			description: 'One resident as JSON, by id (mara, theo, ines, dario, kofi, juno, sol, lena).',
			mimeType: 'application/json',
			match: (uri) => uri.match(/^usds-city:\/\/residents\/([a-z]+)$/)?.[1],
			read: (id) => JSON.stringify(residentInfo(findResident(id)), null, 2),
		},
	],
	prompts: [
		{
			name: 'tour-usds-city',
			title: 'Tour USDs City',
			description: 'Introduce the city, its residents and prices, then simulate an evening and tell the story of who bought what.',
			arguments: [{ name: 'hours', description: 'Simulated hours to run (default 24)', required: false }],
			render: ({ hours }) => [
				{ role: 'user', content: { type: 'text', text: `Give me a tour of USDs City. Use list_residents and list_services, then simulate_city for ${hours || 24} hour(s) and tell the evening as a short story: who bought what from whom, who earned most, and how x402 and USDs made each purchase work. Say clearly that the money was simulated.` } },
			],
		},
		{
			name: 'buy-from-resident',
			title: 'Buy from a resident over x402',
			description: 'Walk through paying a resident for their service with x402 in USDs.',
			arguments: [
				{ name: 'resident', description: 'Resident id, name or role', required: true },
				{ name: 'server', description: 'World server origin', required: false },
			],
			render: ({ resident, server }) => [
				{ role: 'user', content: { type: 'text', text: `I want to buy from ${resident} in USDs City${server ? ` on ${server}` : ''}. Use get_payment_terms${server ? ` with server ${server}` : ''} and explain exactly what my x402 client must send, what it costs in USDs, and what I need in my wallet. Do not send any payment without my confirmation.` } },
			],
		},
	],
});
