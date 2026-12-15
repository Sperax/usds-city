// Cloudflare Worker: the USDs City tools as a hosted MCP server (/mcp) and
// REST API (/v1/tools/<name>, /openapi.json) with a free tier, API keys and
// x402 pay-per-call, plus the residents' brain (/brain): free LLMs writing
// what people on the square say to each other. See wrangler.jsonc and
// @nirholas/agent-api-kit.

import { createWorker } from '@nirholas/agent-api-kit';
import server from './definition.mjs';
import { converse, isBlocked, parseReplyRequest, parseRequest, providerOrder, reply } from './brain.mjs';
import { smallreply } from './shared/smalltalk.js';

const CORS = {
	'access-control-allow-origin': '*',
	'access-control-allow-methods': 'GET, POST, OPTIONS',
	'access-control-allow-headers': 'content-type',
};
const json = (body, status = 200, headers = {}) =>
	new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS, ...headers } });

async function brainFetch(request, env) {
	const { pathname } = new URL(request.url);
	if (pathname === '/brain' || pathname === '/brain/') {
		return json({
			name: 'USDs City brain',
			converse: 'POST /brain/converse {a, b, time, place, affinity, nearby, recent, stalls}',
			reply: 'POST /brain/reply {to, said, from, history, time, place, stalls, affinity}',
			providers: providerOrder(env).filter((p) => p === 'workers-ai' ? !!env.AI : p === 'pollinations' || env[`${p.toUpperCase()}_API_KEY`]),
			limit: 'per IP, see BRAIN_LIMITER',
		});
	}
	if (pathname !== '/brain/converse' && pathname !== '/brain/reply') return null;
	if (request.method !== 'POST') return json({ error: 'POST JSON here' }, 405, { allow: 'POST, OPTIONS' });
	const ip = request.headers.get('cf-connecting-ip') || 'unknown';
	if (env.BRAIN_LIMITER) {
		const { success } = await env.BRAIN_LIMITER.limit({ key: ip });
		if (!success) return json({ error: 'Too many conversations from this address; the city talks on its own scripts for a moment.' }, 429, { 'retry-after': '30' });
	}
	let body;
	try {
		const raw = await request.text();
		if (raw.length > 16_000) return json({ error: 'Request too large' }, 413);
		body = JSON.parse(raw);
	} catch {
		return json({ error: 'Body must be JSON' }, 400);
	}

	if (pathname === '/brain/reply') {
		const req = parseReplyRequest(body);
		if (!req) return json({ error: 'Need to (with id and name) and said' }, 400);
		// What the visitor typed is held to the same list as what residents say; it never reaches a model.
		if (isBlocked(req.said)) return json({ ...smallreply(req, Math.random, { blocked: true }), filtered: true });
		const out = await reply(env, req);
		if (out.error) return json({ error: out.error }, 503);
		return json(out);
	}

	const req = parseRequest(body);
	if (!req) return json({ error: 'Need a and b, each with id and name, and different ids' }, 400);
	const out = await converse(env, req);
	if (out.error) return json({ error: out.error }, 503);
	return json(out);
}

// get_world_state and get_receipts read a world server the caller runs; called with no
// server they can only fail, so the hosted API leaves them out (stdio/npm keeps them).
const LOCAL_ONLY = new Set(['get_world_state', 'get_receipts']);
const instructions = server.instructions
	.replace(/^- Watch a running world server:.*$/m, '- Watch a running world server: run the MCP server locally (npx -y @nirholas/usds-city-mcp) for get_world_state and get_receipts.');

export default createWorker({ ...server, instructions, tools: server.tools.filter((t) => !LOCAL_ONLY.has(t.name)), fetch: brainFetch });
