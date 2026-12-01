/**
 * Where an attester learns that a Midnight eligibility record exists.
 *
 *  - FileSource:     a JSON list of record hashes (local demo / tests)
 *  - IndexerSource:  the Midnight indexer GraphQL API (Preview / Preprod)
 *
 * The attester NEVER sees private data: it only checks that the public
 * record H(vaultId, beneficiaryTag, period) is a member of the contract's
 * `eligibility` set — the zero-knowledge proof already convinced Midnight.
 */
import { readFileSync, existsSync } from 'node:fs';
import { pureCircuits, ledger } from '@kawacha/midnight/managed/kawacha_eligibility/contract/index.js';
import { fromHex, toHex } from '@kawacha/core';

export interface EligibilitySource {
  isEligible(vaultId: string, tag: string, period: bigint): Promise<boolean>;
}

export function recordFor(vaultId: string, tag: string, period: bigint): string {
  return toHex(pureCircuits.eligibilityRecord(fromHex(vaultId), fromHex(tag), period));
}

export class FileSource implements EligibilitySource {
  constructor(private path: string) {}
  async isEligible(vaultId: string, tag: string, period: bigint): Promise<boolean> {
    if (!existsSync(this.path)) return false;
    const records: string[] = JSON.parse(readFileSync(this.path, 'utf8'));
    return records.includes(recordFor(vaultId, tag, period));
  }
}

/**
 * Reads the contract's public state from a Midnight indexer
 * (local/preview: /api/v4/graphql). The returned state is decoded with the
 * generated `ledger()` so the attester checks exactly what the contract holds.
 */
export class IndexerSource implements EligibilitySource {
  constructor(private indexerUrl: string, private contractAddress: string) {}
  async isEligible(vaultId: string, tag: string, period: bigint): Promise<boolean> {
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
    const runtime = await import('@midnight-ntwrk/compact-runtime');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rt = runtime as any;
    const state = rt.ContractState.deserialize(fromHex(stateHex));
    return ledger(state.data).eligibility.member(fromHex(recordFor(vaultId, tag, period)));
  }
}
