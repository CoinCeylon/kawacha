# 🛡️ Kawacha (කවච · கவசம்) — quantum-safe, private savings vaults on Cardano + Midnight

> **A grandmother locks savings for her grandchild's education. The money is released every month — only while the child is still studying — and stays safe for decades, even against future quantum computers.**

UniHack 2026 · Theme: *Blockchain for Real-World Adoption* · Tracks: **Privacy & Trusted Applications**, **Digital Finance**, **Governance & Social Impact** · **Hybrid: Cardano + Midnight** · Apache-2.0

---

## Screens

| Home (සිංහල) | Safety words | Private proof → money | Quantum-safe cancel + explorer |
|---|---|---|---|
| ![](docs/screenshots/1-home-sinhala.png) | ![](docs/screenshots/2-safety-words.png) | ![](docs/screenshots/3-receive-private-proof.png) | ![](docs/screenshots/4-quantum-safe-cancel-and-explorer.png) |

## Why it matters

| Problem | Kawacha |
|---|---|
| Families save for education in cash, gold or bank deposits that a relative can spend early, and scholarship money is paid in lump sums that disappear in a month. | A **time-release vault**: money unlocks month by month, enforced by a Cardano smart contract nobody can override. |
| Scholarship boards need proof a student is still enrolled and still needy — so students hand over IDs, marks and family income documents again and again. | **Zero-knowledge eligibility on Midnight**: the student proves "enrolled this term, income below the limit" from their own phone. Nobody sees the documents. Every time an administrator opens a private file, a **public log entry** is written. |
| Savings for a child last 10–20 years. Today's wallet keys (elliptic curves) are expected to be breakable by large quantum computers within that window. | The vault's long-term control key is a **hash-based (XMSS/WOTS) quantum-safe signature, verified inside the Cardano validator** — measured at **~11% of a transaction's CPU budget**. |
| Oversubscribed scholarships are decided behind closed doors. | A **commit–reveal fair draw** on Cardano: unpredictable if even one committee member is honest; anyone can re-check the winners in the app. |
| Crypto apps are unusable for elders. | Big buttons, **සිංහල / தமிழ் / English**, amounts in **rupees**, plain-language statuses, 12 "safety words" on paper — and an **"Explore the technology"** panel for anyone who wants to verify every hash and signature themselves. |

## What is technically new

1. **Post-quantum signatures verified on-chain on Cardano today** — no hard fork, no new builtin. Plutus has `blake2b_256`; a Winternitz/XMSS signature needs nothing else. TypeScript signs, Aiken verifies, byte-for-byte (cross-implementation test vectors).
2. **The ledger holds the one-time-key counter.** Stateful hash-based signatures fail catastrophically if a key is reused (NIST SP 800-208). The vault datum stores `pq_next_leaf`; the validator accepts only that leaf and forces `+1`. Reuse is impossible even if the guardian restores an old phone backup.
3. **Risk-proportional cryptography.** Frequent, low-value monthly claims use fast Ed25519 attesters; the vault's long-lived, whole-balance control path uses the quantum-safe key.
4. **Hybrid privacy bridge.** Midnight proves eligibility in zero knowledge; a k-of-n attester committee relays only the public record hash to Cardano.
5. **Post-quantum credentials.** Institutions sign student credentials with **ML-DSA-87 (Dilithium 5, FIPS 204)**; only a commitment goes on Midnight.

## Verified results (all reproducible with `npm run verify`)

| Component | Tests | Highlights |
|---|---|---|
| `contracts/cardano` (Aiken v1.1.24, Plutus V3) | **41 passing** (39 unit + 2 property, 200 fuzz runs) | full-transaction tests for claim / top-up / cancel / rotate / draw, 11 attack scenarios rejected |
| `contracts/midnight` (Compact 0.36.1, language 0.28) | **8 passing** (real compiled circuits on `@midnight-ntwrk/compact-runtime` 0.21) | private eligibility, issuer-only issuance, over-income & expired-term rejected, stolen credential rejected, access log |
| `packages/pq` | **15 passing** | WOTS, XMSS, recovery phrase → key generations, ML-DSA-87 credentials, BLAKE2b vector = Plutus builtin |
| `packages/core` | **25 passing** | vesting, intents, RANDAO beacon, fair draw, oracle median/2σ/clamp, attesters |
| `offchain` (Mesh SDK 1.9.1) | **5 passing** | blueprint → addresses, datum CBOR round-trip, receipt policy params |
| `services/attester` | **3 passing** | signs only when the Midnight record exists, satisfies on-chain 2-of-3 |
| `app` | builds; full flow driven in headless Chromium | create → prove → claim → time-travel → quantum-safe cancel → re-verify → forge rejected |

**On-chain cost of a quantum-safe guardian cancel (full transaction):** 1.20 × 10⁹ CPU (12% of the 10 × 10⁹ limit), 3.70 × 10⁶ memory (26% of 14 × 10⁶). A claim with two eligibility attestations: 0.25 × 10⁹ CPU.

## Quick start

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

Live on Cardano Preprod (needs a free Blockfrost key and a throw-away test wallet): see [`docs/TESTNET_DEPLOY.md`](docs/TESTNET_DEPLOY.md).

## Repository map

```
contracts/cardano    Aiken validators: vault (spend), receipt (one-shot mint), draw (RANDAO lottery)
contracts/midnight   Compact contract: ZK eligibility proofs + public privacy-access log
packages/pq          Quantum-safe crypto: WOTS / XMSS over BLAKE2b, recovery phrase, ML-DSA-87 credentials
packages/core        Shared protocol logic: vesting, intents, beacon, fair draw, oracle, attesters, money
offchain             Mesh SDK transaction builders + Preprod CLI
services/attester    k-of-n relay from Midnight eligibility records to Cardano attestations
app                  Trilingual big-button web app with an in-browser technology explorer
docs                 Architecture, security, privacy, adoption brief, demo script, pitch, references
scripts              setup-tools.sh, verify-all.sh
```

## Documentation

- [Architecture](docs/ARCHITECTURE.md) · [Quantum security](docs/QUANTUM_SECURITY.md) · [Privacy (Midnight)](docs/PRIVACY.md)
- [Adoption brief — who uses it, who pays, why it lasts](docs/ADOPTION.md)
- [2–4 minute demo video script](docs/DEMO_SCRIPT.md) · [Finale pitch + judge Q&A](docs/PITCH.md) · [Judging criteria map](docs/JUDGING.md)
- [Techniques from our team's L1 research](docs/HERITAGE.md) · [Testnet deployment](docs/TESTNET_DEPLOY.md) · [References](docs/REFERENCES.md)

## Safety

Testnet only. Never commit seed phrases, private keys or API keys — copy `.env.example` to `.env` (git-ignored). Contracts are unaudited hackathon code.

## License

Apache License 2.0 — see [LICENSE](LICENSE).
