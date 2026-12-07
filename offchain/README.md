# Off-chain: transaction builders, CLI, live demo, emulator

| File | What |
|---|---|
| `src/blueprint.ts` | `plutus.json` → script CBOR, hashes, addresses; parameterises the receipt policy and the per-vault staking script |
| `src/datum.ts` | VaultDatum / FundDatum / redeemers ↔ Plutus Data (field order matches `types.ak`); `AssetRef`, `ADA`, `USDM_MAINNET` |
| `src/vault.ts` | Every builder: create (ADA or dollars, council, auto-stake), claim, top-up, compound, delegate, council cancel, rotate, social recovery, pool create/donate/enroll/drip, test-dollar mint. Unsigned txs; the wallet signs |
| `src/network.ts` | preprod / preview / mainnet settings; **mainnet refused** unless explicitly acknowledged |
| `src/flows.ts` | The whole 16-transaction story, written once against a `Chain` interface |
| `src/emulator.ts`, `src/emulator-chain.ts` | Local devnet: OfflineFetcher UTxO set + **Scalus** Plutus VM for every script |
| `src/provider.ts` | Koios (default, no key) or Blockfrost; node evaluator with local Scalus fallback |
| `src/live.ts`, `src/preprod-demo.ts` | Wallet session; `npm run demo:preprod` writes `docs/DEPLOYMENTS.md` |
| `src/cli.ts` | Command-line wallet |

```bash
npm test -w offchain                 # 13 tests incl. all 16 transactions on the emulator (no network, ~10 s)
cp ../.env.example ../.env           # TEST wallet words only (Koios needs no key)
npm run demo:preprod -w offchain     # the same 16 transactions on real Preprod
npm run cli -w offchain -- address
```

Full walkthrough: `../docs/TESTNET_DEPLOY.md`.
