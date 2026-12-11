# Midnight Preview deployment

Midnight.js 5.0.1 · Wallet SDK (via `@midnight-ntwrk/testkit-js` 5.0.1) · Compact toolchain 0.36.1 · proof server 9.0.2: the ledger 9 versions that Preview runs.

This folder has its **own** `package.json` (about 400 packages), so the main project install stays light.

## Easiest: GitHub Actions

GitHub → Actions → **Midnight Preview deploy** → Run workflow. Nothing to install. See `.github/workflows/midnight-preview.yml`.

## Locally (Linux, macOS or WSL; Docker required)

```bash
# 1. compile WITH zero-knowledge keys (no --skip-zk)
cd contracts/midnight
compact compile +0.36.1 src/kawacha_eligibility.compact managed/kawacha_eligibility

# 2. proof server
docker run -d --name proof-server -p 127.0.0.1:6300:6300 midnightntwrk/proof-server:9.0.2

# 3. deploy + prove
cd deploy
npm install
npm run deploy          # optional: MIDNIGHT_SEED=<hex> to reuse a funded wallet
```

The script creates a wallet, or reuses `.preview-wallet-seed` (git-ignored). It asks the Preview faucet for tNIGHT and registers it for DUST, waiting while DUST accrues. It then deploys the contract, issues a credential, proves eligibility in zero knowledge and logs an access, and writes `docs/midnight-deployment.json`.

If the faucet rate-limits you (HTTP 429), request tNIGHT manually at https://faucet.preview.midnight.network/ for the address printed in the log, then run again.
