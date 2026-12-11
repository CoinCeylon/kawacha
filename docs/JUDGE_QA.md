# Judge Q&A: practise these out loud

Answer in **one sentence first**, then one supporting fact, then stop. Point at the screen (DEPLOYMENTS.md, the app, the Explore page) whenever you can.

## Viability

**1. "What if ADA crashes?"**
Grandma picks **steady dollars** by default: the same vault holds a USD stablecoin (USDM on mainnet), and amounts show in rupees. Only families who want growth choose ADA. *Proof:* dollar vault, claim, pool drip and council stop are live on Preprod (DEPLOYMENTS.md, steps 9–16).

**2. "Who pays you?"**
Institutions pay Rs. 50 per active student per month, and diaspora top-ups pay 0.5%. Families creating a vault pay nothing beyond the network fee. *Fact:* Sri Lanka received USD 8.07 bn in remittances in 2025, and 91,495 university students get Mahapola or bursaries. See REVENUE.md.

**3. "Why would a university use this instead of a bank transfer?"**
A bank transfer can't stop when a student drops out, can't prove eligibility privately, and needs paperwork every month. Kawacha releases monthly only while study is proven, and every payment is auditable on chain.

**4. "Is crypto even legal for this in Sri Lanka?"**
We are testnet-only today. Before mainnet we need a legal review and licensed rupee on/off-ramp partners, and our first customers are institutions (B2B, KYC'd). The protocol holds no custody, because funds sit in a script nobody else controls.

**5. "Do real people want this?"**
*(Use the pilot kit results.)* "We spoke to N people. [Quote]. [Organisation] sent a letter of interest."

## Technical

**6. "Is the quantum-safe part real or a slide?"**
Real: the vault contract verifies **XMSS hash-based signatures inside Plutus V3**. A 2-of-3 council stop, a key rotation and a social recovery were all **accepted by Cardano Preprod nodes** (DEPLOYMENTS.md, steps 6–8). Cost: 23% of the per-transaction CPU budget.

**7. "Isn't on-chain post-quantum verification too expensive?"**
On Ethereum, the poqeth study found full on-chain verification often prohibitively costly. On Cardano, our 2-of-3 XMSS council stop is 2.29 × 10⁹ CPU (23%) and 10.9 KB, so it fits in one ordinary transaction.

**8. "XMSS is stateful. What if a key is reused?"**
The ledger itself stores each guardian's `next_leaf` and refuses any other leaf. Keys are **vault-scoped**, so one phrase can never reuse a leaf across vaults. We found and fixed that issue ourselves (SECURITY_LOG.md).

**9. "Why bother with quantum safety now?"**
Education savings run for 10–18 years. Signatures made today with ECDSA or Ed25519 must stay safe until the child graduates, and NIST has already standardised the replacements (FIPS 203/204, SP 800-208).

**10. "How is the student's privacy protected?"**
Midnight proves "enrolled, income below the band, not expired" without revealing who the student is. The on-chain record is a **pseudonym that changes every month**, so two months can't be linked. Attesters see only that record.

**11. "What if the attesters collude?"**
2-of-3 independent attesters must sign. They cannot redirect funds, because payouts go only to the receipt holder. At worst they could block a claim, and then the family council can still act. The committee can grow (Explore page shows the maths).

**12. "What if grandma loses her 12 words?"**
Social recovery: 2 of her 3 helpers sign to install a new key. It has run on Preprod (step 7).

**13. "Is it audited?"**
No. It's hackathon code: 167 automated tests, an emulator that runs every transaction through a real Plutus VM, and a public security log of 5 issues we found and fixed ourselves, including a critical one. The tools refuse mainnet until an audit.

**14. "Why Cardano and Midnight?"**
Cardano's eUTxO model gives deterministic fees and lets us measure every script's cost before sending, which is what made on-chain XMSS practical. Midnight gives native zero-knowledge proofs for the private eligibility check.

**15. "Is Midnight deployed?"**
*(Be honest about the status on the day.)* The circuits compile and pass 10 tests with the official runtime, and the Preview deployment script is in `contracts/midnight`. *If deployed:* show the contract address.

## Product

**16. "Isn't this too complicated for a grandmother?"**
She sees 5 big buttons in Sinhala, Tamil or English, with amounts in rupees. Everything quantum-safe happens underneath. *(If you have one, show the usability-test time: "Mrs. X finished in N minutes.")*

**17. "What's the one thing you'd build next?"**
A pilot with one institution, then mainnet after an audit.

---

**Rules for the finale:** never say "world first", say "**the first we know of on Cardano**". Never claim users or partners you don't have. If you don't know, say "we haven't measured that yet; here is how we would."
