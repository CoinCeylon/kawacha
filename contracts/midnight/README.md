# Midnight contract (Compact)

`src/kawacha_eligibility.compact` — students prove eligibility in zero knowledge; the institution's every access to private files is logged publicly.

| Circuit | Who | Effect |
|---|---|---|
| `issueCredential(leaf)` | issuer | add a credential commitment to the Merkle tree |
| `setTerm(term, maxBand)` | issuer | start a new term / change the income limit |
| `proveEligibility(vaultId, period)` | student | ZK proof → public record `H(vault, tag, period)` |
| `logAccess(subject, purpose)` | issuer | permanent public access record |
| pure: `holderKey`, `issuerKey`, `credentialLeaf`, `beneficiaryTag`, `eligibilityRecord` | anyone | same hashes off-chain |

`src/witnesses.ts` implements the private inputs (secret key, credential, Merkle path).

## Commands
```bash
compactc --skip-zk src/kawacha_eligibility.compact managed/kawacha_eligibility   # fast compile (Compact 0.36.1)
compact compile +0.36.1 src/kawacha_eligibility.compact managed/kawacha_eligibility  # full build with ZK keys
npm test -w contracts/midnight                                                   # 8 tests on the real compiled circuits
```
The compiled output in `managed/` is committed so the tests and the attester run without the compiler.
