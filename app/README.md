# Kawacha web app

Big buttons, **සිංහල / தமிழ் / English**, rupee amounts, 12 safety words — and a technology explorer that re-verifies every hash and quantum-safe signature in the browser.

```bash
npm run dev -w app        # http://localhost:5173
npm run build -w app      # typecheck + production build in app/dist
```

**Practice mode** (default) runs the full vault rules from `vault.ak` with the real cryptography (XMSS signing/verification, Ed25519 attesters, BLAKE2b) against a local simulated ledger. Only the network is simulated. Use the **time-travel slider** to jump months ahead for demos. Live Preprod transactions go through the CLI (`offchain/`).

| Path | What |
|---|---|
| `src/lib/sim.ts` | Practice ledger enforcing the contract rules |
| `src/lib/i18n.ts` | All UI text in three languages (native speakers: please review) |
| `src/lib/price.ts` | ADA→LKR via public feeds + oracle aggregation (practice price offline) |
| `src/components/ProofViewer.tsx` | 67 WOTS chains, "check it again", "try to forge it" |
| `src/components/Explore.tsx` | Hash checker, live PQ demo, fair-draw verifier, oracle, committee math |
