/**
 * Transaction builders for every vault, staking and pool action. Each returns
 * an UNSIGNED transaction (CBOR hex); the user's own wallet (Lace / Eternl
 * via CIP-30) signs it, so this code never sees a private key.
 */
import {
  ForgeScript,
  MeshTxBuilder,
  getOutputMinLovelace,
  SLOT_CONFIG_NETWORK,
  slotToBeginUnixTime,
  resolveScriptHash,
  type Asset,
  type Protocol,
  deserializeAddress,
  unixTimeToEnclosingSlot,
  type IEvaluator,
  type IFetcher,
  type UTxO,
} from '@meshsdk/core';
import { vestedAt, periodIndex, cancelIntent, rotateIntent, replaceIntent, type Attestation } from '@kawacha/core';
import { xmssSign, toHex, type XmssKeyPair } from '@kawacha/pq';
import { receiptScript, stakeScript, vaultAddress, vaultScript, fundScript, type Blueprint } from './blueprint.js';
import {
  ADA,
  isAda,
  redeemers,
  unitOf,
  vaultDatumToData,
  fundDatumToData,
  type AssetRef,
  type VaultDatum,
  type FundDatum,
  type GuardianSig,
} from './datum.js';
import { NETWORKS, type Network } from './network.js';
import { blake2b } from '@noble/hashes/blake2.js';
import { hexToBytes, bytesToHex, concatBytes } from '@noble/hashes/utils.js';

export type { Network } from './network.js';

export interface Ctx {
  blueprint: Blueprint;
  network: Network;
  fetcher: IFetcher;
  evaluator?: IEvaluator;
  /** wallet UTxOs, change address, and one ADA-only UTxO for collateral */
  walletUtxos: UTxO[];
  changeAddress: string;
  collateral: UTxO;
  /** live network protocol parameters (fees, min-UTxO); Mesh defaults when omitted */
  params?: Partial<Protocol>;
}

const slotCfg = (n: Network) => SLOT_CONFIG_NETWORK[n];
const net = (ctx: Ctx) => NETWORKS[ctx.network].id;

// ---- asset-generic value helpers ---------------------------------------------

/** Quantity of `asset` in a UTxO (ADA = lovelace). */
export function amountOf(u: UTxO, asset: AssetRef = ADA): bigint {
  const unit = unitOf(asset);
  return BigInt(u.output.amount.find((a) => a.unit === unit)?.quantity ?? '0');
}

/** The UTxO's full value with `asset` changed by `delta` (other tokens and the ADA reserve kept). */
export function valueWith(u: UTxO, asset: AssetRef, delta: bigint): Asset[] {
  const unit = unitOf(asset);
  let found = false;
  const out = u.output.amount.map((a) => {
    if (a.unit !== unit) return { ...a };
    found = true;
    return { unit, quantity: (BigInt(a.quantity) + delta).toString() };
  });
  if (!found) out.push({ unit, quantity: delta.toString() });
  return out.filter((a) => a.unit === 'lovelace' || BigInt(a.quantity) > 0n);
}

/** A payout of `amount` of `asset` (tokens ride with the ledger's min-ADA, added by Mesh). */
export function payment(asset: AssetRef, amount: bigint): Asset[] {
  return isAda(asset)
    ? [{ unit: 'lovelace', quantity: amount.toString() }]
    : [{ unit: unitOf(asset), quantity: amount.toString() }];
}
const slot = (ctx: Ctx, ms: bigint) => unixTimeToEnclosingSlot(Number(ms), slotCfg(ctx.network));

/**
 * The validity lower bound as the ledger will show it to the scripts: rounded
 * DOWN to the start of its slot. All "now" maths must use this, or a claim
 * built a few hundred ms after a period boundary disagrees with the chain.
 */
function lowerBound(ctx: Ctx, nowMs: bigint) {
  const s = slot(ctx, nowMs - 60_000n);
  return { slot: s, ms: BigInt(slotToBeginUnixTime(s, slotCfg(ctx.network))) };
}

