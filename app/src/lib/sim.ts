/**
 * Practice-mode ledger: a local simulation of the Cardano vault, staking,
 * drip-pool and Midnight eligibility flows that enforces THE SAME RULES as
 * contracts/cardano/validators/*.ak and the Compact contract, using the REAL
 * cryptography:
 *   - XMSS/WOTS quantum-safe signatures, one per guardian, verified like vault.ak
 *   - ML-KEM-1024 sealed letters carrying ML-DSA-87 signed credentials
 *   - Ed25519 attester signatures checked with the on-chain k-of-n rule
 *   - BLAKE2b everywhere
 * Only the network is simulated. Live Preprod mode goes through offchain/.
 */
import {
  vestedAt, claimable, periodIndex, cancelIntent, replaceIntent, eligibilityMessage,
  attesterFromSeed, attest, checkAttestations, H, toHex, fromHex, utf8ToBytes, concatBytes,
  stakingRewards, dripAmount, uintBE,
  type Attestation, type Schedule,
} from '@kawacha/core';
import {
  vaultGuardianKey, xmssSign, xmssVerify, signatureToJson, signatureFromJson, newRecoveryPhrase,
  letterKeyFromPhrase, sealCredential, openCredential, issuerKeygen, issueCredential, credentialId,
  type XmssSignatureJson, type SealedLetter, type SignedCredential,
} from '@kawacha/pq';

export const DEMO_ATTESTERS = [11, 22, 33].map((i) => attesterFromSeed(new Uint8Array(32).fill(i)));
export const DEMO_ATTESTER_KEYS = DEMO_ATTESTERS.map((a) => toHex(a.publicKey));
export const DEMO_ATTESTER_NAMES = ['University registry', 'Scholarship board', 'Independent auditor'];
export const DEMO_INSTITUTION = 'University of Kelaniya';
const DEMO_ISSUER = issuerKeygen(new Uint8Array(32).fill(77));
export const OWNER_HEIGHT = 8;
export const HELPER_HEIGHT = 6;
export const DEMO_POOL = 'KAWA · community stake pool';

export interface GuardianState {
  name: string;
  root: string;
  seed: string;
  height: number;
  nextLeaf: number;
  /** practice only: lets the demo sign without retyping 12 words */
  practicePhrase?: string;
}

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
  guardians: GuardianState[];
  guardianThreshold: number;
  threshold: number;
  attesters: string[];
  beneficiaryTag: string;
  locked: bigint;
  /** what the vault holds (amounts are micro-units of it) */
  asset: AssetKind;
  closed: boolean;
  createdMs: number;
  /** auto-stake: delegated since (ms); rewards not yet compounded accrue from here */
  stakedSinceMs: number;
  compounded: bigint;
  /** practice-only student secret phrase (drives Midnight + ML-KEM keys) */
  studentPhrase?: string;
  letter?: SealedLetter;
  letterOpened?: boolean;
  history: VaultEvent[];
}

export interface PqProof {
  leaf: number;
  intentHex: string;
  root: string;
  seed: string;
  height: number;
  signature: XmssSignatureJson;
  guardian: string;
}

export interface VaultEvent {
  kind: 'created' | 'claimed' | 'topup' | 'cancelled' | 'recovered' | 'proved' | 'grew' | 'drip' | 'letter';
  atMs: number;
  amount?: bigint;
  txHash: string;
  period?: string;
  attestations?: Attestation[];
  pq?: PqProof[];
  record?: string;
  nym?: string;
}

export interface PoolState {
  name: string;
  /** fund.ak only feeds vaults that hold the same asset */
  asset: AssetKind;
  balance: bigint;
  perPeriod: bigint;
  periodMs: bigint;
  members: { vaultId: string; paid: bigint; joinedMs: bigint }[];
  donations: { from: string; amount: bigint; atMs: number }[];
}

export interface Ledger {
  vaults: VaultState[];
  /** simulated Midnight `eligibility` set: public record hashes only */
  eligibility: string[];
  pool: PoolState;
  offsetMs: number;
}

const KEY = 'kawacha-practice-ledger-v3';
const MONTH = 30n * 86_400_000n;

