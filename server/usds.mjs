/**
 * USDs on Arbitrum One: pricing helpers for x402 and on-chain reads for yield.
 *
 * The asset rules and helpers follow Sperax/USDs-x402-facilitator (Apache-2.0),
 * src/assets.ts. USDs has no EIP-3009, and its EIP-2612 permit() consumes the
 * nonce without granting an allowance, so x402 payments in USDs go through
 * Permit2. The seller omits extra.name / extra.version so x402 clients do not
 * try permit(), and the facilitator sponsors the buyer's one-time
 * approve(Permit2) through the erc20ApprovalGasSponsoring extension.
 *
 * Yield accounting follows nirholas/sperax src/server/services/agentWallet/
 * usdsStatement.ts. A rebasing account's balance is credits / creditsPerToken.
 * Credits change only when USDs moves; creditsPerToken changes only when the
 * vault rebases. Two snapshots therefore split a balance change exactly into
 * payments and yield.
 */
import { formatUnits, getAddress, parseAbiItem, parseUnits } from 'viem';

export const ARBITRUM_ONE = 'eip155:42161';
export const USDS = {
  network: ARBITRUM_ONE,
  address: getAddress('0xD74f5255D557944cf7Dd0E45FF521520002D5748'),
  symbol: 'USDs',
  decimals: 18,
};

/** Decimal amount ("0.05" or "$0.05") to atomic units, exactly. Refuses anything it would have to round. */
export function toAtomic(amount, decimals = USDS.decimals) {
  const cleaned = String(amount).trim().replace(/^\$/, '');
  if (!/^\d+(\.\d+)?$/.test(cleaned)) throw new Error(`Invalid amount "${amount}"`);
  // parseUnits rounds past the token's decimals; a payment amount must be exact.
  if ((cleaned.split('.')[1] ?? '').length > decimals) throw new Error(`Amount "${amount}" has more than ${decimals} decimal places`);
  const atomic = parseUnits(cleaned, decimals);
  if (atomic === 0n) throw new Error(`Amount "${amount}" must be greater than zero`);
  return atomic;
}

export const fromAtomic = (atomic, decimals = USDS.decimals) => formatUnits(BigInt(atomic), decimals);

/** x402 route price in a network's asset (see server/networks.mjs). */
export function priceIn(asset, amount) {
  return { amount: toAtomic(amount, asset.decimals).toString(), asset: getAddress(asset.address), extra: { ...asset.extra } };
}

/** Buyer opt-in for a non-default asset, capped per payment. */
export function spendControlFor(net, maxPerPayment) {
  return { network: net.caip2, asset: getAddress(net.asset.address), maxAmountPerPayment: toAtomic(maxPerPayment, net.asset.decimals).toString() };
}

/** x402 route price in USDs (Permit2, no EIP-712 domain so clients skip permit()). */
export function usdsPrice(amount) {
  return { amount: toAtomic(amount).toString(), asset: USDS.address, extra: { assetTransferMethod: 'permit2' } };
}

/** Buyer opt-in: x402 clients only pay in default assets unless USDs is allowlisted. */
export function usdsSpendControl(maxPerPayment) {
  return { network: USDS.network, asset: USDS.address, maxAmountPerPayment: toAtomic(maxPerPayment).toString() };
}

/** Plain ERC-20 balance, for assets that do not rebase. */
export async function readTokenBalance(client, asset, address) {
  const blockNumber = await client.getBlockNumber();
  const balance = await client.readContract({ abi: USDS_ABI, address: asset.address, functionName: 'balanceOf', args: [address], blockNumber });
  return { blockNumber, balance };
}

