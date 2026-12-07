# Attester service

Relays Midnight eligibility to Cardano. Each attester is an independent organisation with its own Ed25519 key; a claim needs `threshold` of them.

It signs `KWC1 ‖ vault_id ‖ 0x10 ‖ u64(period)` **only if** the public record `H(tag, period, nym)` exists in the Midnight contract's `eligibility` set. The student sends this month's pseudonym `nym` privately; the attester reads the vault's `tag` from **Cardano** (Blockfrost) — never from the claimant — so a pseudonym can't be replayed against another vault. It never sees private data.

```bash
npm test -w services/attester           # 5 tests
# live: vault tags from Cardano Preprod
KAWACHA_NETWORK=preprod VAULT_SCRIPT_HASH=<hash> ATTESTER_INDEX=0 ATTESTER_SEED_HEX=<64 hex> PORT=8787 npm start -w services/attester
# demo: VAULTS_FILE=vaults.json (ref → {vaultId, tag}) and ELIGIBILITY_FILE=eligibility.json
curl "localhost:8787/attest?vaultRef=<txHash>%23<index>&period=4&nym=<hex32>"
```

Sources: `FileSource` (local demo/tests) and `IndexerSource` (Midnight indexer GraphQL; validate on Preview before relying on it). `COMMITTEE_URLS` lets one attester gather peers' signatures in a single response.

In live mode the attester reads each vault UTxO from Cardano through **Koios** (default, no key) or Blockfrost (`KAWACHA_PROVIDER=blockfrost`), and checks that it sits at the vault script.