export function emptyLedger(): Ledger {
  return {
    vaults: [],
    eligibility: [],
    pool: { name: 'Kelaniya Alumni Scholarship Pool', asset: 'usd', balance: 0n, perPeriod: 0n, periodMs: MONTH, members: [], donations: [] },
    offsetMs: 0,
  };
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

function replace(l: Ledger, v: VaultState): Ledger {
  return { ...l, vaults: l.vaults.map((x) => (x.id === v.id ? v : x)) };
}

export class RuleError extends Error {}

export { newRecoveryPhrase };

// ---- creation -----------------------------------------------------------------

export interface HelperInput {
  name: string;
  phrase: string;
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
  ownerName: string;
  /** null = irrevocable vault */
  ownerPhrase: string | null;
  helpers: HelperInput[];
  guardianThreshold: number;
  /** 'usd' = steady dollars (USDM on mainnet, test dollars on Preprod); 'ada' = grows by staking */
  asset?: AssetKind;
}

export type AssetKind = 'ada' | 'usd';

/** Vault-scoped XMSS tree: one phrase never reuses one-time leaves across vaults. */
function guardianOf(name: string, phrase: string, height: number, vaultId: string): GuardianState {
  const k = vaultGuardianKey(phrase, vaultId, 0, height);
  return { name, root: toHex(k.publicKey.root), seed: toHex(k.publicKey.seed), height, nextLeaf: 0, practicePhrase: phrase };
}

/** Midnight holder key from the student's phrase (simplified: same hashing family). */
function studentSecret(phrase: string): Uint8Array {
  return H(concatBytes(utf8ToBytes('kawacha/midnight/sk'), utf8ToBytes(phrase)));
}

export function createVault(l: Ledger, inp: CreateInput): { ledger: Ledger; vault: VaultState } {
  if (inp.total <= 0n || inp.tranche <= 0n || inp.periodMs <= 0n) throw new Error('invalid schedule');
  const id = toHex(H(utf8ToBytes(`${inp.name}|${Date.now()}|${Math.random()}`)));
  const guardians = inp.ownerPhrase
    ? [guardianOf(inp.ownerName, inp.ownerPhrase, OWNER_HEIGHT, id), ...inp.helpers.map((h) => guardianOf(h.name, h.phrase, HELPER_HEIGHT, id))]
    : [];
  const threshold = guardians.length === 0 ? 0 : Math.max(1, Math.min(inp.guardianThreshold, guardians.length, 3));
  const studentPhrase = inp.studyGate ? newRecoveryPhrase() : undefined;
  const holder = studentPhrase ? studentSecret(studentPhrase) : new Uint8Array(32);
  const tag = toHex(H(concatBytes(utf8ToBytes('kawacha:tag:v1'), H(holder), fromHex(id))));
  const now = Number(nowMs(l));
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
    guardians,
    guardianThreshold: threshold,
    threshold: inp.studyGate ? 2 : 0,
    attesters: inp.studyGate ? DEMO_ATTESTER_KEYS : [],
    beneficiaryTag: tag,
    // ADA vaults keep the 2 ADA min-UTxO reserve inside the same balance;
    // dollar vaults hold it as separate ADA, so `locked` counts dollars only.
    locked: (inp.asset ?? 'ada') === 'usd' ? inp.total : inp.total + 2_000_000n,
    asset: inp.asset ?? 'ada',
    closed: false,
    createdMs: now,
    stakedSinceMs: now,
    compounded: 0n,
    studentPhrase,
    history: [{ kind: 'created', atMs: now, amount: inp.total, txHash: txHash(['create', id]) }],
  };
  return { ledger: { ...l, vaults: [...l.vaults, v] }, vault: v };
}

// ---- auto-stake -------------------------------------------------------------------

/** Rewards earned since the last compounding (whole 5-day epochs). */
export function pendingGrowth(l: Ledger, v: VaultState): bigint {
  // Only ADA can be staked; dollar vaults keep their value instead.
  if (v.closed || v.asset === 'usd') return 0n;
  return stakingRewards(v.locked, nowMs(l) - BigInt(v.stakedSinceMs));
}

/** stake.ak `withdraw` + vault.ak `TopUp`: rewards can only go back INTO the vault. */
export function compoundGrowth(l: Ledger, v: VaultState): { ledger: Ledger; added: bigint } {
  const added = pendingGrowth(l, v);
  if (added <= 0n) throw new RuleError('noGrowth');
  const now = Number(nowMs(l));
  const nv: VaultState = {
    ...v,
    total: v.total + added,
    locked: v.locked + added,
    compounded: v.compounded + added,
    stakedSinceMs: now,
    history: [...v.history, { kind: 'grew', atMs: now, amount: added, txHash: txHash(['compound', v.id, now]) }],
  };
  return { ledger: replace(l, nv), added };
}

// ---- ML-KEM sealed letters ----------------------------------------------------

export function sendLetter(l: Ledger, v: VaultState): Ledger {
  if (!v.studentPhrase) throw new RuleError('noStudent');
  const holder = toHex(H(studentSecret(v.studentPhrase)));
  const sc: SignedCredential = issueCredential(
    { holder, institution: DEMO_INSTITUTION, term: 202601, incomeBand: 2, issuedAt: Number(nowMs(l)) },
    DEMO_ISSUER,
  );
  const letter = sealCredential(letterKeyFromPhrase(v.studentPhrase).publicKey, DEMO_INSTITUTION, sc);
  const nv: VaultState = { ...v, letter, letterOpened: false, history: [...v.history, { kind: 'letter', atMs: Number(nowMs(l)), txHash: credentialId(sc.credential) }] };
  return replace(l, nv);
}

