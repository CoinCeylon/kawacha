# 🛡️ Kawacha (කවච · கவசம்) — quantum-safe, private savings vaults on Cardano + Midnight

> **A grandmother locks savings for her grandchild's education — in steady dollars, or in ADA that grows while it waits. It is released every month — only while the child is still studying — and stays safe for decades, even against future quantum computers. If she loses her words, the two people she trusts can help her get new ones.**

UniHack 2026 · Theme: *Blockchain for Real-World Adoption* · Tracks: **Privacy & Trusted Applications**, **Digital Finance**, **Governance & Social Impact** · **Hybrid: Cardano + Midnight** · Apache-2.0

**▶ Try it now: [kawacha.netlify.app](https://kawacha.netlify.app/)**. Nothing to install. Practice mode runs in your browser, with time travel to see months pass. **Use real Cardano** connects Lace on Preprod, or opens an in-browser Cardano sandbox where every transaction runs through the real Plutus scripts.

**🎬 Demo video:** [watch on YouTube](https://youtu.be/REPLACE_WITH_VIDEO_ID) (3 minutes)

---

## Overview

Kawacha is a savings vault for a child's education. A parent, grandparent or relative working abroad locks money once. A Cardano smart contract releases it to the student month by month, only while they are still studying. Nobody can take it early, and the vault stays safe for decades because its long-term key is quantum-safe. The student proves they are still eligible on Midnight, in zero knowledge, without handing over documents. Scholarship funds and alumni groups use the same vaults to pay students monthly from one shared pool.

The app speaks **සිංහල, தமிழ் and English**, shows amounts in rupees, and works on a phone with no crypto knowledge.

## Key features

- **Monthly time-release vaults** on Cardano, in **steady US dollars** (USDM on mainnet) or in **ADA that earns staking rewards** for the vault.
- **Quantum-safe guardian council**: the saver plus up to two trusted helpers; any *m* of *n* can stop the vault, with XMSS signatures verified inside the validator.
- **Social recovery**: if the saver loses her 12 words, her helpers install new keys for her on-chain.
- **Private eligibility on Midnight**: a zero-knowledge proof of "enrolled this term, income under the limit", with a new unlinkable code every month and a public log of every administrator access.
- **Donor drip pool**: one scholarship fund feeds every enrolled student a fixed amount per month, never all at once.
- **Quantum-safe sealed letters** from schools (ML-DSA-87 signatures, ML-KEM-1024 encryption).
- **Fair scholarship draw** with commit–reveal randomness anyone can re-check.
- **Elder-friendly app**: big buttons, three languages, rupee amounts, practice mode with time travel, and a live mode on real Cardano Preprod.

## Who it's for

| User | What they get |
|---|---|
| **Grandparents and parents** in Sri Lanka | Savings that reach the child gradually and only for education, with trusted helpers instead of a bank's paperwork |
| **Families working abroad** (USD 8.07 bn of remittances to Sri Lanka in 2025) | Money that arrives locked for school, released monthly and visible to the whole family |
| **Scholarship providers**: university bursary offices, alumni associations, NGOs (91,495 Mahapola and bursary students today) | Automatic monthly payouts, private eligibility checks and a public audit trail |
| **Students** | Money on time, without handing over ID and income documents every term |

More in [docs/ADOPTION.md](docs/ADOPTION.md).

## How it uses Cardano and Midnight

| Chain | What runs there |
|---|---|
| **Cardano** (Aiken, Plutus V3) | Five validators: the vault (vesting, top-ups, council stop, key rotation, social recovery), the receipt NFT, per-vault auto-staking, the donor drip pool, and the fair draw. XMSS/WOTS quantum-safe signatures are verified on-chain with `blake2b_256`. **15 transactions confirmed on Preprod** ([docs/DEPLOYMENTS.md](docs/DEPLOYMENTS.md)). |
| **Midnight** (Compact) | The eligibility contract: credentials committed by the issuer, a zero-knowledge `proveEligibility` that hides the vault id and the student's key, unlinkable monthly pseudonyms and a public access log. **Deployed on Midnight Preview** with a real proof accepted on-chain ([docs/midnight-deployment.json](docs/midnight-deployment.json)). |
| **Bridge** | Attesters read the month tag from Cardano and check the Midnight pseudonym; a 2-of-3 attester signature lets the vault release that month's money. |

## Sustainability

- **Families pay no platform fee**, only the Cardano network fee (about 0.2–0.6 ADA per action). Staking rewards usually cover that.
- **Revenue:** 0.5% on education top-ups from abroad, and Rs. 50 per active student per month from institutions. Kawacha takes **nothing** from staking rewards: the contract sends them back into the same vault.
- **Costs:** about USD 200 a month (chain data, three attester servers, a Midnight proof server, static hosting). Break-even is about 100 institution students plus USD 30 k of monthly top-ups, which is within a pilot.
- **Keeps working without us:** open source (Apache-2.0) and non-custodial. The contracts and the CLI are all anyone needs to use a vault.
- **No token of our own**, so there is nothing to speculate on.

Figures, sources and a three-year scenario: [docs/REVENUE.md](docs/REVENUE.md).

---

## Screens

| Home (සිංහල) | Steady dollars or growing ADA | Trusted helpers | Schools & donors | Student: sealed letter → private proof → money | Council stop, recovery, growth |
|---|---|---|---|---|---|
| ![](docs/screenshots/1-home-sinhala.png) | ![](docs/screenshots/7-steady-dollars-or-growing-ada.png) | ![](docs/screenshots/2-trusted-helpers.png) | ![](docs/screenshots/3-schools-and-donors.png) | ![](docs/screenshots/4-receive-private-proof.png) | ![](docs/screenshots/5-council-recovery-growth.png) |

## Why it matters

| Problem | Kawacha |
|---|---|
| Families save for education in cash, gold or bank deposits that a relative can spend early, and scholarship money is paid in lump sums that disappear in a month. | A **time-release vault**: money unlocks month by month, enforced by a Cardano smart contract nobody can override. |
| Scholarship boards need proof a student is still enrolled and still needy — so students hand over IDs, marks and family income documents again and again. | **Zero-knowledge eligibility on Midnight**: the student proves "enrolled this term, income below the limit" from their own phone. Nobody sees the documents. Every time an administrator opens a private file, a **public log entry** is written. |
| Savings for a child last 10–20 years. Today's wallet keys (elliptic curves) are expected to be breakable by large quantum computers within that window. | The vault's long-term control key is a **hash-based (XMSS/WOTS) quantum-safe signature, verified inside the Cardano validator** — measured at **~11% of a transaction's CPU budget**. |
| A single elderly saver can lose her recovery words — and then the money is stuck forever, or one person can be pressured into stopping it. | A **guardian council**: grandma + up to two trusted people, any *m* of *n* must agree, every signature quantum-safe. **Social recovery**: if she loses her words, her helpers install new ones for her on-chain. |
| Crypto prices swing; a child's school fees don't. | **Steady-dollar vaults**: the same vault, pool and council hold a USD stablecoin (mainnet **USDM**, 1:1 USD-backed; test dollars on Preprod). Amounts show in rupees. Grandma picks "💵 Steady dollars" (default) or "🌱 Growing ADA". |
| Locked savings earn nothing. | **Auto-stake**: every vault has its *own* staking credential, so its ADA earns Cardano staking rewards (~2.5%/yr) — and a contract rule lets rewards flow *only back into that vault*. |
| Donations to a scholarship fund get spent too fast, or grabbed by whoever applies just before a big gift. | A **donor drip pool**: one shared pool streams a fixed share per student per month into their vaults — never all at once, no back-pay for late joiners. |
| Students' documents travel by email and WhatsApp, readable by anyone who records them — today or with a future quantum computer. | **Quantum-safe sealed letters**: credentials signed with ML-DSA-87 and encrypted with **ML-KEM-1024** to a key made from the student's 12 words. |
| Monthly eligibility checks let observers follow a student across months. | **A new private code every month**: Midnight records are unlinkable pseudonyms; outsiders can't recompute them or link one month to the next; the vault id never appears in the proof. |
| Oversubscribed scholarships are decided behind closed doors. | A **commit–reveal fair draw** on Cardano: unpredictable if even one committee member is honest; anyone can re-check the winners in the app. |
| Crypto apps are unusable for elders. | Big buttons, **සිංහල / தமிழ் / English**, amounts in **rupees**, plain-language statuses, 12 "safety words" on paper — and an **"Explore the technology"** panel for anyone who wants to verify every hash and signature themselves. |

## What is technically new

1. **Post-quantum signatures verified on-chain on Cardano today** — no hard fork, no new builtin. Plutus has `blake2b_256`; a Winternitz/XMSS signature needs nothing else. TypeScript signs, Aiken verifies, byte-for-byte (cross-implementation test vectors).
2. **The ledger holds every one-time-key counter.** Stateful hash-based signatures fail catastrophically if a key is reused (NIST SP 800-208). Each guardian's `next_leaf` lives in the vault datum; the validator accepts only that leaf and forces `+1`. Reuse is impossible even if someone restores an old phone backup.
3. **Quantum-safe m-of-n multisig with social recovery, on Cardano.** A 2-of-3 council cancel verifies two XMSS signatures in one transaction (measured: 23% CPU, 51% memory). Lost words are replaced by the council — keys are recoverable without any custodian.
4. **Self-compounding staking with a per-vault credential.** A parameterised staking validator lets the beneficiary choose the pool and forces withdrawn rewards back into the same vault, where they vest on the vault's schedule.
5. **Unlinkable monthly ZK pseudonyms bridged to Cardano.** `nym = H(sk, tag, month)` is proven in-circuit; attesters read the tag from Cardano (never from the claimant) and only ever see one month's code.
6. **Risk-proportional cryptography.** Frequent, low-value monthly claims use fast Ed25519 attesters; the vault's long-lived, whole-balance control path uses the quantum-safe key.
7. **Post-quantum credentials end to end.** Institutions sign with **ML-DSA-87 (FIPS 204)** and deliver with **ML-KEM-1024 (FIPS 203) + AES-256-GCM**; only a commitment goes on Midnight.
8. **Anti-gaming donor drip.** A pool contract streams donations per student per period with no back-pay — the "stake-just-before-the-top-up" attack is closed by construction.
9. **Asset-generic vaults.** One validator holds ADA *or* any native token (USD stablecoin). Token vaults keep a separate ADA reserve that no action can drain; look-alike tokens from another policy count for nothing; a dollar pool can only feed dollar vaults.
10. **A local Plutus emulator in CI.** All 16 real transactions of the story are built by the Mesh builders and every script is executed by **Scalus** (a full Plutus V3 VM) on every test run. The very same script (`offchain/src/flows.ts`) runs on Preprod with one command. It already caught a critical bug before deployment — see [docs/SECURITY_LOG.md](docs/SECURITY_LOG.md).

## Verified results (all reproducible with `npm run verify`)

| Component | Tests | Highlights |
|---|---|---|
| `contracts/cardano` (Aiken v1.1.24, Plutus V3) | **83 passing** (81 unit + 2 property) | full-transaction tests for vault (council cancel, rotate, social recovery, claim, top-up), dollar vaults, auto-stake, drip pool (ADA + dollars), receipt policy and fair draw; 35+ attack scenarios rejected |
| `offchain` (Mesh SDK 1.9.1 + Scalus emulator) | **18 passing** | **all 16 story transactions built and executed by a real Plutus VM**, size ≤ 16 KB and budgets checked; one-guardian stop and stranger's quantum key rejected *by the scripts*; fully-vested money protected even from the council; datum round-trips; mainnet guard; Koios/Blockfrost provider selection |
| `contracts/midnight` (Compact 0.36.1, language 0.28) | **10 passing** (real compiled circuits on `@midnight-ntwrk/compact-runtime` 0.21) | private eligibility, unlinkable monthly pseudonyms, someone else's vault rejected, over-income / expired term / stolen credential rejected, access log |
| `packages/pq` | **20 passing** | WOTS, XMSS, vault-scoped key generations, ML-DSA-87 credentials, ML-KEM-1024 sealed letters (wrong reader, tampered body and forged sender all rejected) |
| `packages/core` | **30 passing** | vesting, council intents, RANDAO beacon, fair draw, oracle, attesters, staking growth, drip math |
| `services/attester` | **6 passing** | rotating-pseudonym checks, replay to another vault rejected, fake vault UTxO rejected, on-chain 2-of-3 |
| `app` | builds; both flows driven in headless Chromium, 0 console errors | dollar vault (default) + helpers 2-of-3 → dollar donor pool → sealed letter → private proof → claim → recovery → council stop; growing-ADA vault → compounding; ADA vault refused by the dollar pool |

**Measured on the emulator (real Mesh transactions, Scalus VM; limits 10 × 10⁹ CPU, 14 × 10⁶ mem, 16 KB):**

| Transaction | Size | CPU | Memory |
|---|---|---|---|
| Create vault + register + delegate stake | 4.4 KB | 0.11 × 10⁹ | 0.34 × 10⁶ |
| Private claim (2-of-3 attesters) | 6.5 KB | 0.25 × 10⁹ | 0.40 × 10⁶ |
| Guardian key rotation (1 XMSS signature) | 8.8 KB | 1.23 × 10⁹ (12%) | 3.79 × 10⁶ (27%) |
| Social recovery (2 XMSS signatures) | 11.3 KB | 2.36 × 10⁹ (24%) | 7.35 × 10⁶ (53%) |
| **2-of-3 quantum-safe council stop** | **10.9 KB** | **2.29 × 10⁹ (23%)** | **7.16 × 10⁶ (51%)** |
| Pool drip into a vault (2 scripts) | 9.9 KB | 0.29 × 10⁹ | 0.82 × 10⁶ |
| Compound staking rewards (2 scripts) | 7.7 KB | 0.16 × 10⁹ | 0.48 × 10⁶ |

Every transaction fits with the scripts inline — no reference-script deployment needed. **167 automated tests in total.**

**Live on Cardano Preprod — all 16 steps confirmed:** ADA vault (create + auto-stake, private 2-of-3-attester claim, top-up, re-delegate, **XMSS key rotation, social recovery and a quantum-safe 2-of-3 council stop, all verified by real Cardano nodes**) and dollar vault + donor pool (test-dollar mint, $1,000 vault, claim, pool create / donate / enroll / monthly drip, council stop). Explorer links for every transaction: [docs/DEPLOYMENTS.md](docs/DEPLOYMENTS.md).

**Use it yourself on real Cardano:** the app's **🔗 Use real Cardano** button connects Lace (or Eternl) on Preprod and creates, claims, tops up and council-stops a vault with the same transaction code. No wallet? The **in-browser sandbox** runs a local Cardano where every Plutus script executes in your browser (Scalus).

**Midnight Preview (ledger 9):** GitHub → Actions → **Midnight Preview deploy** → Run workflow deploys the eligibility contract and runs a real zero-knowledge proof. The result is committed to `docs/midnight-deployment.json`.

✅ **Deployed on Midnight Preview (13 Dec 2026):** contract `3ecb00c0e97d8b28b8b28052363bffa0e524e35fc8c4f7faed329bfccbcf76f4`. A student's real zero-knowledge eligibility proof was accepted on-chain (`proofsAccepted=1`). Transaction ids are in [docs/midnight-deployment.json](docs/midnight-deployment.json).

## Quick start

No configuration is needed to run the app or the tests. A `.env` file is only needed for the optional live Preprod run below.

```bash
# 1. prerequisites: Node 20+, then the two compilers (Aiken + Compact)
bash scripts/setup-tools.sh          # downloads aiken v1.1.24 and compactc 0.36.1 into ./tools
export PATH="$PWD/tools/bin:$PATH"

# 2. install and verify everything (contracts + all TypeScript tests + app build)
npm install                          # or: pnpm install
npm run verify                       # or: pnpm verify

# 3. try the app (practice mode, no wallet needed)
npm run app:dev                      # or: pnpm --filter ./app dev   → http://localhost:5173
```

**npm or pnpm?** Both are supported and tested (npm 10, pnpm 9 and 10, on paths with spaces). npm reads `workspaces` in `package.json`; pnpm reads `pnpm-workspace.yaml`. Pick one per checkout — don't mix lockfiles.

| Task | npm | pnpm |
|---|---|---|
| install | `npm install` | `pnpm install` |
| run the app | `npm run app:dev` | `pnpm --filter ./app dev` |
| all TypeScript tests | `npm test` | `pnpm -r test` |
| one package | `npm test -w packages/pq` | `pnpm --filter ./packages/pq test` |
| CLI | `npm run cli -w offchain -- address` | `pnpm --filter ./offchain cli address` |
| everything | `npm run verify` | `pnpm verify` |

**Windows PowerShell:** use folder filters (`--filter ./app`), not package names — PowerShell treats `@name` as a variable. If you must use a name, quote it: `pnpm --filter "@kawacha/app" dev`. The app runs natively on Windows; `scripts/*.sh` (compilers + full verify) need WSL2 or Git Bash.

**Live on Cardano Preprod** (only a throw-away test wallet with ~400 test ADA — the faucet gives plenty; chain data comes from **Koios**, no API key):

```bash
cp .env.example .env        # fill WALLET_MNEMONIC (a NEW Preprod test wallet) — nothing else needed
npm run demo:preprod        # 16 real transactions, ~25 min; writes docs/DEPLOYMENTS.md with explorer links
```

Step-by-step commands: [`docs/TESTNET_DEPLOY.md`](docs/TESTNET_DEPLOY.md).

## Repository map

```
contracts/cardano    Aiken validators: vault (council, recovery), receipt (one-shot mint), stake (auto-stake),
                     fund (donor drip pool), draw (RANDAO lottery)
contracts/midnight   Compact contract: ZK eligibility with rotating monthly pseudonyms + public access log
packages/pq          Quantum-safe crypto: WOTS / XMSS, recovery phrase, ML-DSA-87 credentials, ML-KEM-1024 letters
packages/core        Shared protocol logic: vesting, intents, beacon, fair draw, oracle, attesters, money
offchain             Mesh SDK transaction builders, Preprod CLI, one-command live demo, Scalus emulator
services/attester    k-of-n relay from Midnight eligibility records to Cardano attestations
app                  Trilingual big-button web app: families, students, schools & donors, technology explorer
docs                 Architecture, security, privacy, adoption brief, demo script, pitch, references
scripts              setup-tools.sh, verify-all.sh, vendor-aiken-deps.sh
```

## Documentation

- [Architecture](docs/ARCHITECTURE.md) · [Quantum security](docs/QUANTUM_SECURITY.md) · [Privacy (Midnight)](docs/PRIVACY.md)
- [Adoption brief — who uses it, who pays, why it lasts](docs/ADOPTION.md) · [Revenue model & unit economics](docs/REVENUE.md) · [Evidence of demand](docs/EVIDENCE.md)
- [Judging criteria map](docs/JUDGING.md)
- [Techniques from our team's L1 research](docs/HERITAGE.md) · [Testnet deployment](docs/TESTNET_DEPLOY.md) · [Live deployment links](docs/DEPLOYMENTS.md) · [Security log](docs/SECURITY_LOG.md) · [References](docs/REFERENCES.md)

## Safety

Testnet only (UniHack rule: Preview, Preprod or a local devnet, no real funds). The tools refuse mainnet unless explicitly unlocked after an audit. Never commit seed phrases, private keys or API keys — copy `.env.example` to `.env` (git-ignored). Contracts are unaudited hackathon code; see [docs/SECURITY_LOG.md](docs/SECURITY_LOG.md).

## License

Apache License 2.0 — see [LICENSE](LICENSE).