export const USDS_ABI = [
  { type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ name: 'a', type: 'address' }], outputs: [{ type: 'uint256' }] },
  {
    type: 'function', name: 'creditsBalanceOf', stateMutability: 'view', inputs: [{ name: 'a', type: 'address' }],
    outputs: [{ name: 'credits', type: 'uint256' }, { name: 'creditsPerToken', type: 'uint256' }],
  },
  { type: 'function', name: 'allowance', stateMutability: 'view', inputs: [{ name: 'o', type: 'address' }, { name: 's', type: 'address' }], outputs: [{ type: 'uint256' }] },
];
const TOTAL_SUPPLY_UPDATED = parseAbiItem('event TotalSupplyUpdated(uint256 totalSupply, uint256 rebasingCredits, uint256 rebasingCreditsPerToken)');
const TRANSFER = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)');

/** (credits, creditsPerToken, balance) for an address, all read at one block. */
export async function readCreditsState(client, address) {
  const blockNumber = await client.getBlockNumber();
  const [[credits, creditsPerToken], balance] = await Promise.all([
    client.readContract({ abi: USDS_ABI, address: USDS.address, functionName: 'creditsBalanceOf', args: [address], blockNumber }),
    client.readContract({ abi: USDS_ABI, address: USDS.address, functionName: 'balanceOf', args: [address], blockNumber }),
  ]);
  return { blockNumber, credits, creditsPerToken, balance };
}

/** USDs moved into an address minus out of it over a block range, from Transfer logs. */
export async function readNetFlow(client, address, fromBlock, toBlock) {
  const [ins, outs] = await Promise.all([
    client.getLogs({ address: USDS.address, event: TRANSFER, args: { to: address }, fromBlock, toBlock }),
    client.getLogs({ address: USDS.address, event: TRANSFER, args: { from: address }, fromBlock, toBlock }),
  ]);
  const sum = (logs) => logs.reduce((s, l) => s + (l.args.value ?? 0n), 0n);
  return sum(ins) - sum(outs);
}

/**
 * Split the balance change between two snapshots into flow and yield. Returns
 * null when both credits and creditsPerToken moved and no flow was supplied.
 * Yield is floored at zero: a transfer into a rebasing account can credit one
 * wei less than the value sent.
 */
export function accountYield(prev, next, netFlow) {
  const delta = next.balance - prev.balance;
  if (next.credits === prev.credits) return { flow: 0n, yield: delta > 0n ? delta : 0n };
  if (next.creditsPerToken === prev.creditsPerToken) return { flow: delta, yield: 0n };
  if (netFlow === undefined) return null;
  const y = delta - netFlow;
  return { flow: netFlow, yield: y > 0n ? y : 0n };
}

/**
 * Realised APR from the token's own rebase events over the lookback window:
 * growth = oldCreditsPerToken / newCreditsPerToken − 1, annualised.
 */
export async function readApr(client, { lookbackBlocks = 2_600_000n, chunk = 500_000n } = {}) {
  const head = await client.getBlockNumber();
  const start = head > lookbackBlocks ? head - lookbackBlocks : 0n;
  const logs = [];
  for (let from = start; from <= head; from += chunk + 1n) {
    const to = from + chunk < head ? from + chunk : head;
    logs.push(...(await client.getLogs({ address: USDS.address, event: TOTAL_SUPPLY_UPDATED, fromBlock: from, toBlock: to })));
  }
  const points = [];
  for (const l of logs) {
    const cpt = l.args.rebasingCreditsPerToken;
    if (cpt === undefined || (points.length && points.at(-1).cpt === cpt)) continue;
    points.push({ block: l.blockNumber, cpt });
  }
  if (points.length < 2) return { percent: null, rebases: points.length, lastRebaseAt: null };
  const [first, last] = [points[0], points.at(-1)];
  const [b0, b1] = await Promise.all([client.getBlock({ blockNumber: first.block }), client.getBlock({ blockNumber: last.block })]);
  const elapsed = Number(b1.timestamp - b0.timestamp);
  const growth = Number(((first.cpt - last.cpt) * 10n ** 18n) / last.cpt) / 1e18;
  return {
    percent: elapsed > 0 ? growth * ((365 * 86400) / elapsed) * 100 : null,
    rebases: points.length,
    lastRebaseAt: Number(b1.timestamp) * 1000,
  };
}