function builder(ctx: Ctx): MeshTxBuilder {
  return new MeshTxBuilder({ fetcher: ctx.fetcher, evaluator: ctx.evaluator, params: ctx.params, verbose: false });
}

/**
 * Lift every output to the ledger's minimum ADA for its size:
 * (160 + serialized bytes) × coinsPerUTxOByte. Token vaults and pools carry
 * a large inline datum (the quantum-safe council keys), so a fixed 2 ADA
 * reserve is not enough. The validators only demand "at least", so adding
 * ADA from the wallet is always accepted.
 */
function ensureMinAda(b: MeshTxBuilder, ctx: Ctx): MeshTxBuilder {
  const mb = b as unknown as { queueAllLastItem: () => void; meshTxBuilderBody: { outputs: Parameters<typeof getOutputMinLovelace>[0][] } };
  mb.queueAllLastItem();
  const perByte = ctx.params?.coinsPerUtxoSize ?? 4310;
  for (const o of mb.meshTxBuilderBody.outputs) {
    for (let pass = 0; pass < 2; pass++) {
      const min = getOutputMinLovelace(o, perByte);
      const l = o.amount.find((a) => a.unit === 'lovelace' || a.unit === '');
      if (!l) o.amount.unshift({ unit: 'lovelace', quantity: min.toString() });
      else if (BigInt(l.quantity) < min) l.quantity = min.toString();
    }
  }
  return b;
}

