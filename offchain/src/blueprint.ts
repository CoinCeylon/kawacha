/**
 * Load the compiled Aiken validators (contracts/cardano/plutus.json) and
 * derive script hashes / addresses. Pure and offline: no network needed.
 */
import {
  applyCborEncoding,
  applyParamsToScript,
  mOutputReference,
  resolveScriptHash,
  serializePlutusScript,
  serializeRewardAddress,
} from '@meshsdk/core';

export interface Blueprint {
  validators: { title: string; compiledCode: string; hash: string }[];
}

function find(bp: Blueprint, title: string): string {
  const v = bp.validators.find((x) => x.title === title);
  if (!v) throw new Error(`validator ${title} not found in plutus.json — run \`aiken build\``);
  return v.compiledCode;
}

export interface Script {
  cbor: string;
  hash: string;
}

function plain(bp: Blueprint, title: string, networkId: 0 | 1): Script & { address: string } {
  const cbor = applyCborEncoding(find(bp, title));
  const hash = resolveScriptHash(cbor, 'V3');
  const { address } = serializePlutusScript({ code: cbor, version: 'V3' }, undefined, networkId);
  return { cbor, hash, address };
}

/** The vault script without a staking part (used for its hash). */
export const vaultScript = (bp: Blueprint, networkId: 0 | 1 = 0) => plain(bp, 'vault.vault.spend', networkId);
export const drawScript = (bp: Blueprint, networkId: 0 | 1 = 0) => plain(bp, 'draw.draw.spend', networkId);
export const fundScript = (bp: Blueprint, networkId: 0 | 1 = 0) => plain(bp, 'fund.fund.spend', networkId);

/** One-shot receipt policy, parameterised by the vault hash and the seed UTxO. */
export function receiptScript(bp: Blueprint, vaultHash: string, seedTxHash: string, seedIndex: number): Script {
  const cbor = applyParamsToScript(find(bp, 'receipt.receipt.mint'), [vaultHash, mOutputReference(seedTxHash, seedIndex)], 'Mesh');
  return { cbor, hash: resolveScriptHash(cbor, 'V3') };
}

/**
 * Per-vault auto-stake script (validators/stake.ak). Anyone can recompute this
 * from public data and check that a vault's staking credential is its own.
 */
export function stakeScript(bp: Blueprint, vaultHash: string, receiptPolicy: string, vaultId: string, networkId: 0 | 1 = 0): Script & { rewardAddress: string } {
  const cbor = applyParamsToScript(find(bp, 'stake.stake.publish'), [vaultHash, receiptPolicy, vaultId], 'Mesh');
  const hash = resolveScriptHash(cbor, 'V3');
  return { cbor, hash, rewardAddress: serializeRewardAddress(hash, true, networkId) as string };
}

/** Vault address = vault payment script + this vault's own staking script. */
export function vaultAddress(bp: Blueprint, stakeHash: string, networkId: 0 | 1 = 0): string {
  const v = vaultScript(bp, networkId);
  return serializePlutusScript({ code: v.cbor, version: 'V3' }, stakeHash, networkId, true).address;
}
