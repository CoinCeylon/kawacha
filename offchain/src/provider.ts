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
import { BlockfrostProvider, KoiosProvider, type IEvaluator, type IFetcher, type ISubmitter, type UTxO } from '@meshsdk/core';
import { OfflineEvaluatorScalus } from '@meshsdk/core-cst';
import { NETWORKS, checkBlockfrostKey, type Network } from './network.js';

// Mesh's provider error parser checks `instanceof XMLHttpRequest`, a browser
// global; on Node that throws a ReferenceError and hides the real HTTP error.
const g = globalThis as { XMLHttpRequest?: unknown };
if (typeof g.XMLHttpRequest === 'undefined') g.XMLHttpRequest = class XMLHttpRequestShim {};

export type ProviderName = 'koios' | 'blockfrost';

export interface Provider {
  name: ProviderName;
  /**
   * For transaction building: answers UTxO lookups we already know locally
   * (wallet, collateral, script inputs) and retries network errors. Mesh asks
   * for the WHOLE source transaction of every input; for coins from the
   * faucet's huge batch transaction that request is too heavy for public APIs.
   */
  fetcher: IFetcher;
  /** the provider itself (with retries) — for reading complete transactions */
  raw: IFetcher;
  /** teach the cache UTxOs we already hold */
  remember(utxos: UTxO[]): void;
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
    // Mesh's KoiosProvider has no fetchCostModels. The script-data hash in
    // every Plutus transaction commits to the network's cost models, so take
    // them from the chain rather than Mesh's built-in defaults.
    let cached: number[][] | undefined;
    const sources: [string, () => Promise<unknown>][] = [
      // cardano-cli's protocol-parameters JSON: costModels as integer lists
      ['cli_protocol_params', async () => ((await k.get('cli_protocol_params')) as { costModels?: unknown })?.costModels],
      // Ogmios (the node's own view): plutusCostModels as integer lists
      [
        'ogmios',
        async () => {
          const ax = (k as unknown as { _axiosInstance: { post: (u: string, b: unknown) => Promise<{ data: { result?: { plutusCostModels?: unknown } } }> } })._axiosInstance;
          const { data } = await ax.post('ogmios', { jsonrpc: '2.0', method: 'queryLedgerState/protocolParameters' });
          return data?.result?.plutusCostModels;
        },
      ],
      ['epoch_params', async () => ((await k.get('epoch_params?select=epoch_no,cost_models&order=epoch_no.desc&limit=1')) as { cost_models: unknown }[])?.[0]?.cost_models],
    ];
    (k as unknown as { fetchCostModels: () => Promise<number[][]> }).fetchCostModels = async () => {
      if (cached) return cached;
      const errors: string[] = [];
      for (const [src, get] of sources) {
        try {
          cached = costModelsFromKoios(await get());
          log(`· Plutus cost models from Koios ${src} (V3: ${cached[2]!.length} parameters)`);
          return cached;
        } catch (e) {
          errors.push(`${src}: ${String((e as Error)?.message ?? e).slice(0, 60)}`);
        }
      }
      throw new Error(`no cost models from Koios (${errors.join('; ')})`);
    };
    p = k;
    firstPool = async () => {
      const rows = (await k.get('pool_list?select=pool_id_bech32,pool_status&pool_status=eq.registered&limit=1')) as { pool_id_bech32: string }[];
      if (!rows?.[0]?.pool_id_bech32) throw new Error('could not list pools');
      return rows[0].pool_id_bech32;
    };
  }

  const raw = withRetries(p, log);
  const known = new Map<string, Map<number, UTxO>>();
  const remember = (utxos: UTxO[]) => {
    for (const u of utxos) {
      const m = known.get(u.input.txHash) ?? new Map<number, UTxO>();
      m.set(u.input.outputIndex, u);
      known.set(u.input.txHash, m);
    }
  };
  const cachedFetcher = new Proxy(raw, {
    get(target, prop, recv) {
      if (prop === 'fetchUTxOs') {
        return async (hash: string, index?: number) => {
          const m = known.get(hash);
          if (m && (index === undefined || m.has(index))) return index === undefined ? [...m.values()] : [m.get(index)!];
          const outs = await target.fetchUTxOs(hash, index);
          remember(outs);
          return outs;
        };
      }
      return Reflect.get(target, prop, recv);
    },
  }) as IFetcher;

  const local = new OfflineEvaluatorScalus(cachedFetcher, network === 'mainnet' ? 'mainnet' : network);
  let remoteFailures = 0;
  const evaluator: IEvaluator = {
    async evaluateTx(tx, additionalUtxos, additionalTxs) {
      return withMargin(await evaluate(tx, additionalUtxos, additionalTxs));
    },
  };
  // Mesh measures the scripts, then re-balances inputs/change for the fee; the
  // final tx can cost a hair more than measured (seen on Preprod: 23,053 CPU
  // short on a 2.3e9 council stop). Standard practice: add a safety margin.
  const evaluate: IEvaluator['evaluateTx'] = async (tx, additionalUtxos, additionalTxs) => {
    if (remoteFailures < 2) {
      try {
        const r = await p.evaluateTx(tx, additionalUtxos, additionalTxs);
        remoteFailures = 0;
        return r;
      } catch (e) {
        // A script that really fails must stop here; only network trouble falls back.
        if (isScriptFailure(e)) throw e;
        remoteFailures++;
        log(`· ${name} evaluator unreachable (${errorText(e).slice(0, 60)}); using the local Scalus Plutus VM`);
      }
    }
    return local.evaluateTx(tx, additionalUtxos, additionalTxs);
  };
  return { name, fetcher: cachedFetcher, raw, remember, submitter: p, evaluator, firstPool };
}

