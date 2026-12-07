/**
 * Chain data provider. Blockfrost closed new registrations (API ends
 * 30 Dec 2026 on Preprod), so the default is **Koios**: community-run,
 * free, and its public tier needs NO key. Blockfrost still works for
 * existing accounts.
 *
 *   KAWACHA_PROVIDER = koios (default) | blockfrost
 *   KOIOS_TOKEN      = optional free token from koios.rest (higher limits)
 *   BLOCKFROST_PROJECT_ID = only for KAWACHA_PROVIDER=blockfrost
 *
 * Script evaluation: the provider's node (Koios → Ogmios) first; if that
 * endpoint is unavailable, Kawacha's local Scalus Plutus VM evaluates the
 * transaction instead (the same evaluator the CI emulator uses).
 */
import { BlockfrostProvider, KoiosProvider, type IEvaluator, type IFetcher, type ISubmitter } from '@meshsdk/core';
import { OfflineEvaluatorScalus } from '@meshsdk/core-cst';
import { NETWORKS, checkBlockfrostKey, type Network } from './network.js';

export type ProviderName = 'koios' | 'blockfrost';

export interface Provider {
  name: ProviderName;
  fetcher: IFetcher;
  submitter: ISubmitter;
  evaluator: IEvaluator;
  /** a registered stake pool id (bech32) */
  firstPool(): Promise<string>;
}

type Env = Record<string, string | undefined>;

export function makeProvider(network: Network, env: Env = process.env, log: (m: string) => void = () => {}): Provider {
  const name: ProviderName = (env.KAWACHA_PROVIDER?.toLowerCase() as ProviderName) || (env.BLOCKFROST_PROJECT_ID && !env.KAWACHA_PROVIDER ? 'blockfrost' : 'koios');
  if (name !== 'koios' && name !== 'blockfrost') throw new Error(`KAWACHA_PROVIDER must be koios or blockfrost, not "${name}"`);

  let p: BlockfrostProvider | KoiosProvider;
  let firstPool: () => Promise<string>;
  if (name === 'blockfrost') {
    const key = env.BLOCKFROST_PROJECT_ID;
    if (!key) throw new Error('KAWACHA_PROVIDER=blockfrost needs BLOCKFROST_PROJECT_ID (or remove it to use Koios, no key needed)');
    checkBlockfrostKey(network, key);
    const bf = new BlockfrostProvider(key);
    p = bf;
    firstPool = async () => {
      const r = await fetch(`${NETWORKS[network].blockfrostUrl}/pools?count=1&order=desc`, { headers: { project_id: key } });
      const pools = (await r.json()) as string[];
      if (!Array.isArray(pools) || !pools[0]) throw new Error('could not list pools');
      return pools[0];
    };
  } else {
    const koiosNet = network === 'mainnet' ? 'api' : network;
    const k = env.KOIOS_TOKEN ? new KoiosProvider(koiosNet, env.KOIOS_TOKEN) : new KoiosProvider(koiosNet as 'preprod');
    p = k;
    firstPool = async () => {
      const rows = (await k.get('pool_list?select=pool_id_bech32,pool_status&pool_status=eq.registered&limit=1')) as { pool_id_bech32: string }[];
      if (!rows?.[0]?.pool_id_bech32) throw new Error('could not list pools');
      return rows[0].pool_id_bech32;
    };
  }

  const local = new OfflineEvaluatorScalus(p, network === 'mainnet' ? 'mainnet' : network);
  let remoteWorks: boolean | undefined;
  const evaluator: IEvaluator = {
    async evaluateTx(tx, additionalUtxos, additionalTxs) {
      if (remoteWorks !== false) {
        try {
          const r = await p.evaluateTx(tx, additionalUtxos, additionalTxs);
          remoteWorks = true;
          return r;
        } catch (e) {
          if (remoteWorks === true) throw e; // the node works, so this is a genuine script failure
          remoteWorks = false;
          log(`· ${name} evaluator unavailable (${String((e as Error)?.message ?? e).slice(0, 80)}); using the local Scalus Plutus VM`);
        }
      }
      return local.evaluateTx(tx, additionalUtxos, additionalTxs);
    },
  };
  return { name, fetcher: p, submitter: p, evaluator, firstPool };
}
