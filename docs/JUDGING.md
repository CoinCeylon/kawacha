# Judging criteria map

| Criterion (weight) | Where to look |
|---|---|
| **Viability & Adoption (30%)** | [ADOPTION.md](ADOPTION.md): users, payers, pilot path, sustainability, stated assumptions; trilingual big-button app (`app/`) |
| **Technical Execution (25%)** | 167 automated tests: 83 Aiken (five validators, 35+ attack scenarios), 10 Compact circuit tests, 74 TypeScript — including all 16 story transactions executed by a real Plutus VM (Scalus emulator) on every run; one-command live Preprod demo (`npm run demo:preprod`); a public security log of bugs we caught ourselves |
| **Pitch & Demo (25%)** | [DEMO_SCRIPT.md](DEMO_SCRIPT.md), [PITCH.md](PITCH.md), practice mode with time travel for a reliable live demo |
| **Innovation (20%)** | Quantum-safe m-of-n multisig with social recovery verified on Cardano; ledger-held XMSS state; self-compounding per-vault staking; anti-gaming donor drip; unlinkable monthly ZK pseudonyms bridged to Cardano; ML-KEM-1024 sealed letters with ML-DSA-87 credentials; commit–reveal fair draw ([QUANTUM_SECURITY.md](QUANTUM_SECURITY.md), [PRIVACY.md](PRIVACY.md)) |
| **Hackathon requirements** | Cardano ✔ + Midnight ✔ (hybrid) · Apache-2.0 ✔ · testnet only ✔ · no secrets, `.env.example` ✔ · README with users/architecture/setup ✔ · 2–4 min video script ✔ |
