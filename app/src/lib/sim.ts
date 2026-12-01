/**
 * Practice-mode ledger: a local simulation of the Cardano vault + Midnight
 * eligibility flow that enforces THE SAME RULES as contracts/cardano/validators/vault.ak,
 * using the REAL cryptography (XMSS/WOTS signing + verification, Ed25519
 * attester signatures, BLAKE2b). Nothing here is mocked except the network.
 *
 * Used for: judging demos without a wallet, the 2–4 minute video, and letting
 * grandma try everything with zero risk. Live Preprod mode reads real vaults
 * (see live.ts) and submits through the CLI / wallet.
 */
import {
  vestedAt, claimable, periodIndex, cancelIntent, rotateIntent, eligibilityMessage,
  attesterFromSeed, attest, checkAttestations, H, toHex, fromHex, utf8ToBytes, concatBytes,
  type Attestation, type Schedule,
} from '@kawacha/core';
import {
  guardianKey, xmssSign, xmssVerify, signatureToJson, signatureFromJson, newRecoveryPhrase,
  type XmssKeyPair, type XmssSignatureJson,
} from '@kawacha/pq';

export const DEMO_ATTESTERS = [11, 22, 33].map((i) => attesterFromSeed(new Uint8Array(32).fill(i)));
export const DEMO_ATTESTER_KEYS = DEMO_ATTESTERS.map((a) => toHex(a.publicKey));
export const DEMO_ATTESTER_NAMES = ['University registry', 'Scholarship board', 'Independent auditor'];
export const PQ_HEIGHT = 8;

export interface VaultState {
  id: string;
  name: string;
  relation: string;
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
  threshold: number;
  attesters: string[];
  beneficiaryTag: string;
  locked: bigint;
  closed: boolean;
  createdMs: number;
  /** practice only: lets the demo re-sign without retyping 12 words */
  practicePhrase?: string;
  history: VaultEvent[];
}

export interface PqProof {
  leaf: number;
  intentHex: string;
  root: string;
  seed: string;
  height: number;
  signature: XmssSignatureJson;
}

export interface VaultEvent {
  kind: 'created' | 'claimed' | 'topup' | 'cancelled' | 'rotated' | 'proved';
  atMs: number;
  amount?: bigint;
  txHash: string;
  period?: string;
  attestations?: Attestation[];
  pq?: PqProof;
  record?: string;
}

export interface Ledger {
  vaults: VaultState[];
  /** simulated Midnight `eligibility` set: public record hashes only */
  eligibility: string[];
  offsetMs: number;
}

const KEY = 'kawacha-practice-ledger-v1';

export function emptyLedger(): Ledger {
  return { vaults: [], eligibility: [], offsetMs: 0 };
}

export function nowMs(l: Ledger): bigint {
  return BigInt(Date.now() + l.offsetMs);
}

const replacer = (_: string, v: unknown) => (typeof v === 'bigint' ? `${v}n` : v);
const reviver = (_: string, v: unknown) => (typeof v === 'string' && /^-?\d+n$/.test(v) ? BigInt(v.slice(0, -1)) : v);

export function load(): Ledger {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw, reviver) as Ledger) : emptyLedger();
  } catch {
    return emptyLedger();
  }
}

export function save(l: Ledger): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(l, replacer));
  } catch {
    /* storage full or blocked: the session still works in memory */
  }
}

function txHash(parts: unknown): string {
  return toHex(H(utf8ToBytes(JSON.stringify(parts, replacer) + Math.random())));
}

export function schedule(v: VaultState): Schedule {
  return { total: v.total, tranche: v.tranche, startMs: v.startMs, periodMs: v.periodMs, mode: v.mode };
}

export interface CreateInput {
  name: string;
  relation: string;
  total: bigint;
  tranche: bigint;
  startMs: bigint;
  periodMs: bigint;
  mode: 0 | 1;
  studyGate: boolean;
  phrase: string | null;
}

export { newRecoveryPhrase };

