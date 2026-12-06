# Privacy (Midnight)

## Who sees what

| Data | Where | Visible to |
|---|---|---|
| Student name, ID, university, marks, family income band | Student's phone (credential signed by the institution with ML-DSA-87) | Student only |
| Credential commitment `H(holder, term, band, institution, salt)` | Midnight `credentials` Merkle tree | Everyone — but it is a salted hash; reveals nothing |
| Monthly record `H(tag, period, nym)` with `nym = H(sk, tag, period)` | Midnight `eligibility` set | Everyone — but it looks random and can't be recomputed without the student's secret key |
| Which vault, which credential, which student produced a proof | Nowhere | Nobody — the vault id is a private witness; Merkle membership hides the leaf |
| This month's `nym` | Sent privately by the student to the attesters | Attesters only, one month at a time |
| The credential in transit | ML-KEM-1024 sealed letter | Only the student's phone |
| Administrator opened a file | Midnight `accessLog` (actor, subject tag, purpose, term) | Everyone, forever |

## The proof (contracts/midnight/src/kawacha_eligibility.compact)

`proveEligibility(vaultId, period)` checks, in zero knowledge:
1. the student knows the secret behind `holderKey`;
2. the credential leaf is in the issuer's tree (historic root accepted);
3. `credential.term == currentTerm`;
4. `credential.incomeBand ≤ maxIncomeBand`;
5. the record is built from `tag = H(holder, vaultId)` computed **in-circuit** from the student's own key — so only the bound student can produce a record for that vault's tag (test: *a different eligible student cannot prove for someone else's vault*).

Only `period` (a public circuit argument) and the record hash are disclosed.

## Rotating pseudonyms (unlinkable months)

Version 1 published `H(vault, tag, period)`. Anyone who knew a vault's public datum could recompute it and learn "this vault belongs to a low-income student at this university" — and follow them month by month. Version 2 fixes that: the record includes a per-month pseudonym derived from the secret key, the vault id is a witness, and the attester receives only the current month's pseudonym. It reads the vault's tag from **Cardano itself** (Blockfrost), never from the claimant, so a valid pseudonym can't be replayed against another vault (attester test). The compiler's disclosure analysis forced us to annotate the single safe disclosure (the Merkle root, which is already public).

## Transparency replaces trust

Institutions must sometimes view a student's file (appeals, audits). `logAccess(subject, purpose)` is issuer-only and appends a permanent public record; the issuer's backend refuses to serve a file without a fresh log entry. Students and journalists can audit how often their data was touched — a deterrent that needs no special cryptography.

## Tests

`contracts/midnight/test/eligibility.test.ts` runs the compiled circuits with `@midnight-ntwrk/compact-runtime` 0.21: success path, non-issuer issuance, un-issued credential, over-income, expired term, stolen credential, and the access log.
