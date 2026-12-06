/**
 * Transaction builders for every vault, staking and pool action. Each returns
 * an UNSIGNED transaction (CBOR hex); the user's own wallet (Lace / Eternl
 * via CIP-30) signs it, so this code never sees a private key.
 */
import {
  MeshTxBuilder,
  SLOT_CONFIG_NETWORK,
  deserializeAddress,
  unixTimeToEnclosingSlot,
  type IEvaluator,
  type IFetcher,
  type UTxO,
} from '@meshsdk/core';
import { vestedAt, periodIndex, cancelIntent, rotateIntent, replaceIntent, type Attestation } from '@kawacha/core';
import { xmssSign, toHex, type XmssKeyPair } from '@kawacha/pq';
import { receiptScript, stakeScript, vaultAddress, vaultScript, fundScript, type Blueprint } from './blueprint.js';
import { redeemers, vaultDatumToData, fundDatumToData, type VaultDatum, type FundDatum, type GuardianSig } from './datum.js';
import { blake2b } from '@noble/hashes/blake2.js';
import { hexToBytes, bytesToHex, concatBytes } from '@noble/hashes/utils.js';

export type Network = 'preprod' | 'preview';

export interface Ctx {
  blueprint: Blueprint;
  network: Network;
  fetcher: IFetcher;
  evaluator?: IEvaluator;
  /** wallet UTxOs, change address, and one ADA-only UTxO for collateral */
  walletUtxos: UTxO[];
  changeAddress: string;
  collateral: UTxO;
}

const slotCfg = (n: Network) => SLOT_CONFIG_NETWORK[n];
const slot = (ctx: Ctx, ms: bigint) => unixTimeToEnclosingSlot(Number(ms), slotCfg(ctx.network));

function builder(ctx: Ctx): MeshTxBuilder {
  return new MeshTxBuilder({ fetcher: ctx.fetcher, evaluator: ctx.evaluator, verbose: false });
}

function finish(b: MeshTxBuilder, ctx: Ctx): Promise<string> {
  return b
    .txInCollateral(ctx.collateral.input.txHash, ctx.collateral.input.outputIndex, ctx.collateral.output.amount, ctx.collateral.output.address)
    .changeAddress(ctx.changeAddress)
    .selectUtxosFrom(ctx.walletUtxos)
    .complete();
}

/** Mirror of validators/receipt.ak `vault_id_for`. */
export function vaultIdFor(seedTxHash: string, seedIndex: number): string {
  const idx = new Uint8Array([(seedIndex >> 8) & 0xff, seedIndex & 0xff]);
  return bytesToHex(blake2b(concatBytes(hexToBytes(seedTxHash), idx), { dkLen: 32 }));
}

export interface GuardianKey {
  root: string;
  seed: string;
  height: number;
}

export function guardianFromKey(kp: XmssKeyPair): GuardianKey {
  return { root: toHex(kp.publicKey.root), seed: toHex(kp.publicKey.seed), height: kp.publicKey.height };
}

export interface CreateVaultParams {
  beneficiaryAddress: string;
  total: bigint;
  tranche: bigint;
  startMs: bigint;
  periodMs: bigint;
  mode: 0 | 1;
  /** quantum-safe guardian council (empty = irrevocable vault) */
  guardians?: GuardianKey[];
  guardianThreshold?: number;
  attesters?: string[];
  threshold?: number;
  beneficiaryTag?: string;
  /** auto-stake: bech32 pool id (pool1…) — registers + delegates in the same tx */
  stakePool?: string;
  /** min-UTxO reserve kept in the vault, returned on the last claim */
  reserve?: bigint;
}

