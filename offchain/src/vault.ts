/**
 * Transaction builders for every vault action. Each returns an UNSIGNED
 * transaction (CBOR hex); the user's own wallet (Lace / Eternl via CIP-30)
 * signs it, so this code never sees a private key.
 */
import {
  MeshTxBuilder,
  SLOT_CONFIG_NETWORK,
  deserializeAddress,
  serializeData,
  unixTimeToEnclosingSlot,
  type IEvaluator,
  type IFetcher,
  type UTxO,
} from '@meshsdk/core';
import { vestedAt, periodIndex, cancelIntent, rotateIntent, type Attestation } from '@kawacha/core';
import { xmssSign, type XmssKeyPair } from '@kawacha/pq';
import { receiptScript, vaultScript, type Blueprint } from './blueprint.js';
import { redeemers, vaultDatumToData, type VaultDatum } from './datum.js';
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

function builder(ctx: Ctx): MeshTxBuilder {
  return new MeshTxBuilder({ fetcher: ctx.fetcher, evaluator: ctx.evaluator, verbose: false });
}

/** Mirror of validators/receipt.ak `vault_id_for`. */
export function vaultIdFor(seedTxHash: string, seedIndex: number): string {
  const idx = new Uint8Array([(seedIndex >> 8) & 0xff, seedIndex & 0xff]);
  return bytesToHex(blake2b(concatBytes(hexToBytes(seedTxHash), idx), { dkLen: 32 }));
}

export interface CreateVaultParams {
  beneficiaryAddress: string;
  total: bigint;
  tranche: bigint;
  startMs: bigint;
  periodMs: bigint;
  mode: 0 | 1;
  /** quantum-safe guardian key (omit for an irrevocable vault) */
  guardian?: { root: string; seed: string; height: number };
  attesters?: string[];
  threshold?: number;
  beneficiaryTag?: string;
  /** min-UTxO reserve kept in the vault, returned on the last claim */
  reserve?: bigint;
}

export async function buildCreateVault(ctx: Ctx, p: CreateVaultParams): Promise<{ tx: string; vaultId: string; policyId: string; datum: VaultDatum }> {
  const seed = ctx.walletUtxos[0];
  if (!seed) throw new Error('wallet has no UTxOs');
  const vault = vaultScript(ctx.blueprint, 0);
  const receipt = receiptScript(ctx.blueprint, vault.hash, seed.input.txHash, seed.input.outputIndex);
  const vaultId = vaultIdFor(seed.input.txHash, seed.input.outputIndex);
  const zero32 = '00'.repeat(32);
  const datum: VaultDatum = {
    receiptPolicy: receipt.hash,
    vaultId,
    total: p.total,
    released: 0n,
    tranche: p.tranche,
    startMs: p.startMs,
    periodMs: p.periodMs,
    mode: p.mode,
    pqRoot: p.guardian?.root ?? zero32,
    pqSeed: p.guardian?.seed ?? zero32,
    pqHeight: p.guardian?.height ?? 0,
    pqNextLeaf: 0,
    attesters: p.attesters ?? [],
    threshold: p.threshold ?? 0,
    beneficiaryTag: p.beneficiaryTag ?? '',
  };
  const lock = p.total + (p.reserve ?? 2_000_000n);
  const tx = await builder(ctx)
    .txIn(seed.input.txHash, seed.input.outputIndex, seed.output.amount, seed.output.address)
    .mintPlutusScriptV3()
    .mint('1', receipt.hash, vaultId)
    .mintingScript(receipt.cbor)
    .mintRedeemerValue(redeemers.mintReceipt(), 'Mesh')
    .txOut(vault.address, [{ unit: 'lovelace', quantity: lock.toString() }])
    .txOutInlineDatumValue(vaultDatumToData(datum), 'Mesh')
    .txOut(p.beneficiaryAddress, [
      { unit: 'lovelace', quantity: '2000000' },
      { unit: receipt.hash + vaultId, quantity: '1' },
    ])
    .txInCollateral(ctx.collateral.input.txHash, ctx.collateral.input.outputIndex, ctx.collateral.output.amount, ctx.collateral.output.address)
    .changeAddress(ctx.changeAddress)
    .selectUtxosFrom(ctx.walletUtxos)
    .complete();
  return { tx, vaultId, policyId: receipt.hash, datum };
}

function lovelaceOf(u: UTxO): bigint {
  return BigInt(u.output.amount.find((a) => a.unit === 'lovelace')?.quantity ?? '0');
}

function spendVault(b: MeshTxBuilder, ctx: Ctx, vaultUtxo: UTxO, redeemer: ReturnType<typeof redeemers.topUp>) {
  const vault = vaultScript(ctx.blueprint, 0);
  return b
    .spendingPlutusScriptV3()
    .txIn(vaultUtxo.input.txHash, vaultUtxo.input.outputIndex, vaultUtxo.output.amount, vaultUtxo.output.address)
    .txInInlineDatumPresent()
    .txInRedeemerValue(redeemer, 'Mesh')
    .txInScript(vault.cbor);
}

