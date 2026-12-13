// Cloudflare Worker: the USDs City tools as a hosted MCP server (/mcp) and
// REST API (/v1/tools/<name>, /openapi.json) with a free tier, API keys and
// x402 pay-per-call. See wrangler.jsonc and @nirholas/agent-api-kit.

import { createWorker } from '@nirholas/agent-api-kit';
import server from './definition.mjs';

export default createWorker(server);
