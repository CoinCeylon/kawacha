# Revenue model and unit economics

> Every figure marked **[source]** is public data (links at the bottom). Every figure marked **[assumption]** is ours, to be validated in the pilot.

## Who pays, who doesn't

| Party | Pays? | Why |
|---|---|---|
| A grandmother creating a vault for one child | **No platform fee.** Only the Cardano network fee (measured: ~0.2–0.6 ADA per action) | Trust first. Families are the reason institutions join. |
| Overseas family topping up a child's vault ("education remittance") | **0.5% of each top-up** [assumption] | Money arrives locked for education, released monthly and visible to the whole family. It cannot be diverted. |
| Universities' welfare / bursary offices, alumni scholarship pools, NGOs | **Rs. 50 per active student per month** [assumption] | Replaces manual monthly disbursement, eligibility paperwork and audits with an automatic, private, auditable drip. |
| Staking rewards | **We take nothing** | `stake.ak` sends rewards only back into the same vault. A protocol that cannot skim the yield earns trust. |

## Market (Sri Lanka first)

- **Remittances:** Sri Lanka received **USD 8.07 billion** in workers' remittances in 2025 **[source 1]**, and **310,915** people left for foreign employment that year **[source 2]**. Many of these families send money home for school and university costs.
- **Scholarships:** **91,495** state-university students receive Mahapola scholarships or bursaries **[source 3]**. The Mahapola instalment is now **Rs. 10,000 a month** **[source 4]**. These are monthly, conditional, attendance-linked payments: exactly the flow Kawacha automates.

## Three-year scenario [assumptions]

| | Year 1 (pilot) | Year 2 | Year 3 |
|---|---|---|---|
| Institutions (welfare offices, alumni pools, NGOs) | 3 | 15 | 40 |
| Active students on institution plans | 500 | 4,000 | 10,000 (≈ 11% of today's Mahapola + bursary students) |
| Institution revenue (Rs. 50 × students × 12) | Rs. 0.3 M | Rs. 2.4 M | Rs. 6.0 M |
| Diaspora education top-ups per month | USD 20 k | USD 250 k | USD 1 M |
| Top-up revenue (0.5%) per year | USD 1.2 k | USD 15 k | USD 60 k |
| **Total (at Rs. 300 / USD)** | **≈ Rs. 0.66 M** | **≈ Rs. 6.9 M** | **≈ Rs. 24 M** |

## Costs [assumptions]

| Item | Monthly |
|---|---|
| Chain data (Koios paid tier, or own node + Ogmios) | USD 0–100 |
| 3 attester servers (independent operators, small VMs) | USD 30 |
| Midnight proof server + indexer access | USD 50 |
| Hosting the app (static) | USD 0–20 |
| **Running cost** | **≈ USD 200 / month (≈ Rs. 60 k)** |

The service breaks even at roughly **100 institution students + USD 30 k of monthly top-ups**. That is within the pilot.

## What we are deliberately *not* doing

- **No token of our own.** Fees are in rupees (institutions) or taken from the top-up asset (diaspora).
- **No custody.** Funds sit in a script that we cannot move. The 2-of-3 quantum-safe council belongs to the family.
- **No yield skimming.** See above.

## Risks and how the model handles them

| Risk | Answer |
|---|---|
| ADA price swings | Families default to **steady-dollar vaults** (USD stablecoin, e.g. USDM on mainnet). Growing-ADA vaults are opt-in. |
| Regulation of crypto in Sri Lanka | Testnet today. Before mainnet: legal review, licensed on/off-ramp partners for rupees, and institutions as the first customers (B2B, KYC'd). |
| Institutions are slow to adopt | Start with alumni associations and NGOs (fast decisions), then university welfare offices with the pilot's evidence. |

## Sources

1. CBSL data reported by Ada Derana Biz: "Sri Lanka's Workers' Remittances Surpass USD 8 Billion for First Time in History in 2025" (10 Jan 2026). https://bizenglish.adaderana.lk/sri-lankas-workers-remittances-surpass-usd-8-billion-for-first-time-in-history-in-2025
2. Daily FT: "Workers' remittances record highest-ever February inflow". https://www.ft.lk/front-page/Workers-remittances-record-highest-ever-February-inflow/44-789300
3. Parliament of Sri Lanka: "91,495 Students in Sri Lanka's State Universities Receive Mahapola and Student Bursaries". https://www.parliament.lk/en/home/parliament-news/view/5324
4. The Morning: Mahapola allowance doubled from Rs. 5,000 to Rs. 10,000. https://www.themorning.lk/articles/AhRSdM85lcEydfGFxPgv
