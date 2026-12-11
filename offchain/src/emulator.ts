/**
 * A tiny local Cardano emulator ("local devnet", allowed by the UniHack rules)
 * for end-to-end tests without Blockfrost:
 *
 *  - UTxOs live in Mesh's OfflineFetcher;
 *  - every transaction is built by the SAME builders used on Preprod;
 *  - every Plutus script in it is executed by Scalus (a full Plutus V3 VM)
 *    via Mesh's OfflineEvaluatorScalus — the budget it reports is real;
 *  - submit() checks inputs exist and are unspent, then moves the ledger on.
 *
 * Signatures are not checked here (wallet keys are), and fees use the default
 * protocol parameters. Everything else — datums, redeemers, validity ranges,
 * minting, certificates, withdrawals — goes through the on-chain code.
 */
import { OfflineFetcher } from '@meshsdk/provider';
import { OfflineEvaluatorScalus, deserializeTx } from '@meshsdk/core-cst';
import { DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST, type IEvaluator, type IFetcher, type UTxO, type Asset } from '@meshsdk/core';

/** Preprod / mainnet protocol parameter. */
export const COINS_PER_UTXO_BYTE = 4310n;

export class Emulator {
  readonly fetcher = new OfflineFetcher('preprod');
  readonly evaluator: IEvaluator;
  private utxos = new Map<string, UTxO>();
  readonly log: { label: string; hash: string; size: number; budgets: { tag: string; cpu: number; mem: number }[] }[] = [];

  constructor() {
    // OfflineFetcher has no cost models; use Mesh's defaults (same as Scalus).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (this.fetcher as any).fetchCostModels = async () => [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST];
    this.evaluator = new OfflineEvaluatorScalus(this.fetcher as unknown as IFetcher, 'preprod');
  }

  private key = (h: string, i: number) => `${h}#${i}`;

  private sync() {
    // OfflineFetcher has no remove: rebuild it from our map.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const f = this.fetcher as any;
    f.utxos = {};
    this.fetcher.addUTxOs([...this.utxos.values()]);
  }

  /** Give an address some value out of thin air (a faucet). */
  fund(address: string, amount: Asset[], tag = 'faucet'): UTxO {
    void tag;
    const txHash = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const u: UTxO = { input: { txHash, outputIndex: 0 }, output: { address, amount } };
    this.utxos.set(this.key(txHash, 0), u);
    this.sync();
    return u;
  }

  utxosAll(): UTxO[] {
    return [...this.utxos.values()];
  }

  utxosAt(address: string): UTxO[] {
    return [...this.utxos.values()].filter((u) => u.output.address === address);
  }

  find(pred: (u: UTxO) => boolean): UTxO | undefined {
    return [...this.utxos.values()].find(pred);
  }

  /** Evaluate every script (again, independently of the builder) and apply the tx. */
  async submit(txHex: string, label: string): Promise<string> {
    const budgets = (await this.evaluator.evaluateTx(txHex)).map((a) => ({ tag: String(a.tag), cpu: a.budget.steps, mem: a.budget.mem }));
    const tx = deserializeTx(txHex);
    const body = tx.body();
    const hash = String(tx.getId());
    for (const i of body.inputs().values()) {
      const k = this.key(String(i.transactionId()), Number(i.index()));
      if (!this.utxos.has(k)) throw new Error(`${label}: input ${k} missing or already spent`);
    }
    for (const i of body.inputs().values()) this.utxos.delete(this.key(String(i.transactionId()), Number(i.index())));
    // Ledger rule (Babbage+): every output must hold at least
    // (160 + serialized size) × coinsPerUTxOByte lovelace.
    body.outputs().forEach((o, idx) => {
      const minAda = BigInt(160 + o.toCbor().length / 2) * COINS_PER_UTXO_BYTE;
      if (o.toCore().value.coins < minAda) {
        throw new Error(`${label}: output ${idx} holds ${o.toCore().value.coins} lovelace, below the ledger minimum ${minAda} (BabbageOutputTooSmallUTxO)`);
      }
    });
    body.outputs().forEach((o, idx) => {
      const out = o.toCore();
      const amount: Asset[] = [{ unit: 'lovelace', quantity: out.value.coins.toString() }];
      for (const [unit, q] of out.value.assets ?? new Map()) amount.push({ unit: String(unit), quantity: q.toString() });
      const datum = o.datum();
      const inline = datum?.asInlineData();
      const refScript = o.scriptRef();
      this.utxos.set(this.key(hash, idx), {
        input: { txHash: hash, outputIndex: idx },
        output: {
          address: o.address().toBech32(),
          amount,
          plutusData: inline ? inline.toCbor() : undefined,
          scriptRef: refScript ? refScript.toCbor() : undefined,
        },
      });
    });
    this.sync();
    this.log.push({ label, hash, size: txHex.length / 2, budgets });
    return hash;
  }
}
