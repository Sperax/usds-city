/**
 * Real x402 between residents.
 *
 * Every resident sells one service at GET /x402/<agent>/<service>, protected by
 * the x402 payment middleware and paying out to that resident's own Arbitrum
 * address. Every resident also has an x402 buyer client signing with its own
 * key. A purchase in the simulation is an ordinary HTTP request from the buyer's
 * client to the seller's route: 402 → Permit2 signature → retry → the
 * facilitator verifies and settles on Arbitrum → 200 with the settlement
 * receipt. Nothing is faked on the live path.
 */
import { x402Client, x402HTTPClient } from '@x402/core/client';
import { HTTPFacilitatorClient, x402ResourceServer } from '@x402/core/server';
import { toClientEvmSigner } from '@x402/evm';
import { ExactEvmScheme as ExactClient } from '@x402/evm/exact/client';
import { ExactEvmScheme as ExactServer } from '@x402/evm/exact/server';
import { declareErc20ApprovalGasSponsoringExtension } from '@x402/extensions';
import { wrapFetchWithPayment } from '@x402/fetch';
import { paymentMiddleware } from '@x402/hono';
import { AGENTS, stallById } from '../shared/world.js';
import { NETWORKS } from './networks.mjs';
import { priceIn, spendControlFor } from './usds.mjs';

export const routePath = (agentId, serviceId) => `/x402/${agentId}/${serviceId}`;

/** Mount every resident's paid route on the Hono app. */
export function mountSellers(app, { facilitatorUrl, wallets, net = NETWORKS.arbitrum }) {
  const resourceServer = new x402ResourceServer(new HTTPFacilitatorClient({ url: facilitatorUrl })).register(
    net.caip2,
    new ExactServer(),
  );
  const routes = {};
  for (const def of AGENTS) {
    const svc = stallById[def.stall].service;
    routes[`GET ${routePath(def.id, svc.id)}`] = {
      accepts: { scheme: 'exact', network: net.caip2, payTo: wallets[def.id].address, price: priceIn(net.asset, svc.price) },
      description: `${svc.label} from ${def.name}, ${def.role} in USDs City`,
      mimeType: 'application/json',
      // Permit2 assets need a one-time approval; the facilitator sponsors its gas.
      extensions: net.asset.sponsoredApproval ? { ...declareErc20ApprovalGasSponsoringExtension() } : {},
    };
  }
  app.use('/x402/*', paymentMiddleware(routes, resourceServer));
  for (const def of AGENTS) {
    const svc = stallById[def.stall].service;
    app.get(routePath(def.id, svc.id), (c) =>
      c.json({ served: svc.label, by: def.name, role: def.role, price: `${svc.price} ${net.asset.symbol}`, network: net.caip2, at: new Date().toISOString() }),
    );
  }
}

/** One x402 buyer per resident, each signing with its own key. */
export function makeBuyers({ wallets, publicClient, rpcUrl, maxPerPayment, net = NETWORKS.arbitrum }) {
  const buyers = {};
  for (const def of AGENTS) {
    const account = wallets[def.id].account;
    const client = new x402Client()
      .register(net.caip2, new ExactClient(toClientEvmSigner(account, publicClient), { rpcUrl }))
      .setSpendControls({ allowedAssets: [spendControlFor(net, maxPerPayment)] });
    buyers[def.id] = { client, fetch: wrapFetchWithPayment(fetch, client), http: new x402HTTPClient(client) };
  }
  return buyers;
}

/** Make the buyer pay the seller for their service; resolves with the settlement. */
export async function payOverX402({ buyers, origin, buyerId, sellerId, serviceId, timeoutMs = 90_000 }) {
  const buyer = buyers[buyerId];
  const res = await buyer.fetch(`${origin}${routePath(sellerId, serviceId)}?buyer=${buyerId}`, {
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${body.slice(0, 160)}`);
  const settle = buyer.http.getPaymentSettleResponse((name) => res.headers.get(name));
  if (!settle?.success || !settle.transaction) throw new Error(`settlement missing: ${JSON.stringify(settle).slice(0, 160)}`);
  return { tx: settle.transaction, network: settle.network, payer: settle.payer };
}
