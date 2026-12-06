# Midnight contract (Compact)

`src/kawacha_eligibility.compact` (v2) — students prove eligibility in zero knowledge with a **new unlinkable pseudonym every month** (the vault id stays private); the institution's every access to private files is logged publicly.

| Circuit | Who | Effect |
|---|---|---|
| `issueCredential(leaf)` | issuer | add a credential commitment to the Merkle tree |
| `setTerm(term, maxBand)` | issuer | start a new term / change the income limit |
| `proveEligibility(period)` | student | ZK proof → public record `H(tag, period, nym)`, `nym = H(sk, tag, period)` |
| `logAccess(subject, purpose)` | issuer | permanent public access record |
| pure: `holderKey`, `issuerKey`, `credentialLeaf`, `beneficiaryTag`, `monthlyPseudonym`, `eligibilityRecord` | anyone | same hashes off-chain |

`src/witnesses.ts` implements the private inputs (secret key, credential, Merkle path, target vault).

## Commands
```bash
compactc --skip-zk src/kawacha_eligibility.compact managed/kawacha_eligibility   # fast compile (Compact 0.36.1)
compact compile +0.36.1 src/kawacha_eligibility.compact managed/kawacha_eligibility  # full build with ZK keys
npm test -w contracts/midnight                                                   # 10 tests on the real compiled circuits
```
The compiled output in `managed/` is committed so the tests and the attester run without the compiler.
