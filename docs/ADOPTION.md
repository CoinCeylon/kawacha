# Adoption brief — who uses it, who pays, why it is still running in a year

## Who uses it

1. **Families (first users).** Grandparents and parents — including the large Sri Lankan diaspora sending money home — who want savings to reach a child *gradually* and *only for education*. Pain today: lump-sum gifts are spent early or diverted; bank "education plans" have rigid terms and paperwork.
2. **Scholarship providers (first paying customers).** University bursary schemes, alumni associations, NGOs and CSR programmes that pay monthly stipends and must check enrolment and need every term.
3. **Students.** Receive money on time without re-submitting income documents; can verify a lottery was fair.

## Who pays

| Payer | What they pay | Why it is worth it |
|---|---|---|
| Scholarship programme | Rs. 50 per active student per month (see [REVENUE.md](REVENUE.md)) | Removes manual monthly eligibility checks, gives donors a public audit trail, cuts fraud and late payments |
| Donors / CSR budgets | Nothing extra — they fund the vault | Every rupee traceable on Cardano; quarterly impact report generated from chain data |
| Families | No platform fee; only the Cardano network fee (~0.2–0.6 ADA per action) | Cheaper and more flexible than a fixed-term product; nobody can raid the savings; the savings **earn ~2.5%/yr staking** while they wait; lost words are **recoverable** through trusted helpers |
| Alumni associations, CSR budgets | Fund the **drip pool** | One donation feeds every enrolled student month by month, with a public runway ("enough for 9 more months") |
| Attesters (universities) | Run a node; earn a small per-attestation fee | Replaces paper verification letters they already issue |

Cardano fees are paid in tiny ADA amounts (a claim is ~0.3–0.6 ADA); Midnight fees are paid in DUST, which applications can sponsor so students never need tokens. **No token of our own** — nothing to speculate on.

## Why it is still running in a year

- **The product earns its own keep for users:** staking rewards (~2.5%/yr) usually exceed Cardano transaction costs for monthly claims, so a vault is cheaper to hold than it costs to use.
- **Open source (Apache-2.0)** and **non-custodial**: vaults keep working even if our team disappears — the contracts and the CLI are all anyone needs.
- **Pilot path:** one faculty bursary scheme (≈50 students) for a semester → university-wide → alumni and NGO programmes. The first pilot needs no change to university systems: the registry signs credentials with our issuer tool.
- **Funding:** Project Catalyst proposal for the audit and mainnet launch; per-disbursement fees cover hosting the attester and the app.
- **Regulatory posture:** we never hold user funds; institutions remain responsible for their eligibility decisions; the access log supports data-protection accountability.

## Where blockchain and privacy add real value

| Need | Without blockchain | With Kawacha |
|---|---|---|
| Money released only on schedule | Trust a bank / relative / administrator | Enforced by a validator nobody controls |
| Proof of eligibility without exposing the student | Photocopies of IDs and income letters | Zero-knowledge proof on Midnight |
| Donor transparency | PDF reports | Every vault and payout verifiable on-chain |
| Fair selection | Closed-door decisions | Commit–reveal draw anyone can re-compute |
| 20-year safety | Hope keys stay unbroken | Quantum-safe control key verified on-chain |

## Assumptions (stated, not hidden)

- Universities are willing to act as credential issuers and attesters for a pilot (to be validated with one faculty during the hackathon period).
- Users receive ADA through existing on-ramps; the app shows rupee amounts using a median of public price feeds.
- Monthly claim fees are acceptable relative to stipend size (Rs. 5,000+ per month).
