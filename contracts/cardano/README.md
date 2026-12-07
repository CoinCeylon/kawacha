# Cardano contracts (Aiken)

| Validator | Purpose |
|---|---|
| `validators/vault.ak` | Time-release vault: Claim (receipt holder + optional Midnight eligibility attestations), TopUp, **m-of-n quantum-safe council** GuardianCancel, GuardianRotate, GuardianReplace (social recovery) |
| `validators/stake.ak` | **Auto-stake**: per-vault staking credential; receipt holder picks the pool; rewards can only compound back into the vault |
| `validators/fund.ak` | **Donor drip pool**: one share per enrolled vault per period, no back-pay, only into the vault |
| `validators/receipt.ak` | One-shot minting policy for the claim NFT; rejects malformed vaults at creation |
| `validators/draw.ak` | Commit–reveal fair draw with bond forfeiture |
| `lib/kawacha/wots.ak`, `xmss.ak` | Post-quantum signature verifier (BLAKE2b-256) |
| `lib/kawacha/council.ak` | m-of-n approval with per-guardian on-chain leaf counters |
| `lib/kawacha/vectors.ak` | Generated: TypeScript-signed vectors the tests verify |

## Requirements
Aiken **v1.1.24** (`bash ../../scripts/setup-tools.sh`). Dependencies (stdlib v4.0.0, fuzz v3.0.0) download automatically; if your network blocks that (GitHub API limits), run `bash ../../scripts/vendor-aiken-deps.sh` once.

## Commands
```bash
aiken check            # 83 tests (81 unit + 2 property); prints CPU/memory per test
aiken check -m pq_     # just the post-quantum signature tests
aiken build            # writes plutus.json (consumed by offchain/)
```

## Measured costs
XMSS verify: ~1.1e9 CPU / ~3.4e6 mem. 2-of-3 council cancel: 2.30e9 / 7.11e6 (23% / 51% of limits). Social recovery: 2.25e9 / 6.99e6. Drip: 0.17e9. Compound rewards: 0.08e9. See `../../docs/QUANTUM_SECURITY.md`.

### Asset-generic vaults (`lib/kawacha/money.ak`)

`VaultDatum` and `FundDatum` carry `asset_policy` / `asset_name`: ADA is `#""`/`#""`, a stablecoin is its policy and name (mainnet USDM `c48cbb3d…47ad` / `0014df105553444d`). Every amount check uses `money.amount_of`; token vaults must also keep their ADA reserve (`money.reserve_kept`); the receipt policy rejects malformed asset references; the pool only feeds vaults holding the same asset.
