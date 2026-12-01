import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { deserializeDatum, serializeData } from '@meshsdk/core';
import { vaultScript, receiptScript, drawScript, vaultDatumToData, vaultDatumFromJson, vaultIdFor, redeemers, type VaultDatum, type Blueprint } from '../src/index.js';
import { xmssKeygen, xmssSign, H } from '@kawacha/pq';
import { cancelIntent } from '@kawacha/core';

const bp: Blueprint = JSON.parse(readFileSync(new URL('../../contracts/cardano/plutus.json', import.meta.url), 'utf8'));

const sample: VaultDatum = {
  receiptPolicy: 'bb'.repeat(28),
  vaultId: 'f2'.repeat(32),
  total: 360_000_000n,
  released: 0n,
  tranche: 100_000_000n,
  startMs: 1_766_000_000_000n,
  periodMs: 2_592_000_000n,
  mode: 0,
  pqRoot: 'e1'.repeat(32),
  pqSeed: '2b'.repeat(32),
  pqHeight: 8,
  pqNextLeaf: 0,
  attesters: ['01'.repeat(32), '02'.repeat(32)],
  threshold: 2,
  beneficiaryTag: '74'.repeat(32),
};

describe('blueprint → scripts (offline)', () => {
  it('vault address is a Preprod script address and hash matches plutus.json', () => {
    const v = vaultScript(bp);
    expect(v.address.startsWith('addr_test1w')).toBe(true);
    expect(v.hash).toBe(bp.validators.find((x) => x.title === 'vault.vault.spend')!.hash);
    expect(drawScript(bp).hash).toHaveLength(56);
  });
  it('receipt policy is unique per seed UTxO', () => {
    const v = vaultScript(bp);
    const a = receiptScript(bp, v.hash, '04'.repeat(32), 3);
    const b = receiptScript(bp, v.hash, '04'.repeat(32), 4);
    expect(a.hash).not.toBe(b.hash);
  });
  it('vaultIdFor matches the Aiken receipt policy (cross-checked in receipt.ak)', () => {
    expect(vaultIdFor('04'.repeat(32), 3)).toBe(VAULT_ID_FOR_SEED_0404_3);
  });
});

describe('datum + redeemer encoding', () => {
  it('vault datum round-trips through CBOR', () => {
    const cbor = serializeData(vaultDatumToData(sample), 'Mesh');
    expect(vaultDatumFromJson(deserializeDatum(cbor))).toEqual(sample);
  });
  it('cancel redeemer carries a full quantum-safe signature (~2.3 KB)', () => {
    const kp = xmssKeygen(H(new Uint8Array([1])), H(new Uint8Array([2])), 4);
    const sig = xmssSign(kp, 0, cancelIntent(sample.vaultId, '11'.repeat(28)));
    const cbor = serializeData(redeemers.cancel('11'.repeat(28), sig), 'Mesh');
    expect(cbor.length / 2).toBeGreaterThan(2200);
    expect(cbor.length / 2).toBeLessThan(2600);
  });
});

// Filled in from the TypeScript implementation; receipt.ak asserts the same value.
const VAULT_ID_FOR_SEED_0404_3 = '1898d2ff2487e4fc73336d0c607fd407ec569770208aa8d1b243c86484ac0bc4';