export function createVault(l: Ledger, inp: CreateInput): { ledger: Ledger; vault: VaultState; key?: XmssKeyPair } {
  if (inp.total <= 0n || inp.tranche <= 0n || inp.periodMs <= 0n) throw new Error('invalid schedule');
  const key = inp.phrase ? guardianKey(inp.phrase, 0, PQ_HEIGHT) : undefined;
  const id = toHex(H(utf8ToBytes(`${inp.name}|${Date.now()}|${Math.random()}`)));
  // Beneficiary tag: on the real network this is computed with the Midnight
  // contract's pure circuit beneficiaryTag(holderKey(sk), vaultId).
  const tag = toHex(H(concatBytes(utf8ToBytes('kawacha:tag:v1'), fromHex(id))));
  const v: VaultState = {
    id,
    name: inp.name,
    relation: inp.relation,
    total: inp.total,
    released: 0n,
    tranche: inp.tranche,
    startMs: inp.startMs,
    periodMs: inp.periodMs,
    mode: inp.mode,
    pqRoot: key ? toHex(key.publicKey.root) : '00'.repeat(32),
    pqSeed: key ? toHex(key.publicKey.seed) : '00'.repeat(32),
    pqHeight: key ? PQ_HEIGHT : 0,
    pqNextLeaf: 0,
    threshold: inp.studyGate ? 2 : 0,
    attesters: inp.studyGate ? DEMO_ATTESTER_KEYS : [],
    beneficiaryTag: tag,
    locked: inp.total + 2_000_000n,
    closed: false,
    createdMs: Number(nowMs(l)),
    practicePhrase: inp.phrase ?? undefined,
    history: [],
  };
  v.history.push({ kind: 'created', atMs: v.createdMs, amount: inp.total, txHash: txHash(['create', id]) });
  return { ledger: { ...l, vaults: [...l.vaults, v] }, vault: v, key };
}

function replace(l: Ledger, v: VaultState): Ledger {
  return { ...l, vaults: l.vaults.map((x) => (x.id === v.id ? v : x)) };
}

/** Practice Midnight proof: records the public eligibility record for (vault, period). */
export function proveStudying(l: Ledger, v: VaultState): { ledger: Ledger; record: string; period: bigint } {
  const period = periodIndex(v, nowMs(l));
  const record = toHex(H(concatBytes(utf8ToBytes('kawacha:elig:v1'), fromHex(v.id), fromHex(v.beneficiaryTag), new TextEncoder().encode(period.toString()))));
  const nv: VaultState = { ...v, history: [...v.history, { kind: 'proved', atMs: Number(nowMs(l)), txHash: txHash(['prove', v.id, period]), period: period.toString(), record }] };
  return { ledger: { ...replace(l, nv), eligibility: [...new Set([...l.eligibility, record])] }, record, period };
}

export function isProved(l: Ledger, v: VaultState): boolean {
  const period = periodIndex(v, nowMs(l)).toString();
  return v.history.some((e) => e.kind === 'proved' && e.period === period && e.record && l.eligibility.includes(e.record));
}

/** Attesters sign only if the record exists — exactly like services/attester. */
export function collectAttestations(l: Ledger, v: VaultState): Attestation[] {
  if (!isProved(l, v)) return [];
  const period = periodIndex(v, nowMs(l));
  return DEMO_ATTESTERS.slice(0, 2).map((a, i) => attest(a, i, v.id, period));
}

export class RuleError extends Error {}

/** Claim: mirrors vault.ak `Claim` branch. */
export function claim(l: Ledger, v: VaultState): { ledger: Ledger; amount: bigint } {
  if (v.closed) throw new RuleError('closed');
  const now = nowMs(l);
  const vested = vestedAt(schedule(v), now);
  const amount = vested - v.released;
  if (amount <= 0n) throw new RuleError('nothing');
  let atts: Attestation[] = [];
  if (v.threshold > 0) {
    atts = collectAttestations(l, v);
    if (!checkAttestations(v.attesters, v.threshold, v.id, periodIndex(v, now), atts)) throw new RuleError('needProof');
  }
  const closing = vested >= v.total;
  const nv: VaultState = {
    ...v,
    released: vested,
    locked: closing ? 0n : v.locked - amount,
    closed: closing,
    history: [...v.history, { kind: 'claimed', atMs: Number(now), amount: closing ? v.locked : amount, txHash: txHash(['claim', v.id, now]), period: periodIndex(v, now).toString(), attestations: atts }],
  };
  return { ledger: replace(l, nv), amount };
}

