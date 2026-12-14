/**
 * OpenAPI 3.1 description of the world server, served at /openapi.json.
 *
 * The paid x402 routes are listed only in live mode (they exist only then),
 * with their price and network in `x-payment-info`, the field x402 registries
 * such as x402scan read.
 */
import { AGENTS, stallById } from '../shared/world.js';
import { routePath } from './x402.mjs';

const receipt = {
  type: 'object',
  properties: {
    buyer: { type: 'string' },
    buyerName: { type: 'string' },
    visitor: { type: 'boolean' },
    seller: { type: 'string' },
    service: { type: 'string' },
    label: { type: 'string' },
    price: { type: 'string', description: 'Decimal amount in the world currency' },
    mode: { type: 'string', enum: ['sim', 'live'] },
    ok: { type: 'boolean' },
    tx: { type: ['string', 'null'], description: 'Settlement transaction hash (live mode)' },
    network: { type: 'string' },
    error: { type: 'string' },
    ms: { type: 'number' },
    at: { type: 'string', format: 'date-time' },
  },
  required: ['buyer', 'seller', 'service', 'price', 'ok', 'at'],
};

/**
 * @param {{ mode: 'sim' | 'live', net: object, version: string, origin?: string }} opts
 */
export function openApiDocument({ mode, net, version, origin }) {
  const paths = {
    '/health': {
      get: { summary: 'Liveness', operationId: 'health', security: [], responses: { 200: { description: 'Up', content: { 'application/json': { schema: { type: 'object', properties: { ok: { type: 'boolean' }, mode: { type: 'string' } } } } } } } },
    },
    '/api/state': {
      get: {
        summary: 'World state',
        description: 'Mode, network and currency, the payment governor (why the next payment waits), the realised USDs APR, each resident with wallet, balance and on-chain yield, and the last 40 receipts.',
        operationId: 'getState',
        security: [],
        responses: { 200: { description: 'World state', content: { 'application/json': { schema: { type: 'object', properties: { mode: { type: 'string', enum: ['sim', 'live'] }, currency: { type: 'string' }, network: { type: ['object', 'null'] }, note: { type: ['string', 'null'] }, governor: { type: ['string', 'null'] }, paymentsToday: { type: 'integer' }, maxPaymentsPerDay: { type: 'integer' }, payIntervalS: { type: 'number' }, chain: { type: 'object' }, agents: { type: 'array', items: { type: 'object' } }, receipts: { type: 'array', items: receipt } } } } } } },
      },
    },
    '/api/receipts': {
      get: { summary: 'Recent payment attempts', description: 'The last 200 payment attempts, settled or failed.', operationId: 'getReceipts', security: [], responses: { 200: { description: 'Receipts, oldest first', content: { 'application/json': { schema: { type: 'array', items: receipt } } } } } },
    },
  };
  if (mode === 'live') {
    for (const def of AGENTS) {
      const svc = stallById[def.stall].service;
      paths[routePath(def.id, svc.id)] = {
        get: {
          summary: `${svc.label} from ${def.name}`,
          description: `${def.name}, ${def.role}, sells a ${svc.label.toLowerCase()} for ${svc.price} ${net.asset.symbol} over x402. An unpaid request gets 402 with the payment requirements in the PAYMENT-REQUIRED header.`,
          operationId: `buy_${def.id}_${svc.id.replace(/-/g, '_')}`,
          'x-payment-info': { protocol: 'x402', scheme: 'exact', network: net.caip2, asset: net.asset.address, price: svc.price, currency: net.asset.symbol },
          responses: {
            200: { description: 'Served after the payment settled; PAYMENT-RESPONSE carries the settlement', content: { 'application/json': { schema: { type: 'object' } } } },
            402: { description: 'Payment required' },
          },
        },
      };
    }
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'USDs City world server',
      version,
      description: 'A city square where AI residents pay each other over x402. Read-only state endpoints are free; in live mode each resident also sells one service as a paid x402 route.',
      license: { name: 'Apache-2.0', identifier: 'Apache-2.0' },
    },
    externalDocs: { description: 'README', url: 'https://github.com/nirholas/usds-city#api' },
    ...(origin ? { servers: [{ url: origin }] } : {}),
    paths,
  };
}
