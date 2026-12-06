# Architecture

```mermaid
flowchart LR
  subgraph Phone["User devices (keys never leave)"]
    G["Grandma + 2 helpers<br/>2-of-3 XMSS council"]
    S["Student<br/>12 words → Midnight key + ML-KEM key"]
    W["Lace / Eternl wallet (CIP-30)"]
  end
  subgraph Midnight["Midnight (privacy)"]
    E["kawacha_eligibility.compact<br/>credential tree · eligibility set · access log"]
  end
  subgraph Relay["Attester committee (k-of-n)"]
    A1["University registry"]; A2["Scholarship board"]; A3["Independent auditor"]
  end
  subgraph Cardano["Cardano (settlement)"]
    V["vault.ak<br/>time-release + council + recovery"]
    K["stake.ak<br/>per-vault auto-stake"]
    F["fund.ak<br/>donor drip pool"]
    R["receipt.ak<br/>one-shot claim NFT"]
    D["draw.ak<br/>commit–reveal lottery"]
  end
  U["University"] -- "ML-KEM-1024 sealed letter<br/>(ML-DSA-87 credential)" --> S
  S -- "ZK proof + new monthly pseudonym" --> E
  E -- "public record hash only" --> A1 & A2 & A3
  A1 & A2 -- "Ed25519 attestations" --> V
  G -- "create (mint receipt + lock)" --> R --> V
  G -- "cancel / recover (m-of-n quantum-safe sigs)" --> V
  K -- "rewards only back into the vault" --> V
  F -- "fixed share per month" --> V
  W -- "claim with receipt NFT" --> V
```

## Components

| Layer | File(s) | Responsibility |
|---|---|---|
| Settlement | `contracts/cardano/validators/vault.ak` | Holds the money. Enforces the vesting schedule, receipt-holder claims, k-of-n eligibility attestations, quantum-safe guardian cancel/rotate, anti double-satisfaction. |
| Creation | `contracts/cardano/validators/receipt.ak` | One-shot policy: mints exactly one receipt NFT per vault and rejects malformed vaults at creation (under-funded, pre-released, impossible threshold, bad key sizes). |
| Auto-stake | `contracts/cardano/validators/stake.ak` | Per-vault staking credential (parameterised by vault hash, receipt policy, vault id). Anyone may register; only the receipt holder chooses the pool (or the creation tx, which mints the receipt); withdrawn rewards must go back into the same vault. |
| Donor pool | `contracts/cardano/validators/fund.ak` | One shared pool; the manager enrolls/removes vaults; anyone may crank a drip, which pays an enrolled vault at most one `per_period` share per period since it joined, and only into that vault. |
| Fairness | `contracts/cardano/validators/draw.ak` | RANDAO commit–reveal: members commit `H(secret‖member)`, reveal after the deadline, `master = H(XOR(reveals)‖draw_id)`; no-show bonds go to the scholarship fund. |
| Privacy | `contracts/midnight/src/kawacha_eligibility.compact` | Credential commitments in a Merkle tree; students prove eligibility in ZK; issuer-only actions; public access log. |
| Crypto | `packages/pq` | WOTS/XMSS over BLAKE2b-256 (spec for the on-chain verifier), recovery-phrase key generations, ML-DSA-87 credentials. |
| Protocol | `packages/core` | Byte-exact intents, vesting math, beacon, fair draw ranking, oracle aggregation, attester rules — shared by app, CLI and services. |
| Transactions | `offchain` | Mesh SDK builders for create / claim / top-up / cancel / rotate; Preprod CLI. |
| Relay | `services/attester` | Signs `KWC1‖vault‖0x10‖period` only if the Midnight eligibility record exists. |
| UI | `app` | Practice mode (full rules + real crypto, simulated network) and the technology explorer. |

## Vault datum (on-chain state)

`receipt_policy, vault_id, total, released, tranche, start_ms, period_ms, mode, guardians: [Guardian{root, seed, height, next_leaf}], guardian_threshold, attesters, threshold, beneficiary_tag`

The vault **address** is `Script(vault) + Script(stake(vault, receipt_policy, vault_id))`, so every vault stakes on its own. Continuing outputs must keep the exact same address — rewards can never be redirected (test `claim_cannot_move_staking_rewards_elsewhere_fails`).

## Vault actions

| Action | Who | Rule |
|---|---|---|
| `Claim` | receipt NFT holder | `amount = vested(lower_bound) − released > 0`; if `threshold > 0`, ≥ threshold valid attestations for the current period with strictly increasing attester indexes; continuing datum with `released = vested` and value ≥ input − amount, or the vault closes when fully vested |
| `TopUp` | anyone (donors, the drip pool, compounded staking rewards) | value increases by `added > 0`; only `total` changes |
| `GuardianCancel` | ≥ `guardian_threshold` guardians (XMSS) | each signs `KWC1‖vault_id‖0x01‖dest` at its own `next_leaf` (strictly increasing indexes); unvested funds to `dest`; vested-but-unclaimed stays for the beneficiary; every signer's `next_leaf + 1` |
| `GuardianRotate` | one guardian (XMSS) | signs `KWC1‖vault_id‖0x02‖index‖root‖seed‖height`; installs its next key generation |
| `GuardianReplace` | ≥ `guardian_threshold` guardians | social recovery: sign `KWC1‖vault_id‖0x03‖index‖root‖seed‖height`; guardian `index` gets the new key |

"Now" is the transaction validity **lower bound**: the ledger guarantees real time is at or after it, so no one can claim tomorrow's tranche today.

## Why these design choices

- **Receipt NFT instead of a fixed beneficiary key** — the right to claim is transferable (a parent can hold it until the child is 18) and works with any CIP-30 wallet.
- **Intents, not transaction hashes** — the redeemer carrying the signature is itself committed to by the transaction body, so the guardian signs a short, human-auditable intent the validator rebuilds from the transaction.
- **One vault input per transaction** — closes the classic double-satisfaction hole where one continuing output is counted for two vaults.
- **Validated at creation** — a schedule that could never vest correctly is rejected by the minting policy, so a bad vault can never exist.
