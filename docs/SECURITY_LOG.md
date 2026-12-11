# Security log

Kawacha is unaudited hackathon code. This log records every security issue we found ourselves, how we found it, and the test that now guards it, so reviewers can judge our process as well as our code.

## 2026-12-07 · CRITICAL · council check skipped when a cancel closes the vault — fixed

**What.** `GuardianCancel` computed the council approval in a `let` and used it only in the *partial-cancel* branch. Aiken lets are lazy: the compiler inlined `council.approve(...)` into the one branch that used it. In the *closing* branch (everything vested so far already claimed) **no XMSS signature was checked at all**. Anyone could send a cancel with an empty signature list and take all the unvested money.

**How we found it.** The new Scalus emulator reported that a 2-of-3 council stop cost **0.20 × 10⁹ CPU**, while social recovery (the same two XMSS checks) cost 2.39 × 10⁹. Two XMSS verifications cannot be that cheap.

**Fix.** `validators/vault.ak` now forces the check on every path, before branching:

```aiken
let guardians = council.approve(d.guardians, d.guardian_threshold, intent.cancel_intent(d.vault_id, dest), sigs)
expect list.length(guardians) == list.length(d.guardians)
```

**Guards.** `closing_cancel_without_signatures_fails`, `closing_cancel_with_signatures_for_other_dest_fails`, `closing_cancel_with_council_succeeds` (Aiken). We confirmed the first test **fails on the old code**. The e2e test also asserts that every council, recovery and rotation transaction spends > 1 × 10⁹ CPU, so a skipped XMSS check would show up again. Council stop now measures 2.29 × 10⁹ CPU.

**Lesson.** In Aiken, a validation in a `let` only runs where its value is used. Every check that must always run is now an `expect`, or a term of the final `and { … }`.

## 2026-12-07 · HIGH · one guardian phrase across two vaults could reuse a one-time key — fixed

**What.** The CLI derived guardian keys as `guardianKey(phrase, generation 0)` for *every* vault. If the same person guarded two vaults, leaf 0 of the same XMSS tree could sign a cancel for vault A and another for vault B. WOTS is a one-time signature: two signatures from one leaf leak enough of the secret to forge a third. The on-chain `next_leaf` counter prevents reuse inside one vault, but each vault has its own counter.

**Fix.** Keys are now **vault-scoped**: `vaultGuardianKey(phrase, vaultId, generation, height)` derives a separate tree from `H(0x09 ‖ "kawacha/xmss/vault" ‖ vault_id ‖ master)`. The same 12 words still recover every vault, and the trees never overlap. Used by the CLI, the live demo and the app.

**Guard.** `packages/pq/test/pq.test.ts › vault-scoped guardian keys`: different vaults give different roots, and the same vault gives a reproducible root.

## 2026-12-07 · MEDIUM · claim amount computed on unrounded time — fixed

**What.** The off-chain builders computed "vested so far" from `now − 60 s`. The ledger shows scripts the validity lower bound **rounded down to the start of its slot**. A claim built within one second after a period boundary therefore expected one more tranche than the chain allowed, and was rejected (no loss of funds, but a failed claim for the user).

**Found by** the first emulator run. **Fix:** every builder now uses `lowerBound()`, which returns the slot *and* its exact start time. The attester signs `claimPeriod(ctx, d)`, computed the same way.

## 2026-12-12 · MEDIUM · dollar vault output below the ledger's minimum ADA — fixed

**What.** Dollar vaults kept a fixed 2 ADA reserve. A vault output carries the token *and* a large inline datum (three guardians' quantum-safe keys), and the ledger needs `(160 + bytes) × 4310` lovelace for that: 2.73 ADA. Cardano Preprod rejected the transaction (`BabbageOutputTooSmallUTxO`). No funds were at risk; the vault simply could not be created.

**How we found it.** Live on Preprod. The emulator had not modelled the min-UTxO rule.

**Fix.** Every builder now raises each output to the ledger minimum for its size. The validators only require "at least", so extra ADA is always accepted. The emulator now enforces the same ledger rule, and the 16-transaction CI story reproduced the failure before the fix.

## Rules of the road

- Testnet only. `KAWACHA_NETWORK=mainnet` is refused unless `KAWACHA_ALLOW_MAINNET=I_UNDERSTAND_UNAUDITED_REAL_FUNDS` is set, and that should happen only after an external audit.
- Provider keys are checked against the network they are used on (a Blockfrost key for another network is refused).
- Before any mainnet use: an external audit of `contracts/cardano`, a review of the WOTS/XMSS parameter choices against NIST SP 800-208, and a bug bounty.
