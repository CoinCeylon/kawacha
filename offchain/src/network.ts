/**
 * One place that knows about networks. UniHack 2026 rules: testnet only
 * (Preview, Preprod or a local devnet, no real funds) — so mainnet is
 * refused unless KAWACHA_ALLOW_MAINNET is set to the exact phrase below,
 * which also acknowledges the contracts are not yet audited.
 */
export type Network = 'preprod' | 'preview' | 'mainnet';

export const MAINNET_ACK = 'I_UNDERSTAND_UNAUDITED_REAL_FUNDS';

export interface NetworkInfo {
  id: 0 | 1;
  blockfrostUrl: string;
  explorer: string;
  label: string;
}

export const NETWORKS: Record<Network, NetworkInfo> = {
  preprod: {
    id: 0,
    blockfrostUrl: 'https://cardano-preprod.blockfrost.io/api/v0',
    explorer: 'https://preprod.cexplorer.io',
    label: 'Cardano Preprod (test ADA, no real value)',
  },
  preview: {
    id: 0,
    blockfrostUrl: 'https://cardano-preview.blockfrost.io/api/v0',
    explorer: 'https://preview.cexplorer.io',
    label: 'Cardano Preview (test ADA, no real value)',
  },
  mainnet: {
    id: 1,
    blockfrostUrl: 'https://cardano-mainnet.blockfrost.io/api/v0',
    explorer: 'https://cexplorer.io',
    label: 'Cardano MAINNET (real money)',
  },
};

export function parseNetwork(raw: string | undefined, env: Record<string, string | undefined> = {}): Network {
  const n = (raw ?? 'preprod').toLowerCase();
  if (n !== 'preprod' && n !== 'preview' && n !== 'mainnet') throw new Error(`unknown network "${raw}" (preprod | preview | mainnet)`);
  if (n === 'mainnet' && env.KAWACHA_ALLOW_MAINNET !== MAINNET_ACK) {
    throw new Error(
      `mainnet is disabled: UniHack 2026 is testnet-only and these contracts are unaudited.\n` +
        `After an audit, set KAWACHA_ALLOW_MAINNET=${MAINNET_ACK} to enable it.`,
    );
  }
  return n;
}

/** Blockfrost project ids are prefixed with their network. */
export function checkBlockfrostKey(network: Network, key: string): void {
  if (!key.startsWith(network)) throw new Error(`BLOCKFROST_KEY is for another network (expected a "${network}…" key)`);
}

export const txLink = (n: Network, hash: string) => `${NETWORKS[n].explorer}/tx/${hash}`;
export const addressLink = (n: Network, addr: string) => `${NETWORKS[n].explorer}/address/${addr}`;
