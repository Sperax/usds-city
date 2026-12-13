// The residents' brain: free LLMs write what two people in USDs City say to
// each other, and what (if anything) they decide to do about it.
//
// Providers are tried in order until one answers with usable JSON:
//   workers-ai  Cloudflare Workers AI through the AI binding (free daily allocation)
//   groq, cerebras, openrouter, gemini, mistral   free tiers, used only when their key is set
//   pollinations  keyless public endpoint, off unless listed in BRAIN_PROVIDERS
// If none answers, the caller falls back to scripted small talk, so the square
// never goes quiet. Everything the model says is cleaned before it is shown.

const DEFAULT_ORDER = 'workers-ai,groq,cerebras,openrouter,gemini,mistral';

/** OpenAI-compatible free tiers. Model ids can be overridden with <NAME>_MODEL. */
const OPENAI_COMPAT = {
	groq: { url: 'https://api.groq.com/openai/v1/chat/completions', key: 'GROQ_API_KEY', model: 'llama-3.1-8b-instant' },
	cerebras: { url: 'https://api.cerebras.ai/v1/chat/completions', key: 'CEREBRAS_API_KEY', model: 'llama3.1-8b' },
	openrouter: { url: 'https://openrouter.ai/api/v1/chat/completions', key: 'OPENROUTER_API_KEY', model: 'meta-llama/llama-3.3-70b-instruct:free' },
	gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', key: 'GEMINI_API_KEY', model: 'gemini-2.0-flash' },
	mistral: { url: 'https://api.mistral.ai/v1/chat/completions', key: 'MISTRAL_API_KEY', model: 'mistral-small-latest' },
	pollinations: { url: 'https://text.pollinations.ai/openai', key: null, model: 'openai' },
};

const WORKERS_AI_MODEL = '@cf/meta/llama-3.1-8b-instruct-fast';

/** JSON mode schema (Workers AI): keeps small models on the expected shape. */
const CONVERSATION_SCHEMA = {
	type: 'object',
	properties: {
		topic: { type: 'string' },
		lines: {
			type: 'array',
			minItems: 4,
			maxItems: 6,
			items: { type: 'object', properties: { s: { type: 'string', enum: ['A', 'B'] }, t: { type: 'string' }, e: { type: 'string' } }, required: ['s', 't', 'e'] },
		},
		affinity: { type: 'integer' },
		intents: { type: 'array', items: { type: 'object', properties: { who: { type: 'string', enum: ['A', 'B'] }, do: { type: 'string' }, target: { type: 'string' }, item: { type: 'string' } }, required: ['who', 'do'] } },
		thoughts: { type: 'object', properties: { A: { type: 'string' }, B: { type: 'string' } }, required: ['A', 'B'] },
	},
	required: ['topic', 'lines', 'affinity', 'intents', 'thoughts'],
};

export const EMOTES = ['talk', 'laugh', 'nod', 'shrug', 'wave', 'point', 'think', 'cheer', 'facepalm', 'dance', 'phone', 'sigh'];
export const INTENTS = ['none', 'treat', 'tip', 'dance', 'walk-together', 'leave', 'sit', 'fire-pit'];

// ── Prompt ──────────────────────────────────────────────────────

