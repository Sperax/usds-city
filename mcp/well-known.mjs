#!/usr/bin/env node
// Write the site's static MCP server card from the server definition, so
// https://usds-city.pages.dev/.well-known/mcp/server-card.json matches the
// hosted server. Run after changing tools: node mcp/well-known.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { serverCard } from '@nirholas/agent-api-kit';
import def from './definition.mjs';

const HOSTED = 'https://usds-city.nirholas.workers.dev';
const out = new URL('../public/.well-known/mcp/', import.meta.url);
mkdirSync(out, { recursive: true });
writeFileSync(new URL('server-card.json', out), `${JSON.stringify(serverCard(def, HOSTED), null, 2)}\n`);
console.log('wrote public/.well-known/mcp/server-card.json');
