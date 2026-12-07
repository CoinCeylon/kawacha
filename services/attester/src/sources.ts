/**
 * Where an attester learns that a Midnight eligibility record exists, and
 * where it reads a vault's beneficiary tag.
 *
 * v2 (rotating pseudonyms): the public record is H(tag, period, nym). The
 * student privately hands the attester this month's `nym`; the attester
 * reads the vault's `tag` from CARDANO (never from the claimant, who could
 * lie) and checks the record is in the Midnight `eligibility` set. Outsiders
 * cannot compute records, and months cannot be linked to each other.
 */
import { readFileSync, existsSync } from 'node:fs';
import { pureCircuits, ledger } from '@kawacha/midnight/managed/kawacha_eligibility/contract/index.js';
import { fromHex, toHex } from '@kawacha/core';
import { vaultDatumFromJson } from '@kawacha/offchain';
import { deserializeDatum } from '@meshsdk/core';

export function recordFor(tag: string, period: bigint, nym: string): string {
  return toHex(pureCircuits.eligibilityRecord(fromHex(tag), period, fromHex(nym)));
}

export interface EligibilitySource {
  hasRecord(record: string): Promise<boolean>;
}

export interface VaultInfo {
  vaultId: string;
  tag: string;
}

export interface VaultSource {
  /** `ref` is "txHash#index" of the vault UTxO */
  lookup(ref: string): Promise<VaultInfo>;
}

export class FileSource implements EligibilitySource {
  constructor(private path: string) {}
  async hasRecord(record: string): Promise<boolean> {
    if (!existsSync(this.path)) return false;
    return (JSON.parse(readFileSync(this.path, 'utf8')) as string[]).includes(record);
  }
}

/** Reads the contract's public state from a Midnight indexer (/api/v4/graphql). */
export class IndexerSource implements EligibilitySource {
  constructor(private indexerUrl: string, private contractAddress: string) {}
  async hasRecord(record: string): Promise<boolean> {
    const query = `query ($address: HexEncoded!) { contractAction(address: $address) { state } }`;
    const res = await fetch(this.indexerUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query, variables: { address: this.contractAddress } }),
    });
    if (!res.ok) throw new Error(`indexer HTTP ${res.status}`);
    const body = (await res.json()) as { data?: { contractAction?: { state?: string } } };
    const stateHex = body.data?.contractAction?.state;
    if (!stateHex) return false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rt = (await import('@midnight-ntwrk/compact-runtime')) as any;
    const state = rt.ContractState.deserialize(fromHex(stateHex));
    return ledger(state.data).eligibility.member(fromHex(record));
  }
}

/** Static vault → tag map (local demo and tests). */
export class StaticVaults implements VaultSource {
  constructor(private map: Record<string, VaultInfo>) {}
  async lookup(ref: string): Promise<VaultInfo> {
    const v = this.map[ref];
    if (!v) throw new Error('unknown vault');
    return v;
  }
}

/**
 * Reads the vault datum straight from Cardano via Blockfrost and checks the
 * UTxO really sits at the Kawacha vault script.
 */
/**
 * Reads the vault UTxO from Cardano through any Mesh fetcher (Koios by
 * default — no key — or Blockfrost), checks it really sits at the Kawacha
 * vault script, and returns the tag from ITS datum (never from the claimant).
 */
export class ChainVaults implements VaultSource {
  constructor(
    private fetcher: Pick<import('@meshsdk/core').IFetcher, 'fetchUTxOs'>,
    private vaultHash: string,
  ) {}
  async lookup(ref: string): Promise<VaultInfo> {
    const [hash, idx] = ref.split('#');
    if (!hash || !/^[0-9a-f]{64}$/.test(hash)) throw new Error('bad vault ref');
    const out = (await this.fetcher.fetchUTxOs(hash, Number(idx ?? 0)))[0];
    if (!out?.output.plutusData) throw new Error('vault output not found');
    const { deserializeAddress } = await import('@meshsdk/core');
    if (deserializeAddress(out.output.address).scriptHash !== this.vaultHash) throw new Error('not a Kawacha vault');
    const d = vaultDatumFromJson(deserializeDatum(out.output.plutusData));
    return { vaultId: d.vaultId, tag: d.beneficiaryTag };
  }
}

/** @deprecated Blockfrost closed new registrations; use ChainVaults. Kept for existing accounts. */
export class BlockfrostVaults implements VaultSource {
  constructor(
    private projectId: string,
    private vaultHash: string,
    private base = 'https://cardano-preprod.blockfrost.io/api/v0',
    private fetchFn: typeof fetch = fetch,
  ) {}
  async lookup(ref: string): Promise<VaultInfo> {
    const [hash, idx] = ref.split('#');
    if (!hash || !/^[0-9a-f]{64}$/.test(hash)) throw new Error('bad vault ref');
    const res = await this.fetchFn(`${this.base}/txs/${hash}/utxos`, { headers: { project_id: this.projectId } });
    if (!res.ok) throw new Error(`blockfrost HTTP ${res.status}`);
    const body = (await res.json()) as { outputs: { output_index: number; address: string; inline_datum: string | null }[] };
    const out = body.outputs.find((o) => o.output_index === Number(idx ?? 0));
    if (!out?.inline_datum) throw new Error('vault output not found');
    const { deserializeAddress } = await import('@meshsdk/core');
    if (deserializeAddress(out.address).scriptHash !== this.vaultHash) throw new Error('not a Kawacha vault');
    const d = vaultDatumFromJson(deserializeDatum(out.inline_datum));
    return { vaultId: d.vaultId, tag: d.beneficiaryTag };
  }
}
