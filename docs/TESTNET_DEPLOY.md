# Testnet deployment

## Cardano Preprod

1. **Wallet:** install Lace or Eternl, switch to **Preprod**, create a *new* wallet, and get test ADA from the [faucet](https://docs.cardano.org/cardano-testnets/tools/faucet).
2. **API key:** create a free **Preprod** project at [blockfrost.io](https://blockfrost.io).
3. `cp .env.example .env` and fill `BLOCKFROST_PROJECT_ID` and `WALLET_MNEMONIC` (the test wallet's words — never a real wallet).
4. Build contracts: `cd contracts/cardano && aiken build` (produces `plutus.json`).
5. Use the CLI:

```bash
npm run cli -w offchain -- address
npm run cli -w offchain -- create --beneficiary addr_test1... --ada 30 --monthly 10 --period-ms 600000 --phrase "<12 words>"
npm run cli -w offchain -- status <txHash>#0
npm run cli -w offchain -- claim  <txHash>#0
npm run cli -w offchain -- topup  <txHash>#0 --ada 5
npm run cli -w offchain -- cancel <txHash>#0 --phrase "<12 words>" --to addr_test1...
```

Tip for the demo: `--period-ms 600000` makes a "month" 10 minutes so you can claim several tranches during a recording. Paste every transaction link into the README as proof of a working testnet demo.

To require eligibility, create the vault with attester keys and a threshold (extend `buildCreateVault` params `attesters` / `threshold` / `beneficiaryTag`) and run attesters:

```bash
ATTESTER_INDEX=0 ATTESTER_SEED_HEX=<hex32> PORT=8787 npm start -w services/attester
ATTESTER_INDEX=1 ATTESTER_SEED_HEX=<hex32> PORT=8788 npm start -w services/attester
```

## Midnight

1. Follow the official environment setup (proof server in Docker, Lace/1AM wallet with tNIGHT and registered DUST).
2. `cd contracts/midnight && compact compile +0.36.1 src/kawacha_eligibility.compact managed/kawacha_eligibility` (full build with ZK keys; `--skip-zk` for fast iteration).
3. Deploy with Midnight.js 5 using `src/witnesses.ts` as the witness implementation; constructor args `(term, maxIncomeBand)`.
4. Point attesters at the indexer: `MIDNIGHT_INDEXER_URL=.../api/v4/graphql MIDNIGHT_CONTRACT_ADDRESS=<address>`.

**Status:** circuits are compiled and tested locally with the Compact runtime; the indexer adapter (`services/attester/src/sources.ts › IndexerSource`) follows the documented GraphQL shape but has not yet been exercised against a live Midnight network from our sandbox — validate it on Preview first.
