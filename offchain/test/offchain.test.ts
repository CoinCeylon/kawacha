import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { deserializeDatum, serializeData } from '@meshsdk/core';
import { vaultScript, receiptScript, drawScript, fundScript, stakeScript, vaultAddress, vaultDatumToData, vaultDatumFromJson, fundDatumToData, fundDatumFromJson, vaultIdFor, redeemers, ADA, USDM_MAINNET, unitOf, parseNetwork, type VaultDatum, type FundDatum, type Blueprint } from '../src/index.js';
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
  guardians: [
    { root: 'e1'.repeat(32), seed: '2b'.repeat(32), height: 8, nextLeaf: 0 },
    { root: 'e2'.repeat(32), seed: '2c'.repeat(32), height: 8, nextLeaf: 3 },
    { root: 'e3'.repeat(32), seed: '2d'.repeat(32), height: 4, nextLeaf: 1 },
  ],
  guardianThreshold: 2,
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
    expect(fundScript(bp).address.startsWith('addr_test1w')).toBe(true);
  });
  it('auto-stake: every vault gets its OWN staking credential and a staked address', () => {
    const v = vaultScript(bp);
    const a = stakeScript(bp, v.hash, 'bb'.repeat(28), 'a1'.repeat(32));
    const b = stakeScript(bp, v.hash, 'bb'.repeat(28), 'b2'.repeat(32));
    expect(a.hash).not.toBe(b.hash);
    expect(a.rewardAddress.startsWith('stake_test1')).toBe(true);
    const addr = vaultAddress(bp, a.hash);
    expect(addr.startsWith('addr_test1x')).toBe(true); // script payment + script stake
    expect(addr).not.toBe(v.address);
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
    expect(vaultDatumFromJson(deserializeDatum(cbor))).toEqual({ ...sample, asset: ADA });
  });
  it('dollar vault datum keeps its stablecoin reference', () => {
    const usd = { ...sample, asset: USDM_MAINNET };
    expect(vaultDatumFromJson(deserializeDatum(serializeData(vaultDatumToData(usd), 'Mesh')))).toEqual(usd);
    expect(unitOf(USDM_MAINNET)).toBe('c48cbb3d5e57ed56e276bc45f99ab39abe94e6cd7ac39fb402da47ad0014df105553444d');
  });
  it('2-of-3 council cancel redeemer carries two quantum-safe signatures (~4.7 KB)', () => {
    const msg = cancelIntent(sample.vaultId, '11'.repeat(28));
    const sigs = [0, 2].map((i) => ({ index: i, sig: xmssSign(xmssKeygen(H(new Uint8Array([i])), H(new Uint8Array([9])), 4), 0, msg) }));
    const cbor = serializeData(redeemers.cancel('11'.repeat(28), sigs), 'Mesh');
    expect(cbor.length / 2).toBeGreaterThan(4400);
    expect(cbor.length / 2).toBeLessThan(5200);
  });
  it('fund datum round-trips through CBOR', () => {
    const f: FundDatum = { manager: '0e'.repeat(28), vaultHash: 'aa'.repeat(28), perPeriod: 10_000_000n, periodMs: 2_592_000_000n, members: [{ vaultId: 'a1'.repeat(32), paid: 30_000_000n, joinedMs: 1_766_000_000_000n }] };
    expect(fundDatumFromJson(deserializeDatum(serializeData(fundDatumToData(f), 'Mesh')))).toEqual({ ...f, asset: ADA });
  });
});

// Filled in from the TypeScript implementation; receipt.ak asserts the same value.
const VAULT_ID_FOR_SEED_0404_3 = '1898d2ff2487e4fc73336d0c607fd407ec569770208aa8d1b243c86484ac0bc4';

describe('network guard (UniHack: testnet only)', () => {
  it('defaults to preprod and refuses mainnet without the explicit acknowledgement', () => {
    expect(parseNetwork(undefined)).toBe('preprod');
    expect(parseNetwork('preview')).toBe('preview');
    expect(() => parseNetwork('mainnet', {})).toThrow(/testnet-only/);
    expect(parseNetwork('mainnet', { KAWACHA_ALLOW_MAINNET: 'I_UNDERSTAND_UNAUDITED_REAL_FUNDS' })).toBe('mainnet');
  });
});

