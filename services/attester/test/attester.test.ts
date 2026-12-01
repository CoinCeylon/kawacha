import { describe, it, expect } from 'vitest';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeHandler } from '../src/server.js';
import { FileSource, recordFor } from '../src/sources.js';
import { attesterFromSeed, checkAttestations, toHex } from '@kawacha/core';

const vault = 'f2'.repeat(32);
const tag = '74'.repeat(32);
const dir = mkdtempSync(join(tmpdir(), 'kawacha-'));
const file = join(dir, 'eligibility.json');
writeFileSync(file, JSON.stringify([recordFor(vault, tag, 4n)]));

describe('attester service', () => {
  const seeds = [1, 2, 3].map((i) => new Uint8Array(32).fill(i));
  const handlers = seeds.map((seed, index) => makeHandler({ index, seed, source: new FileSource(file) }));
  const pks = seeds.map((s) => toHex(attesterFromSeed(s).publicKey));

  it('signs only when the Midnight record exists', async () => {
    const ok = await handlers[0]!(new URL(`http://x/attest?vault=${vault}&tag=${tag}&period=4`));
    expect(ok.status).toBe(200);
    const no = await handlers[0]!(new URL(`http://x/attest?vault=${vault}&tag=${tag}&period=5`));
    expect(no.status).toBe(403);
  });

  it('two independent attesters satisfy the on-chain 2-of-3 rule', async () => {
    const a = (await handlers[0]!(new URL(`http://x/attest?vault=${vault}&tag=${tag}&period=4`))).body as { attestations: never[] };
    const c = (await handlers[2]!(new URL(`http://x/attest?vault=${vault}&tag=${tag}&period=4`))).body as { attestations: never[] };
    expect(checkAttestations(pks, 2, vault, 4n, [...a.attestations, ...c.attestations])).toBe(true);
  });

  it('rejects malformed input', async () => {
    expect((await handlers[0]!(new URL('http://x/attest?vault=zz&tag=1&period=x'))).status).toBe(400);
  });
});
