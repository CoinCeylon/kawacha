# Judging criteria map

| Criterion (weight) | Where to look |
|---|---|
| **Viability & Adoption (30%)** | [ADOPTION.md](ADOPTION.md): users, payers, pilot path, sustainability, stated assumptions; trilingual big-button app (`app/`) |
| **Technical Execution (25%)** | 41 Aiken tests incl. full-transaction attack tests (`contracts/cardano`), 8 Compact circuit tests (`contracts/midnight`), 48 more TypeScript tests, CI, one-command `npm run verify`, measured on-chain costs |
| **Pitch & Demo (25%)** | [DEMO_SCRIPT.md](DEMO_SCRIPT.md), [PITCH.md](PITCH.md), practice mode with time travel for a reliable live demo |
| **Innovation (20%)** | On-chain post-quantum signature verification on Cardano; ledger-held XMSS state; hybrid Midnight ZK → Cardano settlement; commit–reveal fair draw; ML-DSA-87 credentials ([QUANTUM_SECURITY.md](QUANTUM_SECURITY.md)) |
| **Hackathon requirements** | Cardano ✔ + Midnight ✔ (hybrid) · Apache-2.0 ✔ · testnet only ✔ · no secrets, `.env.example` ✔ · README with users/architecture/setup ✔ · 2–4 min video script ✔ |
