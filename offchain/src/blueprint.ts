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

export function vaultScript(bp: Blueprint, networkId: 0 | 1 = 0): Script & { address: string } {
  const cbor = applyCborEncoding(find(bp, 'vault.vault.spend'));
  const hash = resolveScriptHash(cbor, 'V3');
  const { address } = serializePlutusScript({ code: cbor, version: 'V3' }, undefined, networkId);
  return { cbor, hash, address };
}

export function drawScript(bp: Blueprint, networkId: 0 | 1 = 0): Script & { address: string } {
  const cbor = applyCborEncoding(find(bp, 'draw.draw.spend'));
  const hash = resolveScriptHash(cbor, 'V3');
  const { address } = serializePlutusScript({ code: cbor, version: 'V3' }, undefined, networkId);
  return { cbor, hash, address };
}

/** One-shot receipt policy, parameterised by the vault hash and the seed UTxO. */
export function receiptScript(bp: Blueprint, vaultHash: string, seedTxHash: string, seedIndex: number): Script {
  const cbor = applyParamsToScript(find(bp, 'receipt.receipt.mint'), [vaultHash, mOutputReference(seedTxHash, seedIndex)], 'Mesh');
  return { cbor, hash: resolveScriptHash(cbor, 'V3') };
}
