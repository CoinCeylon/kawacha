/**
 * Plutus Data encoders/decoders for the Kawacha validators. Field order MUST
 * match contracts/cardano/lib/kawacha/types.ak exactly.
 */
import { mConStr0, mConStr1, mConStr2, mConStr3, type Data } from '@meshsdk/core';
import type { Attestation } from '@kawacha/core';
import type { XmssSignature } from '@kawacha/pq';
import { toHex } from '@kawacha/core';

export interface VaultDatum {
  receiptPolicy: string;
  vaultId: string;
  total: bigint;
  released: bigint;
  tranche: bigint;
  startMs: bigint;
  periodMs: bigint;
  mode: 0 | 1;
  pqRoot: string;
  pqSeed: string;
  pqHeight: number;
  pqNextLeaf: number;
  attesters: string[];
  threshold: number;
  beneficiaryTag: string;
}

export function vaultDatumToData(d: VaultDatum): Data {
  return mConStr0([
    d.receiptPolicy,
    d.vaultId,
    d.total,
    d.released,
    d.tranche,
    d.startMs,
    d.periodMs,
    d.mode,
    d.pqRoot,
    d.pqSeed,
    d.pqHeight,
    d.pqNextLeaf,
    d.attesters,
    d.threshold,
    d.beneficiaryTag,
  ]);
}

/** Decode the JSON form returned by `deserializeDatum` / Blockfrost. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function vaultDatumFromJson(j: any): VaultDatum {
  const f = j.fields;
  if (!Array.isArray(f) || f.length !== 15) throw new Error('not a Kawacha vault datum');
  const big = (x: { int: number | bigint }) => BigInt(x.int);
  return {
    receiptPolicy: f[0].bytes,
    vaultId: f[1].bytes,
    total: big(f[2]),
    released: big(f[3]),
    tranche: big(f[4]),
    startMs: big(f[5]),
    periodMs: big(f[6]),
    mode: Number(f[7].int) as 0 | 1,
    pqRoot: f[8].bytes,
    pqSeed: f[9].bytes,
    pqHeight: Number(f[10].int),
    pqNextLeaf: Number(f[11].int),
    attesters: f[12].list.map((x: { bytes: string }) => x.bytes),
    threshold: Number(f[13].int),
    beneficiaryTag: f[14].bytes,
  };
}

export function pqSignatureToData(sig: XmssSignature): Data {
  return mConStr0([sig.leaf, sig.wots.map(toHex), sig.authPath.map(toHex)]);
}

export const redeemers = {
  claim: (atts: Attestation[]): Data => mConStr0([atts.map((a) => mConStr0([a.index, a.signature]))]),
  topUp: (): Data => mConStr1([]),
  cancel: (destKeyHash: string, sig: XmssSignature): Data => mConStr2([destKeyHash, pqSignatureToData(sig)]),
  rotate: (newRoot: string, newSeed: string, newHeight: number, sig: XmssSignature): Data =>
    mConStr3([newRoot, newSeed, newHeight, pqSignatureToData(sig)]),
  mintReceipt: (): Data => mConStr0([]),
  burnReceipt: (): Data => mConStr1([]),
};
