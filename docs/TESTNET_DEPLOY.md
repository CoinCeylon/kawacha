# Testnet deployment

UniHack 2026 rule: **testnet only** (Preview, Preprod or a local devnet; no real funds). Kawacha runs on **Cardano Preprod** and, offline, on a **local Plutus emulator**.

## 0. Local devnet (no keys, no network)

```bash
npm test -w offchain       # builds all 16 story transactions; Scalus runs every script; ~10 s
```

## 1. One command on Preprod (recommended for the submission)

1. **Wallet:** in Lace or Eternl, switch to **Preprod**, create a **new** wallet, and get ~150 test ADA from the [faucet](https://docs.cardano.org/cardano-testnets/tools/faucet). Most of it comes back; the run costs a few ADA in fees.
2. **API key:** create a free **Preprod** project at [blockfrost.io](https://blockfrost.io). The key starts with `preprod`.
3. `cp .env.example .env`, then fill `BLOCKFROST_PROJECT_ID` and `WALLET_MNEMONIC` with the test wallet's words. Never use a real wallet.
4. `npm run demo:preprod` (pnpm: `pnpm --filter ./offchain demo:preprod`).

The script runs the same 16 transactions as the emulator test. A "month" lasts 1 minute so everything finishes in about 10 minutes:

| # | Transaction |
|---|---|
| 1 | ADA vault: 2-of-3 quantum-safe council, 2-of-3 attesters, own stake credential registered and delegated |
| 2 | Private claim with 2-of-3 attester signatures |
| 3 | Top-up |
| 4 | Compound staking rewards (skipped until rewards exist, about 2 epochs after delegation; run `cli compound` later) |
| 5 | Re-delegate |
| 6 | Guardian rotates own XMSS key |
| 7 | Social recovery: 2 helpers replace the owner's lost key |
| 8 | 2-of-3 quantum-safe council stops the vault |
| 9 | Mint test dollars (Preprod stand-in for USDM) |
| 10 | Dollar vault |
| 11 | Dollar claim |
| 12–15 | Dollar donor pool: create, donate, enroll, monthly drip |
| 16 | Council stops the dollar vault |

When it finishes it writes **`docs/DEPLOYMENTS.md`** with a cexplorer link for every transaction. Commit that file: it is the "working testnet demo" proof.

## 2. Individual commands (CLI)

```bash
npm run cli -w offchain -- address
npm run cli -w offchain -- mint-dollars --amount 1000
npm run cli -w offchain -- create --dollars 300 --monthly 100 --period-ms 600000 \
     --phrase "<owner 12 words>" --helper "<helper 1 words>" --helper "<helper 2 words>" --threshold 2
npm run cli -w offchain -- create --ada 30 --monthly 10 --period-ms 600000 --phrase "<words>" --pool pool1…
npm run cli -w offchain -- status   <txHash>#0
npm run cli -w offchain -- claim    <txHash>#0 [--nym <pseudonym> --attest http://localhost:8787]
npm run cli -w offchain -- topup    <txHash>#0 --amount 5
npm run cli -w offchain -- cancel   <txHash>#0 --phrase "<words>" --helper "<helper words>"
npm run cli -w offchain -- compound <txHash>#0
npm run cli -w offchain -- delegate <txHash>#0 --pool pool1…
npm run cli -w offchain -- pool-create --dollars --per-month 10 --amount 100 --period-ms 600000
npm run cli -w offchain -- pool-donate <poolTx>#0 --amount 50
npm run cli -w offchain -- pool-enroll <poolTx>#0 --vault <vaultTx>#0
npm run cli -w offchain -- pool-drip   <poolTx>#0 --vault <vaultTx>#0
```

`--period-ms 600000` makes a "month" last 10 minutes for recordings. Guardian keys are derived **per vault** from the phrase.

### Attesters (eligibility gate)

```bash
export KAWACHA_NETWORK=preprod BLOCKFROST_PROJECT_ID=preprod… VAULT_SCRIPT_HASH=<vault.vault.spend hash from plutus.json>
ATTESTER_INDEX=0 ATTESTER_SEED_HEX=<hex32> PORT=8787 COMMITTEE_URLS=http://localhost:8788 npm start -w services/attester
ATTESTER_INDEX=1 ATTESTER_SEED_HEX=<hex32> PORT=8788 npm start -w services/attester
```

The attester reads each vault's tag from Cardano itself, so a claimant cannot lie about it.

## 3. Midnight (Preview)

1. Follow the official environment setup (proof server in Docker, a Midnight wallet with tNIGHT and registered DUST).
2. `cd contracts/midnight && compact compile +0.36.1 src/kawacha_eligibility.compact managed/kawacha_eligibility` (full build with ZK keys; `--skip-zk` for fast iteration).
3. Deploy with Midnight.js using `src/witnesses.ts`; constructor args `(term, maxIncomeBand)`.
4. Point attesters at the indexer: `MIDNIGHT_INDEXER_URL=…/api/v4/graphql MIDNIGHT_CONTRACT_ADDRESS=<address>`.

## Honest status

- **Cardano:** every builder is executed end-to-end on the Scalus emulator in CI. The live Preprod run needs the team's own Blockfrost key and test wallet (our build sandbox cannot reach Blockfrost). `docs/DEPLOYMENTS.md` holds the links once run.
- **Midnight:** the circuits compile and are tested with the Compact runtime. Deployment and the indexer adapter (`IndexerSource`) still need validating on Midnight Preview. Until then the live demo's attesters check eligibility locally.
- **Mainnet:** deliberately disabled. Turning it on is a one-line config change after an audit (`KAWACHA_NETWORK=mainnet` plus the acknowledgement variable). USDM's mainnet policy id is built in.