const SYSTEM = `You write dialogue for a living city simulation, like The Sims with real conversations.
The place is a busy night-time square (Hansaplatz, Hamburg) where AI residents run stalls, hang out, flirt, argue, gossip, joke and pay each other small amounts of USDs (a yield-bearing stablecoin) over x402.
Write a short, natural conversation between the two people you are given. They speak like real people: casual, specific, funny or moody, with their own opinions, plans, gossip and feelings. They may talk about anything people talk about on a night out. Refer to what they need, what happened to them recently and the people around them. Never mention being an AI, a simulation, prompts or models.
Keep it PG-13: no slurs, no explicit sexual content, no real-world politics or hate, no real people, no links, no wallet addresses, no financial advice.
Each line sounds like real speech: 6 to 18 words, at most 110 characters. Write 4 to 6 lines, alternating speakers, starting with A: a real back-and-forth where they react to each other. Give each person their own voice.
Then decide what they do next. Intents: none, treat (one buys the other something at a stall), tip (one tips a performer or vendor), dance, walk-together, leave, sit, fire-pit.
Reply with JSON only, no prose:
{"topic":"<3-6 words>","lines":[{"s":"A"|"B","t":"<what they say>","e":"<emote>"}],"affinity":<-10..10>,"intents":[{"who":"A"|"B","do":"<intent>","target":"<person id, optional>","item":"<what, optional>"}],"thoughts":{"A":"<private thought, max 90 chars>","B":"<private thought>"}}
Emotes: ${EMOTES.join(', ')}.`;

const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

function personText(p, label) {
	const needs = p.needs ? Object.entries(p.needs).map(([k, v]) => `${k} ${Math.round(v)}/100`).join(', ') : '';
	return [
		`${label}: ${clip(p.name, 40)} (${clip(p.id, 30)}), ${clip(p.role, 60)}.`,
		p.persona ? `Personality: ${clip(p.persona, 300)}` : '',
		p.mood ? `Mood: ${clip(p.mood, 60)}.` : '',
		needs ? `Needs (low is bad): ${needs}.` : '',
		p.balance != null ? `Has ${Number(p.balance).toFixed(2)} USDs.` : '',
		p.doing ? `Was just: ${clip(p.doing, 100)}.` : '',
		Array.isArray(p.memories) && p.memories.length ? `Recent memories: ${p.memories.slice(-5).map((m) => clip(m, 120)).join(' | ')}` : '',
	].filter(Boolean).join('\n');
}

export function buildPrompt(req) {
	const rel = Number(req.affinity ?? 0);
	const relText = rel > 40 ? 'close friends' : rel > 12 ? 'friendly' : rel < -25 ? 'they do not get on' : rel < -5 ? 'a bit tense' : 'acquaintances';
	const around = Array.isArray(req.nearby) && req.nearby.length ? `Around them: ${req.nearby.slice(0, 8).map((n) => clip(n, 60)).join(', ')}.` : '';
	const happening = Array.isArray(req.recent) && req.recent.length ? `Happening on the square: ${req.recent.slice(-5).map((n) => clip(n, 100)).join(' | ')}` : '';
	const stalls = Array.isArray(req.stalls) && req.stalls.length ? `Stalls open: ${req.stalls.slice(0, 12).map((n) => clip(n, 60)).join(', ')}.` : '';
	return [
		`Time: ${clip(req.time || '', 10)} at night. Place: ${clip(req.place || 'the square', 80)}.`,
		personText(req.a, 'A'),
		personText(req.b, 'B'),
		`Relationship: ${relText} (${rel}).`,
		around, happening, stalls,
		req.opener ? `A opens with something about: ${clip(req.opener, 100)}.` : '',
	].filter(Boolean).join('\n');
}

// ── Output cleaning ─────────────────────────────────────────────

// Words a public page should never show; the model is told the same, this is the backstop.
// Whole words with their plural or verb endings only, so the square's ordinary vocabulary
// (spicy, cocktail, grape, Dickens) is never mistaken for a slur.
const BLOCK = new RegExp(
	`\\b(?:${[
		'n[i1]gg(?:a|ah|er|uh)[sz]?',
		'f[a@]gg?[o0]?t?s?',
		'r[e3]t[a@]rd(?:s|ed)?',
		'k[i1]kes?',
		'sp[i1]cs?',
		'ch[i1]nks?',
		'tr[a@]nn(?:y|ies)',
		'c[u*]nts?',
		'wh[o0]res?',
		'sl[u*]ts?(?:ty)?',
		'rap(?:e|es|ed|ing|ist|ists)',
		'nazis?',
		'hitler',
		'porn\\w*',
		'nudes?',
		'nudity',
		'blowjobs?',
		'dicks?',
		'cocks?',
		'puss(?:y|ies)',
	].join('|')})\\b`,
	'i',
);
const URL = /\b(https?:\/\/|www\.)\S+/gi;
const ADDR = /\b0x[a-f0-9]{8,}\b/gi;