describe('chain provider (Blockfrost closed new sign-ups → Koios by default)', () => {
  it('uses Koios with no key, Blockfrost only when asked or when an old key is present', async () => {
    const { makeProvider } = await import('../src/provider.js');
    expect(makeProvider('preprod', {}).name).toBe('koios');
    expect(makeProvider('preprod', { BLOCKFROST_PROJECT_ID: 'preprodABC' }).name).toBe('blockfrost');
    expect(makeProvider('preprod', { BLOCKFROST_PROJECT_ID: 'preprodABC', KAWACHA_PROVIDER: 'koios' }).name).toBe('koios');
    expect(() => makeProvider('preprod', { KAWACHA_PROVIDER: 'blockfrost' })).toThrow(/BLOCKFROST_PROJECT_ID/);
    expect(() => makeProvider('preprod', { BLOCKFROST_PROJECT_ID: 'previewABC' })).toThrow(/another network/);
    expect(() => makeProvider('preprod', { KAWACHA_PROVIDER: 'maestro' })).toThrow();
  });
});

describe('Koios cost models', () => {
  it('maps Koios cost_models to Mesh [V1, V2, V3] lists and rejects malformed data', async () => {
    const { costModelsFromKoios } = await import('../src/provider.js');
    expect(costModelsFromKoios({ PlutusV1: [1, 2], PlutusV2: [3], PlutusV3: [4, 5, 6] })).toEqual([[1, 2], [3], [4, 5, 6]]);
    expect(costModelsFromKoios('{"PlutusV1":[1],"PlutusV2":[2],"PlutusV3":[3]}')).toEqual([[1], [2], [3]]);
    expect(costModelsFromKoios({ 'plutus:v1': [7], 'plutus:v2': [8], 'plutus:v3': [9] })).toEqual([[7], [8], [9]]);
    expect(() => costModelsFromKoios({ PlutusV1: { a: 1 }, PlutusV2: [1], PlutusV3: [1] })).toThrow();
  });
});

describe('provider cache (faucet batch transactions are too big to re-fetch)', () => {
  it('answers known UTxOs locally, without touching the network', async () => {
    const { makeProvider } = await import('../src/provider.js');
    const prov = makeProvider('preprod', {});
    const u = { input: { txHash: 'fa'.repeat(32), outputIndex: 7 }, output: { address: 'addr_test1xyz', amount: [{ unit: 'lovelace', quantity: '10000000000' }] } };
    prov.remember([u]);
    expect(await prov.fetcher.fetchUTxOs('fa'.repeat(32), 7)).toEqual([u]);
    expect(await prov.fetcher.fetchUTxOs('fa'.repeat(32))).toEqual([u]);
    expect(typeof (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest).toBe('function');
  });
});

describe('execution budget safety margin', () => {
  it('adds 5% (+constant) and never exceeds the protocol limits', async () => {
    const { withMargin } = await import('../src/provider.js');
    const [a] = withMargin([{ tag: 'SPEND', index: 0, budget: { mem: 7_160_000, steps: 2_290_000_000 } }]);
    expect(a!.budget.steps).toBe(Math.ceil(2_290_000_000 * 1.05) + 1_000_000);
    expect(a!.budget.mem).toBe(Math.ceil(7_160_000 * 1.05) + 10_000);
    const [b] = withMargin([{ tag: 'SPEND', index: 0, budget: { mem: 13_900_000, steps: 9_900_000_000 } }]);
    expect(b!.budget).toEqual({ mem: 14_000_000, steps: 10_000_000_000 });
  });
});

describe('error classification (a lost reply must never look like a rejection)', () => {
  it('reads circular errors and separates script failures, ledger rejections and network trouble', async () => {
    const { errorText, isScriptFailure, isLedgerRejection } = await import('../src/provider.js');
    const circ: Record<string, unknown> = { a: 1 };
    circ.self = circ;
    expect(typeof errorText(circ)).toBe('string');
    expect(isScriptFailure(new Error('{"code":3010,"message":"Some scripts of the transactions terminated with error(s)."}'))).toBe(true);
    expect(isLedgerRejection(new Error('{"tag":"TxSubmitFail","error":["ConwayUtxowFailure (...)"]}'))).toBe(true);
    const net = new TypeError('Converting circular structure to JSON');
    expect(isScriptFailure(net) || isLedgerRejection(net)).toBe(false);
  });
});
