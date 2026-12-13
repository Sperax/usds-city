#!/usr/bin/env node
// USDs City MCP server over stdio: the residents, prices and x402 terms of
// USDs City, a headless run of its life simulation, world-server reads and
// live USDs yield from Arbitrum One. No API key; local tools are free.
//
//   npx -y @nirholas/usds-city-mcp        (any MCP client, stdio)
//   node mcp/server.mjs                   (from a clone)
//
// Hosted: https://usds-city.nirholas.workers.dev/mcp

import { serveStdio } from '@nirholas/agent-api-kit/stdio';
import server from './definition.mjs';

serveStdio(server);