export function topUp(l: Ledger, v: VaultState, add: bigint): Ledger {
  if (add <= 0n || v.closed) throw new RuleError('invalid');
  const nv: VaultState = { ...v, total: v.total + add, locked: v.locked + add, history: [...v.history, { kind: 'topup', atMs: Number(nowMs(l)), amount: add, txHash: txHash(['topup', v.id, add]) }] };
  return replace(l, nv);
}

/** Guardian cancel with a REAL quantum-safe signature, verified like vault.ak does. */
export function guardianCancel(l: Ledger, v: VaultState, phrase: string, destKeyHash = '11'.repeat(28)): { ledger: Ledger; returned: bigint; proof: PqProof } {
  if (v.pqHeight === 0) throw new RuleError('irrevocable');
  const key = guardianKey(phrase, 0, v.pqHeight);
  if (toHex(key.publicKey.root) !== v.pqRoot) throw new RuleError('wrongWords');
  const intent = cancelIntent(v.id, destKeyHash);
  const sig = xmssSign(key, v.pqNextLeaf, intent);
  const pk = { root: fromHex(v.pqRoot), seed: fromHex(v.pqSeed), height: v.pqHeight };
  if (sig.leaf !== v.pqNextLeaf || !xmssVerify(pk, intent, sig)) throw new RuleError('badSig');
  const now = nowMs(l);
  const vested = vestedAt(schedule(v), now);
  const unvested = v.total - vested;
  const closing = vested <= v.released;
  const returned = closing ? v.locked : unvested;
  const proof: PqProof = { leaf: sig.leaf, intentHex: toHex(intent), root: v.pqRoot, seed: v.pqSeed, height: v.pqHeight, signature: signatureToJson(sig) };
  const nv: VaultState = {
    ...v,
    total: closing ? v.total : vested,
    locked: closing ? 0n : v.locked - unvested,
    closed: closing,
    pqNextLeaf: v.pqNextLeaf + 1,
    history: [...v.history, { kind: 'cancelled', atMs: Number(now), amount: returned, txHash: txHash(['cancel', v.id, now]), pq: proof }],
  };
  return { ledger: replace(l, nv), returned, proof };
}

export function verifyProof(p: PqProof): boolean {
  return xmssVerify({ root: fromHex(p.root), seed: fromHex(p.seed), height: p.height }, fromHex(p.intentHex), signatureFromJson(p.signature));
}

export function rotateGuardian(l: Ledger, v: VaultState, phrase: string, generation: number): Ledger {
  const cur = guardianKey(phrase, 0, v.pqHeight);
  const next = guardianKey(phrase, generation, PQ_HEIGHT);
  const intent = rotateIntent(v.id, next.publicKey.root, next.publicKey.seed, PQ_HEIGHT);
  const sig = xmssSign(cur, v.pqNextLeaf, intent);
  if (!xmssVerify(cur.publicKey, intent, sig)) throw new RuleError('badSig');
  const proof: PqProof = { leaf: sig.leaf, intentHex: toHex(intent), root: v.pqRoot, seed: v.pqSeed, height: v.pqHeight, signature: signatureToJson(sig) };
  const nv: VaultState = {
    ...v,
    pqRoot: toHex(next.publicKey.root),
    pqSeed: toHex(next.publicKey.seed),
    pqHeight: PQ_HEIGHT,
    pqNextLeaf: 0,
    history: [...v.history, { kind: 'rotated', atMs: Number(nowMs(l)), txHash: txHash(['rotate', v.id]), pq: proof }],
  };
  return replace(l, nv);
}

export { claimable, vestedAt, eligibilityMessage };
