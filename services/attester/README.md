# Attester service

Relays Midnight eligibility to Cardano. Each attester is an independent organisation with its own Ed25519 key; a claim needs `threshold` of them.

It signs `KWC1 ‖ vault_id ‖ 0x10 ‖ u64(period)` **only if** the public record `H(vault, tag, period)` exists in the Midnight contract's `eligibility` set. It never sees private data.

```bash
npm test -w services/attester           # 3 tests
ATTESTER_INDEX=0 ATTESTER_SEED_HEX=<64 hex> PORT=8787 ELIGIBILITY_FILE=eligibility.json npm start -w services/attester
curl "localhost:8787/attest?vault=<hex32>&tag=<hex32>&period=4"
```

Sources: `FileSource` (local demo/tests) and `IndexerSource` (Midnight indexer GraphQL; validate on Preview before relying on it). `COMMITTEE_URLS` lets one attester gather peers' signatures in a single response.
