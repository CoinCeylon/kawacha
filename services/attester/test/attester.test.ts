import { describe, it, expect } from 'vitest';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeHandler } from '../src/server.js';
import { FileSource, StaticVaults, BlockfrostVaults, ChainVaults, recordFor } from '../src/sources.js';
import { attesterFromSeed, checkAttestations, toHex } from '@kawacha/core';
import { pureCircuits } from '@kawacha/midnight/managed/kawacha_eligibility/contract/index.js';

const vaultId = 'f2'.repeat(32);
const sk = new Uint8Array(32).fill(2);
const tag = toHex(pureCircuits.beneficiaryTag(pureCircuits.holderKey(sk), new Uint8Array(32).fill(0xf2)));
const nym4 = toHex(pureCircuits.monthlyPseudonym(sk, Uint8Array.from(Buffer.from(tag, 'hex')), 4n));
const dir = mkdtempSync(join(tmpdir(), 'kawacha-'));
const file = join(dir, 'eligibility.json');
writeFileSync(file, JSON.stringify([recordFor(tag, 4n, nym4)]));
const vaults = new StaticVaults({ 'aa#0': { vaultId, tag }, 'bb#0': { vaultId: 'b2'.repeat(32), tag: '00'.repeat(32) } });

describe('attester service (rotating pseudonyms)', () => {
  const seeds = [1, 2, 3].map((i) => new Uint8Array(32).fill(i));
  const handlers = seeds.map((seed, index) => makeHandler({ index, seed, source: new FileSource(file), vaults }));
  const pks = seeds.map((s) => toHex(attesterFromSeed(s).publicKey));
  const q = (ref: string, period: number, nym: string) => new URL(`http://x/attest?vaultRef=${encodeURIComponent(ref)}&period=${period}&nym=${nym}`);

  it('signs only when the Midnight record for this vault + month + pseudonym exists', async () => {
    expect((await handlers[0]!(q('aa#0', 4, nym4))).status).toBe(200);
    expect((await handlers[0]!(q('aa#0', 5, nym4))).status).toBe(403);
  });

  it('a valid pseudonym cannot be replayed for a different vault', async () => {
    expect((await handlers[0]!(q('bb#0', 4, nym4))).status).toBe(403);
  });

  it('two independent attesters satisfy the on-chain 2-of-3 rule', async () => {
    const a = (await handlers[0]!(q('aa#0', 4, nym4))).body as { attestations: never[] };
    const c = (await handlers[2]!(q('aa#0', 4, nym4))).body as { attestations: never[] };
    expect(checkAttestations(pks, 2, vaultId, 4n, [...a.attestations, ...c.attestations])).toBe(true);
  });

  it('rejects malformed input', async () => {
    expect((await handlers[0]!(new URL('http://x/attest?vaultRef=&period=x&nym=1'))).status).toBe(400);
  });

  it('Blockfrost source refuses a UTxO that is not at the vault script', async () => {
    const fake = (async () => new Response(JSON.stringify({ outputs: [{ output_index: 0, address: 'addr_test1vrxvenxvenxvenxvenxvenxvenxvenxvenxvenxvenxvenqy39q57', inline_datum: 'd87980' }] }))) as unknown as typeof fetch;
    const bf = new BlockfrostVaults('preprodX', 'aa'.repeat(28), 'https://x', fake);
    await expect(bf.lookup('ab'.repeat(32) + '#0')).rejects.toThrow(/not a Kawacha vault/);
  });

  it('Chain source (Koios / any fetcher) refuses a UTxO that is not at the vault script', async () => {
    const fetcher = {
      fetchUTxOs: async () => [
        { input: { txHash: 'ab'.repeat(32), outputIndex: 0 }, output: { address: 'addr_test1vrxvenxvenxvenxvenxvenxvenxvenxvenxvenxvenxvenqy39q57', amount: [], plutusData: 'd87980' } },
      ],
    };
    await expect(new ChainVaults(fetcher, 'aa'.repeat(28)).lookup('ab'.repeat(32) + '#0')).rejects.toThrow(/not a Kawacha vault/);
    await expect(new ChainVaults({ fetchUTxOs: async () => [] }, 'aa'.repeat(28)).lookup('ab'.repeat(32) + '#0')).rejects.toThrow(/not found/);
  });
});