export function openStudentLetter(l: Ledger, v: VaultState): { ledger: Ledger; genuine: boolean; credential: SignedCredential } {
  if (!v.letter || !v.studentPhrase) throw new RuleError('noLetter');
  const opened = openCredential(letterKeyFromPhrase(v.studentPhrase).secretKey, v.letter);
  return { ledger: replace(l, { ...v, letterOpened: opened.genuine }), genuine: opened.genuine, credential: opened.credential };
}

// ---- Midnight eligibility with rotating monthly pseudonyms ------------------------

/** Same shape as the Compact `monthlyPseudonym` / `eligibilityRecord` (v2). */
export function monthlyPseudonym(v: VaultState, period: bigint): string {
  const sk = studentSecret(v.studentPhrase ?? '');
  return toHex(H(concatBytes(utf8ToBytes('kawacha:nym:v2'), sk, fromHex(v.beneficiaryTag), uintBE(period, 8))));
}

export function recordOf(tag: string, period: bigint, nym: string): string {
  return toHex(H(concatBytes(utf8ToBytes('kawacha:elig:v2'), fromHex(tag), uintBE(period, 8), fromHex(nym))));
}

export function proveStudying(l: Ledger, v: VaultState): { ledger: Ledger; record: string; nym: string; period: bigint } {
  if (v.threshold > 0 && !v.letterOpened) throw new RuleError('needLetter');
  const period = periodIndex(v, nowMs(l));
  const nym = monthlyPseudonym(v, period);
  const record = recordOf(v.beneficiaryTag, period, nym);
  const nv: VaultState = {
    ...v,
    history: [...v.history, { kind: 'proved', atMs: Number(nowMs(l)), txHash: txHash(['prove', period]), period: period.toString(), record, nym }],
  };
  return { ledger: { ...replace(l, nv), eligibility: [...new Set([...l.eligibility, record])] }, record, nym, period };
}

export function isProved(l: Ledger, v: VaultState): boolean {
  const period = periodIndex(v, nowMs(l)).toString();
  return v.history.some((e) => e.kind === 'proved' && e.period === period && e.record && l.eligibility.includes(e.record));
}

/** Attesters: read the tag from the vault, recompute H(tag, period, nym), sign if present. */
export function collectAttestations(l: Ledger, v: VaultState): Attestation[] {
  const period = periodIndex(v, nowMs(l));
  const proof = [...v.history].reverse().find((e) => e.kind === 'proved' && e.period === period.toString());
  if (!proof?.nym || !l.eligibility.includes(recordOf(v.beneficiaryTag, period, proof.nym))) return [];
  return DEMO_ATTESTERS.slice(0, 2).map((a, i) => attest(a, i, v.id, period));
}

// ---- claims & top-ups -------------------------------------------------------------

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

export function topUp(l: Ledger, v: VaultState, add: bigint, kind: 'topup' | 'drip' = 'topup'): Ledger {
  if (add <= 0n || v.closed) throw new RuleError('invalid');
  const nv: VaultState = { ...v, total: v.total + add, locked: v.locked + add, history: [...v.history, { kind, atMs: Number(nowMs(l)), amount: add, txHash: txHash([kind, v.id, add]) }] };
  return replace(l, nv);
}

// ---- guardian council -------------------------------------------------------------

function signAs(v: VaultState, index: number, phrase: string, msg: Uint8Array): PqProof {
  const g = v.guardians[index];
  if (!g) throw new RuleError('noGuardian');
  const key = vaultGuardianKey(phrase, v.id, 0, g.height);
  if (toHex(key.publicKey.root) !== g.root) throw new RuleError('wrongWords');
  const sig = xmssSign(key, g.nextLeaf, msg);
  const pk = { root: fromHex(g.root), seed: fromHex(g.seed), height: g.height };
  if (sig.leaf !== g.nextLeaf || !xmssVerify(pk, msg, sig)) throw new RuleError('badSig');
  return { leaf: sig.leaf, intentHex: toHex(msg), root: g.root, seed: g.seed, height: g.height, signature: signatureToJson(sig), guardian: g.name };
}

/** council.ak `approve`: >= threshold distinct guardians, every signer's leaf advances. */
function approve(v: VaultState, msg: Uint8Array, signers: { index: number; phrase: string }[]): { proofs: PqProof[]; guardians: GuardianState[] } {
  const uniq = [...new Map(signers.map((s) => [s.index, s])).values()].sort((a, b) => a.index - b.index);
  if (uniq.length < v.guardianThreshold || v.guardianThreshold === 0) throw new RuleError('needMore');
  const proofs = uniq.map((s) => signAs(v, s.index, s.phrase, msg));
  const used = new Set(uniq.map((s) => s.index));
  return { proofs, guardians: v.guardians.map((g, i) => (used.has(i) ? { ...g, nextLeaf: g.nextLeaf + 1 } : g)) };
}