/** Retry transient network / rate-limit failures (not 4xx answers about the request itself). */
function withRetries(p: IFetcher, log: (m: string) => void): IFetcher {
  const transient = (e: unknown) => {
    const s = String((e as { status?: number })?.status ?? '') + ' ' + String((e as Error)?.message ?? e);
    return /(^|\D)(429|5\d\d)(\D|$)|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|timeout|Network Error|XMLHttpRequest/i.test(s);
  };
  return new Proxy(p, {
    get(target, prop, recv) {
      const v = Reflect.get(target, prop, recv);
      if (typeof v !== 'function' || !String(prop).startsWith('fetch') && prop !== 'get') return v;
      return async (...args: unknown[]) => {
        for (let attempt = 1; ; attempt++) {
          try {
            return await (v as (...a: unknown[]) => Promise<unknown>).apply(target, args);
          } catch (e) {
            if (attempt >= 4 || !transient(e)) throw e;
            log(`· ${String(prop)}: network hiccup, retry ${attempt}/3`);
            await new Promise((r) => setTimeout(r, 1500 * attempt));
          }
        }
      };
    },
  }) as IFetcher;
}

/**
 * Cost models → [V1, V2, V3] integer lists (the order Mesh expects).
 * Accepts the key styles used by Koios, cardano-cli and Ogmios. Named-parameter
 * maps are refused on purpose: their order is not safe to reconstruct.
 */
export function costModelsFromKoios(raw: unknown): number[][] {
  const obj = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Record<string, unknown> | null;
  const pick = (v: 1 | 2 | 3) => {
    for (const n of [`PlutusV${v}`, `plutus_v${v}`, `plutus:v${v}`, `PlutusScriptV${v}`]) {
      const x = obj?.[n];
      if (Array.isArray(x) && x.length > 0 && x.every((y) => typeof y === 'number')) return x as number[];
    }
    throw new Error(`Plutus V${v} cost model missing or not a list`);
  };
  return [pick(1), pick(2), pick(3)];
}

/** +5% CPU and memory (plus a small constant), capped at the per-tx protocol limits. */
export function withMargin<T extends { budget: { mem: number; steps: number } }>(actions: T[]): T[] {
  const MAX_MEM = 14_000_000;
  const MAX_STEPS = 10_000_000_000;
  return actions.map((a) => ({
    ...a,
    budget: {
      mem: Math.min(MAX_MEM, Math.ceil(a.budget.mem * 1.05) + 10_000),
      steps: Math.min(MAX_STEPS, Math.ceil(a.budget.steps * 1.05) + 1_000_000),
    },
  }));
}

/** Readable text for any error — Mesh's own parser can throw on circular axios errors. */
export function errorText(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === 'string') return e;
  try {
    return JSON.stringify(e);
  } catch {
    return String(e);
  }
}

/** The node / Ogmios evaluated the scripts and at least one said no. */
export function isScriptFailure(e: unknown): boolean {
  return /Some scripts|terminated with error|30(1[0-9])|ScriptFailure|PlutusFailure|evaluation failed/i.test(errorText(e));
}

/** The node refused the transaction itself (as opposed to the network failing). */
export function isLedgerRejection(e: unknown): boolean {
  return /TxSubmitFail|ValidationError|ShelleyTxValidationError|ConwayUtxowFailure|BadInputs|ValueNotConserved|FeeTooSmall/i.test(errorText(e));
}
