# Testnet deployment

## Cardano Preprod

1. **Wallet:** install Lace or Eternl, switch to **Preprod**, create a *new* wallet, and get test ADA from the [faucet](https://docs.cardano.org/cardano-testnets/tools/faucet).
2. **API key:** create a free **Preprod** project at [blockfrost.io](https://blockfrost.io).
3. `cp .env.example .env` and fill `BLOCKFROST_PROJECT_ID` and `WALLET_MNEMONIC` (the test wallet's words — never a real wallet).
4. Build contracts: `cd contracts/cardano && aiken build` (produces `plutus.json`).
5. Use the CLI:

```bash
npm run cli -w offchain -- address
npm run cli -w offchain -- create --beneficiary addr_test1... --ada 30 --monthly 10 --period-ms 600000 \
     --phrase "<your 12 words>" --helper "<helper 1 words>" --helper "<helper 2 words>" --threshold 2 \
     --pool pool1...                          # auto-stake: register + delegate in the same tx
npm run cli -w offchain -- status <txHash>#0
npm run cli -w offchain -- claim  <txHash>#0 --nym <this month's pseudonym>
npm run cli -w offchain -- topup  <txHash>#0 --ada 5
npm run cli -w offchain -- cancel <txHash>#0 --phrase "<words>" --helper "<helper words>" --to addr_test1...
npm run cli -w offchain -- compound <txHash>#0 --rewards-lovelace <amount shown by the stake address>
npm run cli -w offchain -- delegate <txHash>#0 --pool pool1...
```

Tip for the demo: `--period-ms 600000` makes a "month" 10 minutes so you can claim several tranches during a recording. Paste every transaction link into the README as proof of a working testnet demo.

To require eligibility, create the vault with attester keys and a threshold (extend `buildCreateVault` params `attesters` / `threshold` / `beneficiaryTag`) and run attesters:

```bash
export BLOCKFROST_PROJECT_ID=preprod... VAULT_SCRIPT_HASH=<vault.vault.spend hash from plutus.json>
ATTESTER_INDEX=0 ATTESTER_SEED_HEX=<hex32> PORT=8787 npm start -w services/attester
ATTESTER_INDEX=1 ATTESTER_SEED_HEX=<hex32> PORT=8788 npm start -w services/attester
```

The attester reads each vault's tag from Cardano itself (Blockfrost), so claimants can't lie about it. Transaction builders for the donor pool (`buildCreateFund`, `buildDonate`, `buildEnroll`, `buildDrip`), social recovery (`buildSocialRecovery`) and key rotation (`buildGuardianRotate`) are in `offchain/src/vault.ts`.

**Reference scripts:** deploy `vault.vault.spend` (~5 KB) as a reference script before council transactions; two 2.4 KB quantum-safe signatures plus the inline script would approach the 16 KB transaction limit.

## Midnight

1. Follow the official environment setup (proof server in Docker, Lace/1AM wallet with tNIGHT and registered DUST).
2. `cd contracts/midnight && compact compile +0.36.1 src/kawacha_eligibility.compact managed/kawacha_eligibility` (full build with ZK keys; `--skip-zk` for fast iteration).
3. Deploy with Midnight.js 5 using `src/witnesses.ts` as the witness implementation; constructor args `(term, maxIncomeBand)`.
4. Point attesters at the indexer: `MIDNIGHT_INDEXER_URL=.../api/v4/graphql MIDNIGHT_CONTRACT_ADDRESS=<address>`.

**Status:** builders typecheck against Mesh 1.9.1 and are covered by offline tests, but have not yet been submitted to Preprod from our sandbox (no network access to Blockfrost there) — run them on Preprod first and paste the explorer links into the README. Circuits are compiled and tested locally with the Compact runtime; the indexer adapter (`services/attester/src/sources.ts › IndexerSource`) follows the documented GraphQL shape but has not yet been exercised against a live Midnight network from our sandbox — validate it on Preview first.
