# Live deployment — Cardano Preprod

**Status: not run yet.** This file is overwritten automatically with an explorer link for each of the 16 transactions the first time a team member runs:

```bash
cp .env.example .env      # WALLET_MNEMONIC=<throw-away Preprod wallet> — chain data from Koios, no key
npm run demo:preprod
```

The same script (`offchain/src/flows.ts`) passes on the local Scalus emulator in every CI run (`npm test -w offchain`).
