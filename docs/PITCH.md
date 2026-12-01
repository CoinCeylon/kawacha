# Finale pitch (5 minutes + Q&A)

1. **Hook (30 s)** — "Every Sri Lankan family has a story about savings that didn't reach the child they were meant for." Show the grandmother → granddaughter story.
2. **Problem (45 s)** — lump sums get spent; scholarship checks expose sensitive documents every term; long-term savings face a quantum deadline.
3. **Live demo (2 min)** — follow DEMO_SCRIPT.md rows 0:15–2:30 in practice mode; show one real Preprod transaction in the explorer.
4. **Why it's hard (45 s)** — quantum-safe signatures verified *on Cardano today* (11% CPU, measured); the ledger holds the one-time-key counter; ZK eligibility on Midnight; hybrid bridge.
5. **Business (45 s)** — scholarship programmes pay per disbursement; families pay a small creation fee; no speculative token; pilot plan with one faculty.
6. **Close (15 s)** — "Kawacha: safe savings, private eligibility, built to last decades."

## Prepared answers

| Likely question | Answer |
|---|---|
| Why not just use a bank? | Banks can't prove eligibility privately, can't give donors a public audit trail, and offer rigid products. Kawacha is non-custodial and programmable; banks can be partners as on-ramps. |
| Is Cardano itself quantum-safe? | No — ordinary wallet keys are elliptic-curve. We protect the part that matters for decades (vault control) with a hash-based signature verified inside our validator. Fee inputs remain classical; that is disclosed in QUANTUM_SECURITY.md. |
| Hash-based signatures are stateful — what if the key is reused? | The vault datum stores the next allowed leaf and the validator forces it forward. Reuse is impossible by construction. |
| Why trust the attesters? | They see only a public Midnight record, not private data. k-of-n independent institutions; capture probability for 2-of-3 at 20% adversary is shown in the app and scales down with larger committees. |
| What's private exactly? | Name, ID, institution, marks, income. Public: one hash per vault per month. See PRIVACY.md. |
| Cost per month for a student? | ~0.3–0.6 ADA per claim on Cardano; Midnight DUST can be sponsored by the programme. |
| What did you build during the hackathon vs before? | Everything in this repository was written for UniHack. We reuse *ideas and algorithms* from our team's earlier post-quantum L1 research (HERITAGE.md), re-implemented for Cardano and Midnight. |
| Is it audited? | No — hackathon code with 97 tests. Catalyst funding would cover an audit before mainnet. |
