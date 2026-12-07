/**
 * Attester HTTP service. Run several independent copies (different
 * organisations, different keys); a claim needs `threshold` of them.
 *
 *   GET /attest?vaultRef=<txHash#index>&period=<n>&nym=<hex32>
 *        → { attestations: [{index, signature}] }
 *   GET /health
 *
 * The attester never sees private data. It reads the vault's tag from
 * Cardano, recomputes H(tag, period, nym) and checks the Midnight record
 * exists. `nym` is this month's unlinkable pseudonym, sent privately by the
 * student's app.
 *
 * COMMITTEE_URLS (comma-separated) lets one attester fan out to its peers and
 * return all signatures in one response, so the wallet makes a single call.
 */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { attest, attesterFromSeed, fromHex, toHex, type Attestation } from '@kawacha/core';
import { makeProvider, parseNetwork } from '@kawacha/offchain';
import { FileSource, IndexerSource, ChainVaults, StaticVaults, recordFor, type EligibilitySource, type VaultSource } from './sources.js';

export function makeHandler(opts: { index: number; seed: Uint8Array; source: EligibilitySource; vaults: VaultSource; peers?: string[] }) {
  const key = attesterFromSeed(opts.seed);
  return async (url: URL): Promise<{ status: number; body: unknown }> => {
    if (url.pathname === '/health') return { status: 200, body: { ok: true, index: opts.index, publicKey: toHex(key.publicKey) } };
    if (url.pathname !== '/attest') return { status: 404, body: { error: 'not found' } };
    const ref = url.searchParams.get('vaultRef') ?? '';
    const periodStr = url.searchParams.get('period') ?? '';
    const nym = url.searchParams.get('nym') ?? '';
    if (!ref || !/^\d+$/.test(periodStr) || !/^[0-9a-f]{64}$/i.test(nym)) {
      return { status: 400, body: { error: 'vaultRef, period and nym (32-byte hex) are required' } };
    }
    let vault;
    try {
      vault = await opts.vaults.lookup(ref);
    } catch (e) {
      return { status: 404, body: { error: e instanceof Error ? e.message : 'vault lookup failed' } };
    }
    const period = BigInt(periodStr);
    if (!(await opts.source.hasRecord(recordFor(vault.tag, period, nym)))) {
      return { status: 403, body: { error: 'no Midnight eligibility record for this vault and period' } };
    }
    const all: Attestation[] = [attest(key, opts.index, vault.vaultId, period)];
    if (!url.searchParams.get('solo')) {
      for (const peer of opts.peers ?? []) {
        try {
          const r = await fetch(`${peer}/attest?vaultRef=${encodeURIComponent(ref)}&period=${period}&nym=${nym}&solo=1`);
          if (r.ok) all.push(...((await r.json()) as { attestations: Attestation[] }).attestations);
        } catch {
          /* a peer being down is fine as long as the threshold is still met */
        }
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
  // Live mode: read vaults from Cardano (Koios by default, no key needed).
  const vaults: VaultSource = process.env.VAULT_SCRIPT_HASH
    ? new ChainVaults(makeProvider(parseNetwork(process.env.KAWACHA_NETWORK, process.env)).fetcher, process.env.VAULT_SCRIPT_HASH)
    : new StaticVaults(JSON.parse(readFileSync(process.env.VAULTS_FILE ?? 'vaults.json', 'utf8')));
  const handler = makeHandler({ index, seed: fromHex(seedHex), source, vaults, peers: (process.env.COMMITTEE_URLS ?? '').split(',').filter(Boolean) });
  const port = Number(process.env.PORT ?? 8787);
  createServer(async (req, res) => {
    const r = await handler(new URL(req.url ?? '/', `http://localhost:${port}`));
    res.writeHead(r.status, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    res.end(JSON.stringify(r.body));
  }).listen(port, () => console.log(`attester #${index} listening on :${port}`));
}