export async function buildCreateVault(ctx: Ctx, p: CreateVaultParams) {
  const seed = ctx.walletUtxos[0];
  if (!seed) throw new Error('wallet has no UTxOs');
  const vault = vaultScript(ctx.blueprint, 0);
  const receipt = receiptScript(ctx.blueprint, vault.hash, seed.input.txHash, seed.input.outputIndex);
  const vaultId = vaultIdFor(seed.input.txHash, seed.input.outputIndex);
  const stake = stakeScript(ctx.blueprint, vault.hash, receipt.hash, vaultId, 0);
  const address = vaultAddress(ctx.blueprint, stake.hash, 0);
  const guardians = p.guardians ?? [];
  const datum: VaultDatum = {
    receiptPolicy: receipt.hash,
    vaultId,
    total: p.total,
    released: 0n,
    tranche: p.tranche,
    startMs: p.startMs,
    periodMs: p.periodMs,
    mode: p.mode,
    guardians: guardians.map((g) => ({ ...g, nextLeaf: 0 })),
    guardianThreshold: guardians.length === 0 ? 0 : (p.guardianThreshold ?? Math.min(2, guardians.length)),
    attesters: p.attesters ?? [],
    threshold: p.threshold ?? 0,
    beneficiaryTag: p.beneficiaryTag ?? '',
  };
  const lock = p.total + (p.reserve ?? 2_000_000n);
  let b = builder(ctx)
    .txIn(seed.input.txHash, seed.input.outputIndex, seed.output.amount, seed.output.address)
    .mintPlutusScriptV3()
    .mint('1', receipt.hash, vaultId)
    .mintingScript(receipt.cbor)
    .mintRedeemerValue(redeemers.mintReceipt(), 'Mesh')
    .txOut(address, [{ unit: 'lovelace', quantity: lock.toString() }])
    .txOutInlineDatumValue(vaultDatumToData(datum), 'Mesh')
    .txOut(p.beneficiaryAddress, [
      { unit: 'lovelace', quantity: '2000000' },
      { unit: receipt.hash + vaultId, quantity: '1' },
    ]);
  if (p.stakePool) {
    // Auto-stake from day one: register the vault's own staking credential and
    // delegate it (allowed because the receipt is minted in this same tx).
    b = b
      .registerStakeCertificate(stake.rewardAddress)
      .delegateStakeCertificate(stake.rewardAddress, p.stakePool)
      .certificateScript(stake.cbor, 'V3')
      .certificateRedeemerValue(redeemers.mintReceipt(), 'Mesh');
  }
  const tx = await finish(b, ctx);
  return { tx, vaultId, policyId: receipt.hash, stakeHash: stake.hash, rewardAddress: stake.rewardAddress, address, datum };
}

function lovelaceOf(u: UTxO): bigint {
  return BigInt(u.output.amount.find((a) => a.unit === 'lovelace')?.quantity ?? '0');
}

function spendVault(b: MeshTxBuilder, ctx: Ctx, vaultUtxo: UTxO, redeemer: ReturnType<typeof redeemers.topUp>) {
  return b
    .spendingPlutusScriptV3()
    .txIn(vaultUtxo.input.txHash, vaultUtxo.input.outputIndex, vaultUtxo.output.amount, vaultUtxo.output.address)
    .txInInlineDatumPresent()
    .txInRedeemerValue(redeemer, 'Mesh')
    .txInScript(vaultScript(ctx.blueprint, 0).cbor);
}

export async function buildClaim(ctx: Ctx, vaultUtxo: UTxO, d: VaultDatum, receiptUtxo: UTxO, attestations: Attestation[], nowMs = BigInt(Date.now())) {
  const lower = nowMs - 60_000n;
  const vested = vestedAt({ total: d.total, tranche: d.tranche, startMs: d.startMs, periodMs: d.periodMs, mode: d.mode }, lower);
  const amount = vested - d.released;
  if (amount <= 0n) throw new Error('nothing to claim yet');
  let b = spendVault(builder(ctx), ctx, vaultUtxo, redeemers.claim(attestations))
    .txIn(receiptUtxo.input.txHash, receiptUtxo.input.outputIndex, receiptUtxo.output.amount, receiptUtxo.output.address)
    .invalidBefore(slot(ctx, lower))
    .invalidHereafter(slot(ctx, nowMs + 600_000n));
  if (vested < d.total) {
    b = b
      .txOut(vaultUtxo.output.address, [{ unit: 'lovelace', quantity: (lovelaceOf(vaultUtxo) - amount).toString() }])
      .txOutInlineDatumValue(vaultDatumToData({ ...d, released: vested }), 'Mesh');
  }
  return { tx: await finish(b, ctx), amount, period: periodIndex(d, lower) };
}

export async function buildTopUp(ctx: Ctx, vaultUtxo: UTxO, d: VaultDatum, add: bigint): Promise<string> {
  return finish(
    spendVault(builder(ctx), ctx, vaultUtxo, redeemers.topUp())
      .txOut(vaultUtxo.output.address, [{ unit: 'lovelace', quantity: (lovelaceOf(vaultUtxo) + add).toString() }])
      .txOutInlineDatumValue(vaultDatumToData({ ...d, total: d.total + add }), 'Mesh'),
    ctx,
  );
}

/** Auto-stake: withdraw this vault's staking rewards INTO the vault (compounding). */
export async function buildCompound(ctx: Ctx, vaultUtxo: UTxO, d: VaultDatum, rewards: bigint): Promise<string> {
  if (rewards <= 0n) throw new Error('no rewards yet');
  const vault = vaultScript(ctx.blueprint, 0);
  const stake = stakeScript(ctx.blueprint, vault.hash, d.receiptPolicy, d.vaultId, 0);
  return finish(
    spendVault(builder(ctx), ctx, vaultUtxo, redeemers.topUp())
      .withdrawalPlutusScriptV3()
      .withdrawal(stake.rewardAddress, rewards.toString())
      .withdrawalScript(stake.cbor)
      .withdrawalRedeemerValue(redeemers.mintReceipt(), 'Mesh')
      .txOut(vaultUtxo.output.address, [{ unit: 'lovelace', quantity: (lovelaceOf(vaultUtxo) + rewards).toString() }])
      .txOutInlineDatumValue(vaultDatumToData({ ...d, total: d.total + rewards }), 'Mesh'),
    ctx,
  );
}