export function guardianCancel(l: Ledger, v: VaultState, signers: { index: number; phrase: string }[], destKeyHash = '11'.repeat(28)): { ledger: Ledger; returned: bigint } {
  if (v.guardians.length === 0) throw new RuleError('irrevocable');
  const { proofs, guardians } = approve(v, cancelIntent(v.id, destKeyHash), signers);
  const now = nowMs(l);
  const vested = vestedAt(schedule(v), now);
  const unvested = v.total - vested;
  const closing = vested <= v.released;
  const returned = closing ? v.locked : unvested;
  const nv: VaultState = {
    ...v,
    total: closing ? v.total : vested,
    locked: closing ? 0n : v.locked - unvested,
    closed: closing,
    guardians,
    history: [...v.history, { kind: 'cancelled', atMs: Number(now), amount: returned, txHash: txHash(['cancel', v.id, now]), pq: proofs }],
  };
  return { ledger: replace(l, nv), returned };
}

/** Social recovery: the council installs fresh words for guardian `index`. */
export function recoverGuardian(l: Ledger, v: VaultState, index: number, signers: { index: number; phrase: string }[]): { ledger: Ledger; newPhrase: string } {
  const g = v.guardians[index];
  if (!g) throw new RuleError('noGuardian');
  const newPhrase = newRecoveryPhrase();
  const next = guardianOf(g.name, newPhrase, g.height, v.id);
  const { proofs, guardians } = approve(v, replaceIntent(v.id, index, next.root, next.seed, next.height), signers);
  const nv: VaultState = {
    ...v,
    guardians: guardians.map((x, i) => (i === index ? next : x)),
    history: [...v.history, { kind: 'recovered', atMs: Number(nowMs(l)), txHash: txHash(['recover', v.id, index]), pq: proofs }],
  };
  return { ledger: replace(l, nv), newPhrase };
}

export function verifyProof(p: PqProof): boolean {
  return xmssVerify({ root: fromHex(p.root), seed: fromHex(p.seed), height: p.height }, fromHex(p.intentHex), signatureFromJson(p.signature));
}

// ---- donor drip pool ----------------------------------------------------------------

export function donate(l: Ledger, from: string, amount: bigint): Ledger {
  if (amount <= 0n) throw new RuleError('invalid');
  return { ...l, pool: { ...l.pool, balance: l.pool.balance + amount, donations: [...l.pool.donations, { from, amount, atMs: Number(nowMs(l)) }] } };
}

export function setPoolRate(l: Ledger, perPeriod: bigint): Ledger {
  return { ...l, pool: { ...l.pool, perPeriod } };
}

export function enroll(l: Ledger, vaultId: string): Ledger {
  if (l.pool.members.some((m) => m.vaultId === vaultId)) throw new RuleError('already');
  const v = l.vaults.find((x) => x.id === vaultId);
  if (v && v.asset !== l.pool.asset) throw new RuleError('assetMismatch');
  return { ...l, pool: { ...l.pool, members: [...l.pool.members, { vaultId, paid: 0n, joinedMs: nowMs(l) }] } };
}

/** fund.ak `Drip` for every member: pays only what has accrued since joining. */
export function runDrips(l: Ledger): { ledger: Ledger; paid: bigint; count: number } {
  let ledger = l;
  let paid = 0n;
  let count = 0;
  for (const m of l.pool.members) {
    const v = ledger.vaults.find((x) => x.id === m.vaultId);
    if (!v || v.closed) continue;
    const current = ledger.pool.members.find((x) => x.vaultId === m.vaultId)!;
    // An ADA pool keeps 2 ADA for the ledger; a dollar pool holds that ADA separately.
    const reserve = ledger.pool.asset === 'usd' ? 0n : 2_000_000n;
    const amount = dripAmount(ledger.pool.balance, ledger.pool.perPeriod, ledger.pool.periodMs, current, nowMs(ledger), reserve);
    if (amount <= 0n) continue;
    ledger = topUp(ledger, v, amount, 'drip');
    ledger = {
      ...ledger,
      pool: { ...ledger.pool, balance: ledger.pool.balance - amount, members: ledger.pool.members.map((x) => (x.vaultId === m.vaultId ? { ...x, paid: x.paid + amount } : x)) },
    };
    paid += amount;
    count++;
  }
  return { ledger, paid, count };
}

export { claimable, vestedAt, eligibilityMessage, MONTH };
