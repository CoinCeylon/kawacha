/**
 * Attester HTTP service. Run several independent copies (different
 * organisations, different keys); a claim needs `threshold` of them.
 *
 *   ATTESTER_INDEX=0 ATTESTER_SEED_HEX=<32 bytes hex> PORT=8787 npm start -w services/attester
 *   GET /attest?vault=<hex32>&tag=<hex32>&period=<n>  →  { attestations: [{index, signature}] }
 *   GET /health
 *
 * COMMITTEE_URLS (comma-separated) lets one attester fan out to its peers and
 * return all signatures in one response, so the wallet makes a single call.
 */
import { createServer } from 'node:http';
import { attest, attesterFromSeed, fromHex, toHex, type Attestation } from '@kawacha/core';
import { FileSource, IndexerSource, type EligibilitySource } from './sources.js';

export function makeHandler(opts: { index: number; seed: Uint8Array; source: EligibilitySource; peers?: string[] }) {
  const key = attesterFromSeed(opts.seed);
  return async (url: URL): Promise<{ status: number; body: unknown }> => {
    if (url.pathname === '/health') return { status: 200, body: { ok: true, index: opts.index, publicKey: toHex(key.publicKey) } };
    if (url.pathname !== '/attest') return { status: 404, body: { error: 'not found' } };
    const vault = url.searchParams.get('vault') ?? '';
    const tag = url.searchParams.get('tag') ?? '';
    const periodStr = url.searchParams.get('period') ?? '';
    if (!/^[0-9a-f]{64}$/i.test(vault) || !/^[0-9a-f]{64}$/i.test(tag) || !/^\d+$/.test(periodStr)) {
      return { status: 400, body: { error: 'vault, tag (32-byte hex) and period are required' } };
    }
    const period = BigInt(periodStr);
    if (!(await opts.source.isEligible(vault, tag, period))) {
      return { status: 403, body: { error: 'no Midnight eligibility record for this vault and period' } };
    }
    const mine: Attestation = attest(key, opts.index, vault, period);
    const all: Attestation[] = [mine];
    for (const peer of opts.peers ?? []) {
      try {
        const r = await fetch(`${peer}/attest?vault=${vault}&tag=${tag}&period=${period}&solo=1`);
        if (r.ok) all.push(...((await r.json()) as { attestations: Attestation[] }).attestations);
      } catch {
        /* a peer being down is fine as long as the threshold is still met */
      }
    }
    all.sort((a, b) => a.index - b.index);
    return { status: 200, body: { attestations: all.filter((a, i) => i === 0 || a.index !== all[i - 1]!.index) } };
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const index = Number(process.env.ATTESTER_INDEX ?? 0);
  const seedHex = process.env.ATTESTER_SEED_HEX;
  if (!seedHex) throw new Error('ATTESTER_SEED_HEX (32-byte hex) is required');
  const source: EligibilitySource = process.env.MIDNIGHT_INDEXER_URL
    ? new IndexerSource(process.env.MIDNIGHT_INDEXER_URL, process.env.MIDNIGHT_CONTRACT_ADDRESS ?? '')
    : new FileSource(process.env.ELIGIBILITY_FILE ?? 'eligibility.json');
  const handler = makeHandler({ index, seed: fromHex(seedHex), source, peers: (process.env.COMMITTEE_URLS ?? '').split(',').filter(Boolean) });
  const port = Number(process.env.PORT ?? 8787);
  createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://localhost:${port}`);
    if (url.searchParams.get('solo')) url.searchParams.delete('solo');
    const r = await handler(url);
    res.writeHead(r.status, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    res.end(JSON.stringify(r.body));
  }).listen(port, () => console.log(`attester #${index} listening on :${port}`));
}