/** Receipt holder (re)chooses the stake pool. */
export async function buildDelegate(ctx: Ctx, d: VaultDatum, receiptUtxo: UTxO, poolId: string): Promise<string> {
  const vault = vaultScript(ctx.blueprint, 0);
  const stake = stakeScript(ctx.blueprint, vault.hash, d.receiptPolicy, d.vaultId, 0);
  return finish(
    builder(ctx)
      .txIn(receiptUtxo.input.txHash, receiptUtxo.input.outputIndex, receiptUtxo.output.amount, receiptUtxo.output.address)
      .delegateStakeCertificate(stake.rewardAddress, poolId)
      .certificateScript(stake.cbor, 'V3')
      .certificateRedeemerValue(redeemers.mintReceipt(), 'Mesh'),
    ctx,
  );
}

/**
 * Collect council signatures: each guardian signs the SAME intent at its own
 * on-chain next_leaf. (In production each guardian signs on their own phone
 * and sends the signature; here the keys are passed in for the CLI/demo.)
 */
export function councilSign(d: VaultDatum, msg: Uint8Array, signers: { index: number; key: XmssKeyPair }[]): GuardianSig[] {
  return signers.map(({ index, key }) => {
    const g = d.guardians[index];
    if (!g) throw new Error(`no guardian ${index}`);
    if (toHex(key.publicKey.root) !== g.root) throw new Error(`key does not match guardian ${index}`);
    return { index, sig: xmssSign(key, g.nextLeaf, msg) };
  });
}

const advance = (d: VaultDatum, sigs: GuardianSig[]) =>
  d.guardians.map((g, i) => (sigs.some((s) => s.index === i) ? { ...g, nextLeaf: g.nextLeaf + 1 } : g));

export async function buildCouncilCancel(ctx: Ctx, vaultUtxo: UTxO, d: VaultDatum, signers: { index: number; key: XmssKeyPair }[], destAddress: string, nowMs = BigInt(Date.now())) {
  const dest = deserializeAddress(destAddress).pubKeyHash;
  const sigs = councilSign(d, cancelIntent(d.vaultId, dest), signers);
  const lower = nowMs - 60_000n;
  const vested = vestedAt({ ...d }, lower);
  const unvested = d.total - vested;
  const closing = vested <= d.released;
  let b = spendVault(builder(ctx), ctx, vaultUtxo, redeemers.cancel(dest, sigs))
    .invalidBefore(slot(ctx, lower))
    .invalidHereafter(slot(ctx, nowMs + 600_000n));
  if (closing) {
    b = b.txOut(destAddress, [{ unit: 'lovelace', quantity: lovelaceOf(vaultUtxo).toString() }]);
  } else {
    b = b
      .txOut(destAddress, [{ unit: 'lovelace', quantity: unvested.toString() }])
      .txOut(vaultUtxo.output.address, [{ unit: 'lovelace', quantity: (lovelaceOf(vaultUtxo) - unvested).toString() }])
      .txOutInlineDatumValue(vaultDatumToData({ ...d, total: vested, guardians: advance(d, sigs) }), 'Mesh');
  }
  return finish(b, ctx);
}

export async function buildGuardianRotate(ctx: Ctx, vaultUtxo: UTxO, d: VaultDatum, index: number, current: XmssKeyPair, next: GuardianKey) {
  const g = d.guardians[index];
  if (!g) throw new Error(`no guardian ${index}`);
  const sig = xmssSign(current, g.nextLeaf, rotateIntent(d.vaultId, index, next.root, next.seed, next.height));
  const guardians = d.guardians.map((x, i) => (i === index ? { ...next, nextLeaf: 0 } : x));
  return finish(
    spendVault(builder(ctx), ctx, vaultUtxo, redeemers.rotate(index, next.root, next.seed, next.height, sig))
      .txOut(vaultUtxo.output.address, [{ unit: 'lovelace', quantity: lovelaceOf(vaultUtxo).toString() }])
      .txOutInlineDatumValue(vaultDatumToData({ ...d, guardians }), 'Mesh'),
    ctx,
  );
}

