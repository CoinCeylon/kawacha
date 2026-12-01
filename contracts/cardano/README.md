# Cardano contracts (Aiken)

| Validator | Purpose |
|---|---|
| `validators/vault.ak` | Time-release vault: Claim (receipt holder + optional Midnight eligibility attestations), TopUp, GuardianCancel & GuardianRotate (**quantum-safe XMSS signature verified on-chain**) |
| `validators/receipt.ak` | One-shot minting policy for the claim NFT; rejects malformed vaults at creation |
| `validators/draw.ak` | Commit–reveal fair draw with bond forfeiture |
| `lib/kawacha/wots.ak`, `xmss.ak` | Post-quantum signature verifier (BLAKE2b-256) |
| `lib/kawacha/vectors.ak` | Generated: TypeScript-signed vectors the tests verify |

## Requirements
Aiken **v1.1.24** (`bash ../../scripts/setup-tools.sh`). Dependencies (stdlib v4.0.0, fuzz v3.0.0) download automatically.

## Commands
```bash
aiken check            # 41 tests (39 unit + 2 property); prints CPU/memory per test
aiken check -m pq_     # just the post-quantum signature tests
aiken build            # writes plutus.json (consumed by offchain/)
```

## Measured costs
XMSS verify (h=8): 1.14e9 CPU / 3.53e6 mem. Full cancel tx: 1.20e9 / 3.70e6 (12% / 26% of limits). See `../../docs/QUANTUM_SECURITY.md`.
