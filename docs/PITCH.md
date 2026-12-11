# Finale pitch (5 minutes + Q&A)

1. **Hook (30 s)** — "Every Sri Lankan family has a story about savings that didn't reach the child they were meant for." Show the grandmother → granddaughter story.
2. **Problem (45 s)** — lump sums get spent; scholarship checks expose sensitive documents every term; long-term savings face a quantum deadline.
3. **Live demo (2 min)**: follow DEMO_SCRIPT.md rows 0:15–2:25 in practice mode, then tap the **✅ 15 real transactions** badge and open step 8 (the quantum-safe council stop) in the explorer.
4. **Why it's hard (45 s)**: a quantum-safe 2-of-3 multisig with social recovery, **accepted by Cardano Preprod nodes** (23% CPU, measured). That is the first we know of on Cardano, while a 2025 Ethereum study found full on-chain post-quantum verification often prohibitively costly; the ledger holds every one-time-key counter; self-compounding per-vault staking; unlinkable monthly ZK pseudonyms on Midnight; ML-KEM-1024 sealed letters.
5. **Business (45 s)**: institutions pay Rs. 50 per active student per month, and diaspora education top-ups pay 0.5%. Families pay nothing beyond network fees, and there is no token. Market: USD 8.07 bn of remittances (2025) and 91,495 Mahapola/bursary students. Show the evidence slide (PILOT_KIT.md → EVIDENCE.md). See [REVENUE.md](REVENUE.md).
6. **Close (15 s)** — "Kawacha: safe savings, private eligibility, built to last decades."

## Prepared answers

Full drill with 17 questions: [JUDGE_QA.md](JUDGE_QA.md).

| Likely question | Answer |
|---|---|
| Why not just use a bank? | Banks can't prove eligibility privately, can't give donors a public audit trail, and offer rigid products. Kawacha is non-custodial and programmable; banks can be partners as on-ramps. |
| Is Cardano itself quantum-safe? | No — ordinary wallet keys are elliptic-curve. We protect the part that matters for decades (vault control) with a hash-based signature verified inside our validator. Fee inputs remain classical; that is disclosed in QUANTUM_SECURITY.md. |
| What if grandma loses her 12 words? | Her trusted helpers (any threshold she chose) sign a recovery and install new words for her, on-chain. No custodian, no company. |
| Who gets the staking rewards? | The vault itself. Each vault has its own staking credential and the contract only lets rewards flow back into that vault, where they vest on the same schedule. |
| Can someone join the donor pool just before a big donation and grab it? | No — each student accrues one share per month from the day they join; there is no back-pay (fund.ak tests). |
| Can observers track a student month to month on Midnight? | No — each month's public record uses a new pseudonym derived from the student's secret key, and the vault id is never in the proof. |
| Hash-based signatures are stateful — what if the key is reused? | The vault datum stores the next allowed leaf and the validator forces it forward. Reuse is impossible by construction. |
| Why trust the attesters? | They see only a public Midnight record, not private data. k-of-n independent institutions; capture probability for 2-of-3 at 20% adversary is shown in the app and scales down with larger committees. |
| What's private exactly? | Name, ID, institution, marks, income. Public: one hash per vault per month. See PRIVACY.md. |
| Cost per month for a student? | ~0.3–0.6 ADA per claim on Cardano; Midnight DUST can be sponsored by the programme. |
| What did you build during the hackathon vs before? | Everything in this repository was written for UniHack. We reuse *ideas and algorithms* from our team's earlier post-quantum L1 research (HERITAGE.md), re-implemented for Cardano and Midnight. |
| What if the ADA price crashes? | Grandma chooses **steady dollars** by default: the same vault holds a USD stablecoin (USDM on mainnet, 1:1 USD-backed). Only families who want growth choose ADA, which earns ~2.5% from staking. A dollar pool can only feed dollar vaults, and the contract enforces that. |
| Is it audited? | No — hackathon code with 160 tests, an emulator that runs every transaction through a real Plutus VM, and a public security log (we found and fixed a critical bug ourselves). The tools refuse mainnet until an audit. Catalyst funding would cover an audit before mainnet. |