/** Social recovery: >= threshold guardians install a new key for guardian `index`. */
export async function buildSocialRecovery(ctx: Ctx, vaultUtxo: UTxO, d: VaultDatum, index: number, next: GuardianKey, signers: { index: number; key: XmssKeyPair }[]) {
  const sigs = councilSign(d, replaceIntent(d.vaultId, index, next.root, next.seed, next.height), signers);
  const guardians = advance(d, sigs).map((x, i) => (i === index ? { ...next, nextLeaf: 0 } : x));
  return finish(
    spendVault(builder(ctx), ctx, vaultUtxo, redeemers.replace(index, next.root, next.seed, next.height, sigs))
      .txOut(vaultUtxo.output.address, [{ unit: 'lovelace', quantity: lovelaceOf(vaultUtxo).toString() }])
      .txOutInlineDatumValue(vaultDatumToData({ ...d, guardians }), 'Mesh'),
    ctx,
  );
}

// ---- donor drip pool ---------------------------------------------------------

export async function buildCreateFund(ctx: Ctx, d: Omit<FundDatum, 'members' | 'vaultHash'>, initial: bigint): Promise<string> {
  const fund = fundScript(ctx.blueprint, 0);
  const datum: FundDatum = { ...d, vaultHash: vaultScript(ctx.blueprint, 0).hash, members: [] };
  return finish(
    builder(ctx).txOut(fund.address, [{ unit: 'lovelace', quantity: initial.toString() }]).txOutInlineDatumValue(fundDatumToData(datum), 'Mesh'),
    ctx,
  );
}

function spendFund(b: MeshTxBuilder, ctx: Ctx, fundUtxo: UTxO, redeemer: ReturnType<typeof redeemers.fund.donate>) {
  return b
    .spendingPlutusScriptV3()
    .txIn(fundUtxo.input.txHash, fundUtxo.input.outputIndex, fundUtxo.output.amount, fundUtxo.output.address)
    .txInInlineDatumPresent()
    .txInRedeemerValue(redeemer, 'Mesh')
    .txInScript(fundScript(ctx.blueprint, 0).cbor);
}

export async function buildDonate(ctx: Ctx, fundUtxo: UTxO, d: FundDatum, amount: bigint): Promise<string> {
  return finish(
    spendFund(builder(ctx), ctx, fundUtxo, redeemers.fund.donate())
      .txOut(fundUtxo.output.address, [{ unit: 'lovelace', quantity: (lovelaceOf(fundUtxo) + amount).toString() }])
      .txOutInlineDatumValue(fundDatumToData(d), 'Mesh'),
    ctx,
  );
}

export async function buildEnroll(ctx: Ctx, fundUtxo: UTxO, d: FundDatum, vaultId: string, nowMs = BigInt(Date.now())): Promise<string> {
  const lower = nowMs - 60_000n;
  return finish(
    spendFund(builder(ctx), ctx, fundUtxo, redeemers.fund.enroll(vaultId))
      .requiredSignerHash(d.manager)
      .invalidBefore(slot(ctx, lower))
      .txOut(fundUtxo.output.address, [{ unit: 'lovelace', quantity: lovelaceOf(fundUtxo).toString() }])
      .txOutInlineDatumValue(fundDatumToData({ ...d, members: [...d.members, { vaultId, paid: 0n, joinedMs: lower }] }), 'Mesh'),
    ctx,
  );
}

/** Anyone can crank a monthly drip from the pool into an enrolled vault. */
export async function buildDrip(ctx: Ctx, fundUtxo: UTxO, d: FundDatum, index: number, vaultUtxo: UTxO, vd: VaultDatum, nowMs = BigInt(Date.now())) {
  const m = d.members[index];
  if (!m || m.vaultId !== vd.vaultId) throw new Error('vault is not that pool member');
  const lower = nowMs - 60_000n;
  const owed = (periodIndex({ startMs: m.joinedMs, periodMs: d.periodMs }, lower) + 1n) * d.perPeriod - m.paid;
  const available = lovelaceOf(fundUtxo) - 2_000_000n;
  const amount = owed < available ? owed : available;
  if (amount <= 0n) throw new Error('nothing to drip yet');
  const members = d.members.map((x, i) => (i === index ? { ...x, paid: x.paid + amount } : x));
  let b = spendFund(builder(ctx), ctx, fundUtxo, redeemers.fund.drip(index));
  b = spendVault(b, ctx, vaultUtxo, redeemers.topUp())
    .invalidBefore(slot(ctx, lower))
    .txOut(fundUtxo.output.address, [{ unit: 'lovelace', quantity: (lovelaceOf(fundUtxo) - amount).toString() }])
    .txOutInlineDatumValue(fundDatumToData({ ...d, members }), 'Mesh')
    .txOut(vaultUtxo.output.address, [{ unit: 'lovelace', quantity: (lovelaceOf(vaultUtxo) + amount).toString() }])
    .txOutInlineDatumValue(vaultDatumToData({ ...vd, total: vd.total + amount }), 'Mesh');
  return { tx: await finish(b, ctx), amount };
}
