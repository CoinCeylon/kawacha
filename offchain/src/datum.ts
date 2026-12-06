/**
 * Plutus Data encoders/decoders for the Kawacha validators. Field order MUST
 * match contracts/cardano/lib/kawacha/types.ak exactly.
 */
import { mConStr0, mConStr1, mConStr2, mConStr3, mConStr, type Data } from '@meshsdk/core';
import type { Attestation } from '@kawacha/core';
import type { XmssSignature } from '@kawacha/pq';
import { toHex } from '@kawacha/core';

export interface Guardian {
  root: string;
  seed: string;
  height: number;
  nextLeaf: number;
}

export interface VaultDatum {
  receiptPolicy: string;
  vaultId: string;
  total: bigint;
  released: bigint;
  tranche: bigint;
  startMs: bigint;
  periodMs: bigint;
  mode: 0 | 1;
  guardians: Guardian[];
  guardianThreshold: number;
  attesters: string[];
  threshold: number;
  beneficiaryTag: string;
}

export interface Member {
  vaultId: string;
  paid: bigint;
  joinedMs: bigint;
}

export interface FundDatum {
  manager: string;
  vaultHash: string;
  perPeriod: bigint;
  periodMs: bigint;
  members: Member[];
}

const guardianToData = (g: Guardian): Data => mConStr0([g.root, g.seed, g.height, g.nextLeaf]);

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
    d.guardians.map(guardianToData),
    d.guardianThreshold,
    d.attesters,
    d.threshold,
    d.beneficiaryTag,
  ]);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
const big = (x: J) => BigInt(x.int);

/** Decode the JSON form returned by `deserializeDatum` / Blockfrost. */
export function vaultDatumFromJson(j: J): VaultDatum {
  const f = j.fields;
  if (!Array.isArray(f) || f.length !== 13) throw new Error('not a Kawacha vault datum');
  return {
    receiptPolicy: f[0].bytes,
    vaultId: f[1].bytes,
    total: big(f[2]),
    released: big(f[3]),
    tranche: big(f[4]),
    startMs: big(f[5]),
    periodMs: big(f[6]),
    mode: Number(f[7].int) as 0 | 1,
    guardians: f[8].list.map((g: J) => ({
      root: g.fields[0].bytes,
      seed: g.fields[1].bytes,
      height: Number(g.fields[2].int),
      nextLeaf: Number(g.fields[3].int),
    })),
    guardianThreshold: Number(f[9].int),
    attesters: f[10].list.map((x: J) => x.bytes),
    threshold: Number(f[11].int),
    beneficiaryTag: f[12].bytes,
  };
}

export function fundDatumToData(d: FundDatum): Data {
  return mConStr0([
    d.manager,
    d.vaultHash,
    d.perPeriod,
    d.periodMs,
    d.members.map((m) => mConStr0([m.vaultId, m.paid, m.joinedMs])),
  ]);
}

export function fundDatumFromJson(j: J): FundDatum {
  const f = j.fields;
  if (!Array.isArray(f) || f.length !== 5) throw new Error('not a Kawacha fund datum');
  return {
    manager: f[0].bytes,
    vaultHash: f[1].bytes,
    perPeriod: big(f[2]),
    periodMs: big(f[3]),
    members: f[4].list.map((m: J) => ({ vaultId: m.fields[0].bytes, paid: big(m.fields[1]), joinedMs: big(m.fields[2]) })),
  };
}

export function pqSignatureToData(sig: XmssSignature): Data {
  return mConStr0([sig.leaf, sig.wots.map(toHex), sig.authPath.map(toHex)]);
}

export interface GuardianSig {
  index: number;
  sig: XmssSignature;
}

const sigsToData = (sigs: GuardianSig[]): Data[] =>
  [...sigs].sort((a, b) => a.index - b.index).map((s) => mConStr0([s.index, pqSignatureToData(s.sig)]));

export const redeemers = {
  claim: (atts: Attestation[]): Data => mConStr0([atts.map((a) => mConStr0([a.index, a.signature]))]),
  topUp: (): Data => mConStr1([]),
  cancel: (destKeyHash: string, sigs: GuardianSig[]): Data => mConStr2([destKeyHash, sigsToData(sigs)]),
  rotate: (index: number, newRoot: string, newSeed: string, newHeight: number, sig: XmssSignature): Data =>
    mConStr3([index, newRoot, newSeed, newHeight, pqSignatureToData(sig)]),
  replace: (index: number, newRoot: string, newSeed: string, newHeight: number, sigs: GuardianSig[]): Data =>
    mConStr(4, [index, newRoot, newSeed, newHeight, sigsToData(sigs)]),
  mintReceipt: (): Data => mConStr0([]),
  burnReceipt: (): Data => mConStr1([]),
  fund: {
    donate: (): Data => mConStr0([]),
    enroll: (vaultId: string): Data => mConStr1([vaultId]),
    remove: (index: number): Data => mConStr2([index]),
    drip: (index: number): Data => mConStr3([index]),
    close: (): Data => mConStr(4, []),
  },
};
