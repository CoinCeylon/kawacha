# Testnet deployment

UniHack 2026 rule: **testnet only** (Preview, Preprod or a local devnet; no real funds). Kawacha runs on **Cardano Preprod** and, offline, on a **local Plutus emulator**.

## 0. Local devnet (no keys, no network)

```bash
npm test -w offchain       # builds all 16 story transactions; Scalus runs every script; ~10 s
```

## 1. One command on Preprod (recommended for the submission)

1. **Wallet:** in Lace or Eternl, switch to **Preprod**, create a **new** wallet, and get test ADA from the [faucet] (≥ 400; one faucet request gives far more)(https://docs.cardano.org/cardano-testnets/tools/faucet). Most of it comes back; the run costs a few ADA in fees.
2. **No API key needed.** Chain data comes from [Koios](https://koios.rest) (community-run, free public tier). Blockfrost closed new registrations and its Preprod API ends on 30 Dec 2026. Existing Blockfrost users can still set `KAWACHA_PROVIDER=blockfrost` and `BLOCKFROST_PROJECT_ID`.
3. `cp .env.example .env`, then fill `WALLET_MNEMONIC` with the test wallet's words. Never use a real wallet.
4. `npm run cli -w offchain -- address` prints the wallet address. Send faucet ADA there.
5. `npm run demo:preprod` (pnpm: `cd offchain; pnpm demo:preprod`).

Script evaluation uses the provider's node (Koios → Ogmios). If that endpoint is unavailable, the local **Scalus** Plutus VM evaluates instead (the same one CI uses). Either way, the Cardano node re-checks every script when the transaction is submitted.

The script runs the same 16 transactions as the emulator test. A "month" lasts 5 minutes: the vaults must still hold unvested money when the council acts at the end. The run takes about 25 minutes:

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

Every confirmed transaction is saved at once to `docs/deployments.json`, so a dropped connection never loses proof. Run one half at a time with `--part ada` or `--part dollars` (pnpm: `pnpm demo:preprod --part dollars`); a single part keeps the other part's saved steps.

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
export KAWACHA_NETWORK=preprod VAULT_SCRIPT_HASH=<vault.vault.spend hash from plutus.json>   # Koios, no key
ATTESTER_INDEX=0 ATTESTER_SEED_HEX=<hex32> PORT=8787 COMMITTEE_URLS=http://localhost:8788 npm start -w services/attester
ATTESTER_INDEX=1 ATTESTER_SEED_HEX=<hex32> PORT=8788 npm start -w services/attester
```

The attester reads each vault's tag from Cardano itself, so a claimant cannot lie about it.

## 3. Midnight (Preview, ledger 9)

**One click:** GitHub → Actions → **Midnight Preview deploy** → Run workflow. GitHub's Linux machine compiles the contract with ZK keys (Compact 0.36.1), starts proof server 9.0.2, syncs a wallet (about 13 minutes the first time), waits for tNIGHT (the faucet refuses CI requests, so on the first run send tNIGHT by hand at faucet.preview.midnight.network to the address in the log; later runs reuse the cached wallet), registers DUST, deploys, issues a credential, runs a real zero-knowledge `proveEligibility`, logs an access, and commits `docs/midnight-deployment.json`.

Local alternative (Linux/macOS/WSL + Docker): `contracts/midnight/deploy/README.md`.

## 4. Use the app on real Cardano (Live mode)

1. Install **Lace**, switch it to **Preprod**, and get test ADA from the faucet.
2. In Lace: **Settings → Collateral → Set collateral** (5 ADA). Smart-contract transactions need it.
3. Open the app → **Use real Cardano** → pick your wallet.
4. **Get $1,000 test dollars** → **Lock it on Cardano** (dollars, 2 helpers, demo speed) → write down the words → **Claim** → **Add** → **Stop** (two people's words).

Every action opens in the explorer. No wallet? **Use the in-browser sandbox**: a local Cardano emulator where Scalus runs every Plutus script in your browser.

## Honest status

- **Cardano:** done. All 16 story steps are confirmed on Preprod (`docs/DEPLOYMENTS.md`), and the same builders run on the Scalus emulator in CI. Four real-network issues were found and fixed along the way (see `SECURITY_LOG.md` and the commit history).
- **Midnight:** the circuits compile with the ledger 9 toolchain and pass 10 tests on the Compact runtime. The Preview deploy script is typechecked against Midnight.js 5.0.1, and one click on GitHub Actions deploys and proves. The attester's `IndexerSource` reads the same indexer API (v4).
- **Mainnet:** deliberately disabled. Turning it on is a one-line config change after an audit (`KAWACHA_NETWORK=mainnet` plus the acknowledgement variable). USDM's mainnet policy id is built in.
