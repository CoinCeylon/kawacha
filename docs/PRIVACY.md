# Privacy (Midnight)

## Who sees what

| Data | Where | Visible to |
|---|---|---|
| Student name, ID, university, marks, family income band | Student's phone (credential signed by the institution with ML-DSA-87) | Student only |
| Credential commitment `H(holder, term, band, institution, salt)` | Midnight `credentials` Merkle tree | Everyone — but it is a salted hash; reveals nothing |
| "Vault V is eligible for period P" `H(vault, tag, period)` | Midnight `eligibility` set | Everyone |
| Which credential produced the proof | Nowhere | Nobody (Merkle membership hides the leaf) |
| Administrator opened a file | Midnight `accessLog` (actor, subject tag, purpose, term) | Everyone, forever |

## The proof (contracts/midnight/src/kawacha_eligibility.compact)

`proveEligibility(vaultId, period)` checks, in zero knowledge:
1. the student knows the secret behind `holderKey`;
2. the credential leaf is in the issuer's tree (historic root accepted);
3. `credential.term == currentTerm`;
4. `credential.incomeBand ≤ maxIncomeBand`;
5. the vault's `beneficiary_tag == H(holder, vaultId)` — so only the bound student can unlock that vault.

Only the record hash is disclosed. The compiler's disclosure analysis forced us to annotate the single safe disclosure (the Merkle root, which is already public).

## Transparency replaces trust

Institutions must sometimes view a student's file (appeals, audits). `logAccess(subject, purpose)` is issuer-only and appends a permanent public record; the issuer's backend refuses to serve a file without a fresh log entry. Students and journalists can audit how often their data was touched — a deterrent that needs no special cryptography.

## Tests

`contracts/midnight/test/eligibility.test.ts` runs the compiled circuits with `@midnight-ntwrk/compact-runtime` 0.21: success path, non-issuer issuance, un-issued credential, over-income, expired term, stolen credential, and the access log.
