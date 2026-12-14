/**
 * Networks the world server can settle on in live mode.
 *
 * `arbitrum` is the real thing: Sperax USDs on Arbitrum One, through Permit2.
 * `arbitrum-sepolia` is for proving the whole buyer → facilitator → chain path
 * without real money. USDs has no testnet deployment, so it uses Circle's test
 * USDC (EIP-3009), which the USDs x402 facilitator also settles. Asset details
 * follow the facilitator's src/assets.ts.
 */
import { arbitrum, arbitrumSepolia } from 'viem/chains';

export const NETWORKS = {
  arbitrum: {
    id: 'arbitrum',
    name: 'Arbitrum One',
    caip2: 'eip155:42161',
    chain: arbitrum,
    testnet: false,
    rpc: 'https://arb1.arbitrum.io/rpc',
    explorer: 'https://arbiscan.io',
    asset: {
      symbol: 'USDs',
      address: '0xD74f5255D557944cf7Dd0E45FF521520002D5748',
      decimals: 18,
      // USDs permit() grants no allowance: no EIP-712 domain, so clients use
      // Permit2 with sponsored approval instead.
      extra: { assetTransferMethod: 'permit2' },
      rebasing: true,
      sponsoredApproval: true,
    },
  },
  'arbitrum-sepolia': {
    id: 'arbitrum-sepolia',
    name: 'Arbitrum Sepolia (testnet)',
    caip2: 'eip155:421614',
    chain: arbitrumSepolia,
    testnet: true,
    rpc: 'https://sepolia-rollup.arbitrum.io/rpc',
    explorer: 'https://sepolia.arbiscan.io',
    asset: {
      symbol: 'USDC',
      address: '0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d',
      decimals: 6,
      // EIP-3009 transferWithAuthorization: the EIP-712 domain read from the contract.
      extra: { name: 'USD Coin', version: '2' },
      rebasing: false,
      sponsoredApproval: false,
    },
  },
};

/** Explorers a receipt or wallet link may point at; anything else is not linked. */
export const EXPLORERS = Object.values(NETWORKS).map((n) => n.explorer);
