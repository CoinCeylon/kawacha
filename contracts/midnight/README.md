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

## Deploy to Midnight Preview (ledger 9)

**One click:** GitHub → **Actions** → **Midnight Preview deploy** → **Run workflow**. GitHub's Linux machine compiles the contract with ZK keys, starts proof server 9.0.2, gets tNIGHT from the Preview faucet, registers DUST, and then:

1. deploys the contract,
2. issues one student credential,
3. runs a **real zero-knowledge `proveEligibility`** from the student's private state,
4. writes a public access-log entry,
5. reads the public ledger back and checks that the eligibility record is there.

The contract address and transaction ids are committed to `docs/midnight-deployment.json`.

**On your own Linux/macOS/WSL machine:** see [deploy/README.md](deploy/README.md).
