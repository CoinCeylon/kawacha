# Off-chain transaction builders (Mesh SDK) + Preprod CLI

| File | What |
|---|---|
| `src/blueprint.ts` | `plutus.json` → script CBOR, hashes, Preprod addresses; parameterises the one-shot receipt policy |
| `src/datum.ts` | VaultDatum / redeemers ↔ Plutus Data (field order matches `types.ak`) |
| `src/vault.ts` | `buildCreateVault`, `buildClaim`, `buildTopUp`, `buildGuardianCancel`, `buildGuardianRotate` — unsigned txs; the wallet signs |
| `src/cli.ts` | Command-line wallet for Preprod |

```bash
npm test -w offchain                    # 5 offline tests (no network)
cp ../.env.example ../.env              # add Blockfrost Preprod key + TEST wallet words
npm run cli -w offchain -- address
npm run cli -w offchain -- create --ada 30 --monthly 10 --period-ms 600000 --phrase "<12 words>"
```
Full walkthrough: `../docs/TESTNET_DEPLOY.md`.
