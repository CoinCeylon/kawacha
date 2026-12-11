# Judging criteria map

| Criterion (weight) | Where to look |
|---|---|
| **Viability & Adoption (30%)** | [ADOPTION.md](ADOPTION.md) (users, payers, pilot path); [REVENUE.md](REVENUE.md) (fees, market sized from CBSL and Parliament data, 3-year scenario, costs, break-even); **steady-dollar vaults** remove the ADA-price risk; [EVIDENCE.md](EVIDENCE.md) (interviews and letters of interest); trilingual big-button app (`app/`) |
| **Technical Execution (25%)** | 167 automated tests: 83 Aiken (five validators, 35+ attack scenarios), 10 Compact circuit tests, 74 TypeScript — including all 16 story transactions executed by a real Plutus VM (Scalus emulator) on every run; **all 16 story steps confirmed on Cardano Preprod** ([DEPLOYMENTS.md](DEPLOYMENTS.md)), including XMSS verification accepted by real nodes; a public [security log](SECURITY_LOG.md) of 5 issues we caught ourselves |
| **Pitch & Demo (25%)** | [DEMO_SCRIPT.md](DEMO_SCRIPT.md), [PITCH.md](PITCH.md), practice mode with time travel for a reliable live demo |
| **Innovation (20%)** | Quantum-safe m-of-n multisig with social recovery verified on Cardano; ledger-held XMSS state; self-compounding per-vault staking; anti-gaming donor drip; unlinkable monthly ZK pseudonyms bridged to Cardano; ML-KEM-1024 sealed letters with ML-DSA-87 credentials; commit–reveal fair draw ([QUANTUM_SECURITY.md](QUANTUM_SECURITY.md), [PRIVACY.md](PRIVACY.md)) |
| **Hackathon requirements** | Cardano ✔ + Midnight ✔ (hybrid) · Apache-2.0 ✔ · working testnet demo ✔ (Preprod, 15 tx) · testnet only ✔ · no secrets, `.env.example` ✔ · README with users/architecture/setup ✔ · 2–4 min video script ✔ |