export async function buildClaim(
  ctx: Ctx,
  vaultUtxo: UTxO,
  d: VaultDatum,
  receiptUtxo: UTxO,
  attestations: Attestation[],
  nowMs = BigInt(Date.now()),
): Promise<{ tx: string; amount: bigint; period: bigint }> {
  // Validity starts slightly in the past so the tx is valid on submission.
  const lower = nowMs - 60_000n;
  const vested = vestedAt({ total: d.total, tranche: d.tranche, startMs: d.startMs, periodMs: d.periodMs, mode: d.mode }, lower);
  const amount = vested - d.released;
  if (amount <= 0n) throw new Error('nothing to claim yet');
  const vault = vaultScript(ctx.blueprint, 0);
  let b = spendVault(builder(ctx), ctx, vaultUtxo, redeemers.claim(attestations))
    .txIn(receiptUtxo.input.txHash, receiptUtxo.input.outputIndex, receiptUtxo.output.amount, receiptUtxo.output.address)
    .invalidBefore(unixTimeToEnclosingSlot(Number(lower), slotCfg(ctx.network)))
    .invalidHereafter(unixTimeToEnclosingSlot(Number(nowMs + 600_000n), slotCfg(ctx.network)));
  if (vested < d.total) {
    b = b
      .txOut(vault.address, [{ unit: 'lovelace', quantity: (lovelaceOf(vaultUtxo) - amount).toString() }])
      .txOutInlineDatumValue(vaultDatumToData({ ...d, released: vested }), 'Mesh');
  }
  const tx = await b
    .txInCollateral(ctx.collateral.input.txHash, ctx.collateral.input.outputIndex, ctx.collateral.output.amount, ctx.collateral.output.address)
    .changeAddress(ctx.changeAddress)
    .selectUtxosFrom(ctx.walletUtxos)
    .complete();
  return { tx, amount, period: periodIndex(d, lower) };
}

export async function buildTopUp(ctx: Ctx, vaultUtxo: UTxO, d: VaultDatum, add: bigint): Promise<string> {
  const vault = vaultScript(ctx.blueprint, 0);
  return spendVault(builder(ctx), ctx, vaultUtxo, redeemers.topUp())
    .txOut(vault.address, [{ unit: 'lovelace', quantity: (lovelaceOf(vaultUtxo) + add).toString() }])
    .txOutInlineDatumValue(vaultDatumToData({ ...d, total: d.total + add }), 'Mesh')
    .txInCollateral(ctx.collateral.input.txHash, ctx.collateral.input.outputIndex, ctx.collateral.output.amount, ctx.collateral.output.address)
    .changeAddress(ctx.changeAddress)
    .selectUtxosFrom(ctx.walletUtxos)
    .complete();
}

/** Guardian cancel, authorised by a quantum-safe XMSS signature at d.pqNextLeaf. */
export async function buildGuardianCancel(
  ctx: Ctx,
  vaultUtxo: UTxO,
  d: VaultDatum,
  guardian: XmssKeyPair,
  destAddress: string,
  nowMs = BigInt(Date.now()),
): Promise<string> {
  const dest = deserializeAddress(destAddress).pubKeyHash;
  const sig = xmssSign(guardian, d.pqNextLeaf, cancelIntent(d.vaultId, dest));
  const lower = nowMs - 60_000n;
  const vested = vestedAt({ ...d }, lower);
  const unvested = d.total - vested;
  const closing = vested <= d.released;
  const vault = vaultScript(ctx.blueprint, 0);
  let b = spendVault(builder(ctx), ctx, vaultUtxo, redeemers.cancel(dest, sig))
    .invalidBefore(unixTimeToEnclosingSlot(Number(lower), slotCfg(ctx.network)))
    .invalidHereafter(unixTimeToEnclosingSlot(Number(nowMs + 600_000n), slotCfg(ctx.network)));
  if (closing) {
    b = b.txOut(destAddress, [{ unit: 'lovelace', quantity: lovelaceOf(vaultUtxo).toString() }]);
  } else {
    b = b
      .txOut(destAddress, [{ unit: 'lovelace', quantity: unvested.toString() }])
      .txOut(vault.address, [{ unit: 'lovelace', quantity: (lovelaceOf(vaultUtxo) - unvested).toString() }])
      .txOutInlineDatumValue(vaultDatumToData({ ...d, total: vested, pqNextLeaf: d.pqNextLeaf + 1 }), 'Mesh');
  }
  return b
    .txInCollateral(ctx.collateral.input.txHash, ctx.collateral.input.outputIndex, ctx.collateral.output.amount, ctx.collateral.output.address)
    .changeAddress(ctx.changeAddress)
    .selectUtxosFrom(ctx.walletUtxos)
    .complete();
}

export async function buildGuardianRotate(
  ctx: Ctx,
  vaultUtxo: UTxO,
  d: VaultDatum,
  current: XmssKeyPair,
  next: { root: string; seed: string; height: number },
): Promise<string> {
  const sig = xmssSign(current, d.pqNextLeaf, rotateIntent(d.vaultId, next.root, next.seed, next.height));
  const vault = vaultScript(ctx.blueprint, 0);
  return spendVault(builder(ctx), ctx, vaultUtxo, redeemers.rotate(next.root, next.seed, next.height, sig))
    .txOut(vault.address, [{ unit: 'lovelace', quantity: lovelaceOf(vaultUtxo).toString() }])
    .txOutInlineDatumValue(
      vaultDatumToData({ ...d, pqRoot: next.root, pqSeed: next.seed, pqHeight: next.height, pqNextLeaf: 0 }),
      'Mesh',
    )
    .txInCollateral(ctx.collateral.input.txHash, ctx.collateral.input.outputIndex, ctx.collateral.output.amount, ctx.collateral.output.address)
    .changeAddress(ctx.changeAddress)
    .selectUtxosFrom(ctx.walletUtxos)
    .complete();
}

export { serializeData };
