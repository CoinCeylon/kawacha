# Architecture

```mermaid
flowchart LR
  subgraph Phone["User devices (keys never leave)"]
    G["Grandma / institution<br/>12 safety words → XMSS key"]
    S["Student<br/>Midnight secret + ML-DSA credential"]
    W["Lace / Eternl wallet (CIP-30)"]
  end
  subgraph Midnight["Midnight (privacy)"]
    E["kawacha_eligibility.compact<br/>credential tree · eligibility set · access log"]
  end
  subgraph Relay["Attester committee (k-of-n)"]
    A1["University registry"]; A2["Scholarship board"]; A3["Independent auditor"]
  end
  subgraph Cardano["Cardano (settlement)"]
    V["vault.ak<br/>time-release + XMSS guardian"]
    R["receipt.ak<br/>one-shot claim NFT"]
    D["draw.ak<br/>commit–reveal lottery"]
  end
  S -- "ZK proof: enrolled, income ≤ limit" --> E
  E -- "public record hash only" --> A1 & A2 & A3
  A1 & A2 -- "Ed25519 attestations" --> V
  G -- "create (mint receipt + lock)" --> R --> V
  G -- "cancel / rotate (quantum-safe sig)" --> V
  W -- "claim with receipt NFT" --> V
```

## Components

| Layer | File(s) | Responsibility |
|---|---|---|
| Settlement | `contracts/cardano/validators/vault.ak` | Holds the money. Enforces the vesting schedule, receipt-holder claims, k-of-n eligibility attestations, quantum-safe guardian cancel/rotate, anti double-satisfaction. |
| Creation | `contracts/cardano/validators/receipt.ak` | One-shot policy: mints exactly one receipt NFT per vault and rejects malformed vaults at creation (under-funded, pre-released, impossible threshold, bad key sizes). |
| Fairness | `contracts/cardano/validators/draw.ak` | RANDAO commit–reveal: members commit `H(secret‖member)`, reveal after the deadline, `master = H(XOR(reveals)‖draw_id)`; no-show bonds go to the scholarship fund. |
| Privacy | `contracts/midnight/src/kawacha_eligibility.compact` | Credential commitments in a Merkle tree; students prove eligibility in ZK; issuer-only actions; public access log. |
| Crypto | `packages/pq` | WOTS/XMSS over BLAKE2b-256 (spec for the on-chain verifier), recovery-phrase key generations, ML-DSA-87 credentials. |
| Protocol | `packages/core` | Byte-exact intents, vesting math, beacon, fair draw ranking, oracle aggregation, attester rules — shared by app, CLI and services. |
| Transactions | `offchain` | Mesh SDK builders for create / claim / top-up / cancel / rotate; Preprod CLI. |
| Relay | `services/attester` | Signs `KWC1‖vault‖0x10‖period` only if the Midnight eligibility record exists. |
| UI | `app` | Practice mode (full rules + real crypto, simulated network) and the technology explorer. |

## Vault datum (on-chain state)

`receipt_policy, vault_id, total, released, tranche, start_ms, period_ms, mode, pq_root, pq_seed, pq_height, pq_next_leaf, attesters, threshold, beneficiary_tag`

## Vault actions

| Action | Who | Rule |
|---|---|---|
| `Claim` | receipt NFT holder | `amount = vested(lower_bound) − released > 0`; if `threshold > 0`, ≥ threshold valid attestations for the current period with strictly increasing attester indexes; continuing datum with `released = vested` and value ≥ input − amount, or the vault closes when fully vested |
| `TopUp` | anyone | value increases by `added > 0`; only `total` changes |
| `GuardianCancel` | guardian (XMSS) | signature over `KWC1‖vault_id‖0x01‖dest` at `pq_next_leaf`; unvested funds to `dest`; vested-but-unclaimed stays for the beneficiary; `pq_next_leaf + 1` |
| `GuardianRotate` | guardian (XMSS) | signature over `KWC1‖vault_id‖0x02‖root‖seed‖height`; installs the next key generation; leaf counter resets |

"Now" is the transaction validity **lower bound**: the ledger guarantees real time is at or after it, so no one can claim tomorrow's tranche today.

## Why these design choices

- **Receipt NFT instead of a fixed beneficiary key** — the right to claim is transferable (a parent can hold it until the child is 18) and works with any CIP-30 wallet.
- **Intents, not transaction hashes** — the redeemer carrying the signature is itself committed to by the transaction body, so the guardian signs a short, human-auditable intent the validator rebuilds from the transaction.
- **One vault input per transaction** — closes the classic double-satisfaction hole where one continuing output is counted for two vaults.
- **Validated at creation** — a schedule that could never vest correctly is rejected by the minting policy, so a bad vault can never exist.