export function cleanLine(text) {
	let t = clip(text, 140).replace(URL, '').replace(ADDR, '').replace(/[<>]/g, '').replace(/\s{2,}/g, ' ').trim();
	t = t.replace(/^["'“]|["'”]$/g, '').trim();
	if (!t || BLOCK.test(t)) return null;
	return t.length > 110 ? `${t.slice(0, 107).replace(/\s+\S*$/, '')}…` : t;
}

/** Parse and validate a model's reply into the public conversation shape. */
export function parseConversation(raw, req) {
	if (!raw) return null;
	let obj = raw;
	if (typeof raw === 'string') {
		const start = raw.indexOf('{');
		const end = raw.lastIndexOf('}');
		if (start < 0 || end <= start) return null;
		try {
			obj = JSON.parse(raw.slice(start, end + 1));
		} catch {
			return null;
		}
	}
	const ids = { A: req.a.id, B: req.b.id };
	const lines = [];
	for (const l of Array.isArray(obj.lines) ? obj.lines : []) {
		const who = String(l.s ?? l.speaker ?? '').toUpperCase();
		const speaker = ids[who] || (who === String(req.a.id).toUpperCase() ? req.a.id : who === String(req.b.id).toUpperCase() ? req.b.id : null);
		const text = cleanLine(l.t ?? l.text);
		if (!speaker || !text) continue;
		const e = String(l.e ?? l.emote ?? 'talk').toLowerCase();
		lines.push({ speaker, text, emote: EMOTES.includes(e) ? e : 'talk' });
		if (lines.length >= 6) break;
	}
	if (lines.length < 2) return null;
	const intents = [];
	for (const i of Array.isArray(obj.intents) ? obj.intents : []) {
		const who = ids[String(i.who ?? '').toUpperCase()];
		const d = String(i.do ?? i.type ?? '').toLowerCase();
		if (!who || !INTENTS.includes(d) || d === 'none') continue;
		const other = who === req.a.id ? req.b.id : req.a.id;
		const known = [req.a.id, req.b.id].find((id) => id.toLowerCase() === String(i.target ?? '').toLowerCase());
		// treat and walk-together are about the other person unless a known id says otherwise.
		const target = known && known !== who ? known : d === 'treat' || d === 'walk-together' ? other : null;
		const rawItem = clip(i.item || (!known && i.target ? i.target : ''), 40);
		const item = rawItem.length > 2 && !/^(a|b|none|null|n\/a)$/i.test(rawItem) ? rawItem : '';
		intents.push({ who, do: d, ...(target ? { target } : {}), ...(item ? { item } : {}) });
		if (intents.length >= 2) break;
	}
	const thoughts = {};
	for (const k of ['A', 'B']) {
		const t = cleanLine(obj.thoughts?.[k]);
		if (t) thoughts[ids[k]] = t.slice(0, 90);
	}
	const aff = Math.max(-10, Math.min(10, Math.round(Number(obj.affinity) || 0)));
	return { topic: cleanLine(obj.topic)?.slice(0, 40) || 'small talk', lines, affinity: aff, intents, thoughts };
}

// ── Providers ───────────────────────────────────────────────────

async function workersAi(env, system, user) {
	if (!env.AI) throw new Error('no AI binding');
	const model = env.BRAIN_WORKERS_AI_MODEL || WORKERS_AI_MODEL;
	// AI.run takes no abort signal, so race it against the same timeout the HTTP providers use.
	let timer;
	const timeout = new Promise((_, reject) => {
		timer = setTimeout(() => reject(new Error('workers-ai timed out')), Number(env.BRAIN_TIMEOUT_MS || 12000));
	});
	const out = await Promise.race([
		env.AI.run(model, {
			messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
			max_tokens: 700,
			temperature: 0.95,
			response_format: { type: 'json_schema', json_schema: CONVERSATION_SCHEMA },
		}),
		timeout,
	]).finally(() => clearTimeout(timer));
	const text = typeof out?.response === 'string' ? out.response : out?.response ? JSON.stringify(out.response) : out?.choices?.[0]?.message?.content;
	return { text, model };
}

async function openaiCompat(name, env, system, user) {
	const p = OPENAI_COMPAT[name];
	const key = p.key ? env[p.key] : null;
	if (p.key && !key) throw new Error(`no ${p.key}`);
	const model = env[`${name.toUpperCase()}_MODEL`] || p.model;
	const res = await fetch(p.url, {
		method: 'POST',
		headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
		body: JSON.stringify({ model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_tokens: 700, temperature: 0.95 }),
		signal: AbortSignal.timeout(Number(env.BRAIN_TIMEOUT_MS || 12000)),
	});
	if (!res.ok) throw new Error(`${name} HTTP ${res.status}`);
	const j = await res.json();
	return { text: j.choices?.[0]?.message?.content, model };
}

export function providerOrder(env) {
	return String(env.BRAIN_PROVIDERS || DEFAULT_ORDER).split(',').map((s) => s.trim()).filter((n) => n === 'workers-ai' || OPENAI_COMPAT[n]);
}

/** Write one conversation. Returns { error, tried } when every provider failed or gave an unusable reply. */
export async function converse(env, req) {
	const user = buildPrompt(req);
	const tried = [];
	for (const name of providerOrder(env)) {
		try {
			const { text, model } = name === 'workers-ai' ? await workersAi(env, SYSTEM, user) : await openaiCompat(name, env, SYSTEM, user);
			const conv = parseConversation(text, req);
			if (conv) return { ...conv, source: `${name}:${model}` };
			tried.push(`${name}: unusable reply`);
		} catch (e) {
			tried.push(`${name}: ${e?.message || e}`);
		}
	}
	return { error: 'no provider answered', tried };
}

// ── Request validation ──────────────────────────────────────────

function person(p) {
	if (!p || typeof p !== 'object') return null;
	if (typeof p.id !== 'string' || typeof p.name !== 'string') return null;
	return {
		id: clip(p.id, 30),
		name: clip(p.name, 40),
		role: clip(p.role || 'passer-by', 60),
		persona: clip(p.persona || '', 300),
		mood: clip(p.mood || '', 60),
		doing: clip(p.doing || '', 100),
		balance: Number.isFinite(Number(p.balance)) ? Number(p.balance) : null,
		needs: p.needs && typeof p.needs === 'object' ? Object.fromEntries(Object.entries(p.needs).slice(0, 8).map(([k, v]) => [clip(k, 12), Number(v) || 0])) : null,
		memories: Array.isArray(p.memories) ? p.memories.slice(-5).map((m) => clip(m, 120)) : [],
	};
}

export function parseRequest(body) {
	const a = person(body?.a);
	const b = person(body?.b);
	if (!a || !b || a.id === b.id) return null;
	const list = (v, n, m) => (Array.isArray(v) ? v.slice(0, n).map((x) => clip(x, m)) : []);
	return {
		a,
		b,
		time: clip(body.time, 10),
		place: clip(body.place, 80),
		affinity: Math.max(-100, Math.min(100, Number(body.affinity) || 0)),
		nearby: list(body.nearby, 8, 60),
		recent: list(body.recent, 5, 100),
		stalls: list(body.stalls, 12, 60),
		opener: clip(body.opener || '', 100),
	};
}