function finish(b: MeshTxBuilder, ctx: Ctx): Promise<string> {
  return ensureMinAda(b, ctx)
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

/** The vault id buildCreateVault will use with this ctx (seed = first wallet UTxO). Derive guardian keys from it. */
export function nextVaultId(ctx: Ctx): string {
  const seed = ctx.walletUtxos[0];
  if (!seed) throw new Error('wallet has no UTxOs');
  return vaultIdFor(seed.input.txHash, seed.input.outputIndex);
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
  /** What the vault holds: ADA (default) or a stablecoin, e.g. USDM / the Preprod test dollar. */
  asset?: AssetRef;
}

export async function buildCreateVault(ctx: Ctx, p: CreateVaultParams) {
  const seed = ctx.walletUtxos[0];
  if (!seed) throw new Error('wallet has no UTxOs');
  const vault = vaultScript(ctx.blueprint, net(ctx));
  const receipt = receiptScript(ctx.blueprint, vault.hash, seed.input.txHash, seed.input.outputIndex);
  const vaultId = vaultIdFor(seed.input.txHash, seed.input.outputIndex);
  const stake = stakeScript(ctx.blueprint, vault.hash, receipt.hash, vaultId, net(ctx));
  const address = vaultAddress(ctx.blueprint, stake.hash, net(ctx));
  const guardians = p.guardians ?? [];
  const asset = p.asset ?? ADA;
  const datum: VaultDatum = {
    receiptPolicy: receipt.hash,
    vaultId,
    asset,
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
  const reserve = p.reserve ?? 2_000_000n;
  const lock: Asset[] = isAda(asset)
    ? [{ unit: 'lovelace', quantity: (p.total + reserve).toString() }]
    : [
        { unit: 'lovelace', quantity: reserve.toString() },
        { unit: unitOf(asset), quantity: p.total.toString() },
      ];
  let b = builder(ctx)
    .txIn(seed.input.txHash, seed.input.outputIndex, seed.output.amount, seed.output.address)
    .mintPlutusScriptV3()
    .mint('1', receipt.hash, vaultId)
    .mintingScript(receipt.cbor)
    .mintRedeemerValue(redeemers.mintReceipt(), 'Mesh')
    .txOut(address, lock)
    .txOutInlineDatumValue(vaultDatumToData(datum), 'Mesh')
    .txOut(p.beneficiaryAddress, [
      { unit: 'lovelace', quantity: '2000000' },
      { unit: receipt.hash + vaultId, quantity: '1' },
    ]);
  if (p.stakePool && isAda(asset)) {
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

const lovelaceOf = (u: UTxO) => amountOf(u, ADA);
const assetOf = (d: { asset?: AssetRef }) => d.asset ?? ADA;

function spendVault(b: MeshTxBuilder, ctx: Ctx, vaultUtxo: UTxO, redeemer: ReturnType<typeof redeemers.topUp>) {
  return b
    .spendingPlutusScriptV3()
    .txIn(vaultUtxo.input.txHash, vaultUtxo.input.outputIndex, vaultUtxo.output.amount, vaultUtxo.output.address)
    .txInInlineDatumPresent()
    .txInRedeemerValue(redeemer, 'Mesh')
    .txInScript(vaultScript(ctx.blueprint, net(ctx)).cbor);
}

/** The vesting period the chain will see for a claim built at `nowMs` (sign attestations for this). */
export function claimPeriod(ctx: Ctx, d: Pick<VaultDatum, 'startMs' | 'periodMs'>, nowMs = BigInt(Date.now())): bigint {
  return periodIndex(d, lowerBound(ctx, nowMs).ms);
}

export async function buildClaim(ctx: Ctx, vaultUtxo: UTxO, d: VaultDatum, receiptUtxo: UTxO, attestations: Attestation[], nowMs = BigInt(Date.now())) {
  const lb = lowerBound(ctx, nowMs);
  const lower = lb.ms;
  const vested = vestedAt({ total: d.total, tranche: d.tranche, startMs: d.startMs, periodMs: d.periodMs, mode: d.mode }, lower);
  const amount = vested - d.released;
  if (amount <= 0n) throw new Error('nothing to claim yet');
  let b = spendVault(builder(ctx), ctx, vaultUtxo, redeemers.claim(attestations))
    .txIn(receiptUtxo.input.txHash, receiptUtxo.input.outputIndex, receiptUtxo.output.amount, receiptUtxo.output.address)
    .invalidBefore(lb.slot)
    .invalidHereafter(slot(ctx, nowMs + 600_000n));
  if (vested < d.total) {
    b = b
      .txOut(vaultUtxo.output.address, valueWith(vaultUtxo, assetOf(d), -amount))
      .txOutInlineDatumValue(vaultDatumToData({ ...d, released: vested }), 'Mesh');
  }
  return { tx: await finish(b, ctx), amount, period: periodIndex(d, lower) };
}

export async function buildTopUp(ctx: Ctx, vaultUtxo: UTxO, d: VaultDatum, add: bigint): Promise<string> {
  return finish(
    spendVault(builder(ctx), ctx, vaultUtxo, redeemers.topUp())
      .txOut(vaultUtxo.output.address, valueWith(vaultUtxo, assetOf(d), add))
      .txOutInlineDatumValue(vaultDatumToData({ ...d, total: d.total + add }), 'Mesh'),
    ctx,
  );
}

/** Auto-stake: withdraw this vault's staking rewards INTO the vault (compounding). */
export async function buildCompound(ctx: Ctx, vaultUtxo: UTxO, d: VaultDatum, rewards: bigint): Promise<string> {
  if (rewards <= 0n) throw new Error('no rewards yet');
  if (!isAda(assetOf(d))) throw new Error('auto-stake compounding is for ADA vaults; dollar vaults keep their value instead');
  const vault = vaultScript(ctx.blueprint, net(ctx));
  const stake = stakeScript(ctx.blueprint, vault.hash, d.receiptPolicy, d.vaultId, net(ctx));
  return finish(
    spendVault(builder(ctx), ctx, vaultUtxo, redeemers.topUp())
      .withdrawalPlutusScriptV3()
      .withdrawal(stake.rewardAddress, rewards.toString())
      .withdrawalScript(stake.cbor)
      .withdrawalRedeemerValue(redeemers.mintReceipt(), 'Mesh')
      .txOut(vaultUtxo.output.address, valueWith(vaultUtxo, ADA, rewards))
      .txOutInlineDatumValue(vaultDatumToData({ ...d, total: d.total + rewards }), 'Mesh'),
    ctx,
  );
}

/** Receipt holder (re)chooses the stake pool. */
export async function buildDelegate(ctx: Ctx, d: VaultDatum, receiptUtxo: UTxO, poolId: string): Promise<string> {
  const vault = vaultScript(ctx.blueprint, net(ctx));
  const stake = stakeScript(ctx.blueprint, vault.hash, d.receiptPolicy, d.vaultId, net(ctx));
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
  const lb = lowerBound(ctx, nowMs);
  const vested = vestedAt({ ...d }, lb.ms);
  const unvested = d.total - vested;
  const closing = vested <= d.released;
  if (!closing && unvested <= 0n) {
    throw new Error('nothing left to stop: every coin in this vault has already vested to the beneficiary (the contract protects it, even from the council)');
  }
  let b = spendVault(builder(ctx), ctx, vaultUtxo, redeemers.cancel(dest, sigs))
    .invalidBefore(lb.slot)
    .invalidHereafter(slot(ctx, nowMs + 600_000n));
  if (closing) {
    b = b.txOut(destAddress, vaultUtxo.output.amount);
  } else {
    b = b
      .txOut(destAddress, payment(assetOf(d), unvested))
      .txOut(vaultUtxo.output.address, valueWith(vaultUtxo, assetOf(d), -unvested))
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
      .txOut(vaultUtxo.output.address, vaultUtxo.output.amount)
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
      .txOut(vaultUtxo.output.address, vaultUtxo.output.amount)
      .txOutInlineDatumValue(vaultDatumToData({ ...d, guardians }), 'Mesh'),
    ctx,
  );
}

// ---- donor drip pool ---------------------------------------------------------

export async function buildCreateFund(ctx: Ctx, d: Omit<FundDatum, 'members' | 'vaultHash'>, initial: bigint): Promise<string> {
  const fund = fundScript(ctx.blueprint, net(ctx));
  const asset = d.asset ?? ADA;
  const datum: FundDatum = { ...d, asset, vaultHash: vaultScript(ctx.blueprint, net(ctx)).hash, members: [] };
  const value: Asset[] = isAda(asset)
    ? [{ unit: 'lovelace', quantity: (initial + 2_000_000n).toString() }]
    : [
        { unit: 'lovelace', quantity: '2000000' },
        { unit: unitOf(asset), quantity: initial.toString() },
      ];
  return finish(builder(ctx).txOut(fund.address, value).txOutInlineDatumValue(fundDatumToData(datum), 'Mesh'), ctx);
}

function spendFund(b: MeshTxBuilder, ctx: Ctx, fundUtxo: UTxO, redeemer: ReturnType<typeof redeemers.fund.donate>) {
  return b
    .spendingPlutusScriptV3()
    .txIn(fundUtxo.input.txHash, fundUtxo.input.outputIndex, fundUtxo.output.amount, fundUtxo.output.address)
    .txInInlineDatumPresent()
    .txInRedeemerValue(redeemer, 'Mesh')
    .txInScript(fundScript(ctx.blueprint, net(ctx)).cbor);
}

export async function buildDonate(ctx: Ctx, fundUtxo: UTxO, d: FundDatum, amount: bigint): Promise<string> {
  return finish(
    spendFund(builder(ctx), ctx, fundUtxo, redeemers.fund.donate())
      .txOut(fundUtxo.output.address, valueWith(fundUtxo, assetOf(d), amount))
      .txOutInlineDatumValue(fundDatumToData(d), 'Mesh'),
    ctx,
  );
}

export async function buildEnroll(ctx: Ctx, fundUtxo: UTxO, d: FundDatum, vaultId: string, nowMs = BigInt(Date.now())): Promise<string> {
  const lb = lowerBound(ctx, nowMs);
  const lower = lb.ms;
  return finish(
    spendFund(builder(ctx), ctx, fundUtxo, redeemers.fund.enroll(vaultId))
      .requiredSignerHash(d.manager)
      .invalidBefore(lb.slot)
      .txOut(fundUtxo.output.address, fundUtxo.output.amount)
      .txOutInlineDatumValue(fundDatumToData({ ...d, members: [...d.members, { vaultId, paid: 0n, joinedMs: lower }] }), 'Mesh'),
    ctx,
  );
}

/** Anyone can crank a monthly drip from the pool into an enrolled vault. */
export async function buildDrip(ctx: Ctx, fundUtxo: UTxO, d: FundDatum, index: number, vaultUtxo: UTxO, vd: VaultDatum, nowMs = BigInt(Date.now())) {
  const m = d.members[index];
  if (!m || m.vaultId !== vd.vaultId) throw new Error('vault is not that pool member');
  const lb = lowerBound(ctx, nowMs);
  const lower = lb.ms;
  const owed = (periodIndex({ startMs: m.joinedMs, periodMs: d.periodMs }, lower) + 1n) * d.perPeriod - m.paid;
  const asset = assetOf(d);
  if (unitOf(asset) !== unitOf(assetOf(vd))) throw new Error('pool and vault hold different assets');
  const available = isAda(asset) ? lovelaceOf(fundUtxo) - 2_000_000n : amountOf(fundUtxo, asset);
  const amount = owed < available ? owed : available;
  if (amount <= 0n) throw new Error('nothing to drip yet');
  const members = d.members.map((x, i) => (i === index ? { ...x, paid: x.paid + amount } : x));
  let b = spendFund(builder(ctx), ctx, fundUtxo, redeemers.fund.drip(index));
  b = spendVault(b, ctx, vaultUtxo, redeemers.topUp())
    .invalidBefore(lb.slot)
    .txOut(fundUtxo.output.address, valueWith(fundUtxo, asset, -amount))
    .txOutInlineDatumValue(fundDatumToData({ ...d, members }), 'Mesh')
    .txOut(vaultUtxo.output.address, valueWith(vaultUtxo, asset, amount))
    .txOutInlineDatumValue(vaultDatumToData({ ...vd, total: vd.total + amount }), 'Mesh');
  return { tx: await finish(b, ctx), amount };
}

// ---- Preprod test dollar -------------------------------------------------------

/**
 * USDM exists on mainnet only, so for the testnet demo each team mints its own
 * "tUSD" (6 decimals) under a one-signature native script owned by the demo
 * wallet. The vault code is identical for real USDM: only the AssetRef changes.
 */
export const TEST_DOLLAR_NAME = Buffer.from('tUSD').toString('hex');

export function testDollar(ownerAddress: string): AssetRef & { script: string } {
  const script = ForgeScript.withOneSignature(ownerAddress);
  return { policy: resolveScriptHash(script), name: TEST_DOLLAR_NAME, script };
}

export async function buildMintTestDollars(ctx: Ctx, dollars: bigint) {
  if (ctx.network === 'mainnet') throw new Error('test dollars are for testnets only — use real USDM on mainnet');
  const t = testDollar(ctx.changeAddress);
  const qty = dollars * 1_000_000n;
  const tx = await builder(ctx)
    .mint(qty.toString(), t.policy, t.name)
    .mintingScript(t.script)
    .txOut(ctx.changeAddress, [
      { unit: 'lovelace', quantity: '2000000' },
      { unit: t.policy + t.name, quantity: qty.toString() },
    ])
    .changeAddress(ctx.changeAddress)
    .selectUtxosFrom(ctx.walletUtxos)
    .complete();
  return { tx, asset: { policy: t.policy, name: t.name } as AssetRef };
}
