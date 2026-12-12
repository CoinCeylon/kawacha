# Kawacha web app

Big buttons, **සිංහල / தமிழ் / English**, rupee amounts, 12 safety words — and a technology explorer that re-verifies every hash and quantum-safe signature in the browser.

```bash
npm run dev -w app        # http://localhost:5173
npm run build -w app      # typecheck + production build in app/dist
```

**Live:** [kawacha.netlify.app](https://kawacha.netlify.app/). To publish an update, run `pnpm build` in `app/` and drag the new `app/dist` folder onto the site's Production deploys area in Netlify (static hosting; no server or secrets needed).

**Practice mode** (default) runs the rules from `vault.ak`, `stake.ak`, `fund.ak` and the Midnight contract with the real cryptography (XMSS council signing/verification, ML-KEM-1024 letters, ML-DSA-87 credentials, Ed25519 attesters, BLAKE2b) against a local simulated ledger.

Screens: **Save money** (with trusted helpers and "how many must agree"), **My savings boxes** (growth, council stop, lost-words recovery), **Receive my money** (sealed letter → private proof with this month's code → money), **For schools & donors** (drip pool, enroll, sealed letters), **How does it work?** (hash checker, PQ signatures, sealed letters, rotating codes, fair draw, oracle, committee math). Only the network is simulated. Use the **time-travel slider** to jump months ahead for demos.

**Live mode** (🔗 *Use real Cardano*) connects a CIP-30 wallet (Lace, Eternl) on **Preprod** and runs the real transaction builders from `offchain/`: test-dollar mint, create vault (dollars or auto-staked ADA, 2-of-3 quantum-safe council), claim, top-up and council stop, each with an explorer link. Without a wallet, the **in-browser sandbox** runs the same transactions on a local Cardano emulator with every Plutus script executed by Scalus. The Cardano engine (~1.6 MB gzipped) loads only when Live mode opens.

| Path | What |
|---|---|
| `src/lib/sim.ts` | Practice ledger enforcing the contract rules |
| `src/live/engine.ts` | Live mode: Lace/Eternl on Preprod via Koios, or the in-browser sandbox |
| `src/components/LiveMode.tsx` | Connect → test dollars → create → claim / add / council stop |
| `src/lib/live.ts` | The 15 confirmed Preprod transactions shown in the app |
| `src/lib/i18n.ts` | All UI text in three languages (native speakers: please review) |
| `src/lib/price.ts` | ADA→LKR via public feeds + oracle aggregation (practice price offline) |
| `src/components/ProofViewer.tsx` | 67 WOTS chains, "check it again", "try to forge it" |
| `src/components/School.tsx` | Donor drip pool, enrollment, sealed letters |
| `src/components/Explore.tsx` | Hash checker, PQ signatures, ML-KEM letters, rotating codes, fair-draw verifier, oracle, committee math |
