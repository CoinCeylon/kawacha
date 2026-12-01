# Quantum security

## Threat

Cardano wallet keys are Ed25519 (elliptic curve). Shor's algorithm on a large fault-tolerant quantum computer recovers an elliptic-curve private key from its public key. Savings for a child's education must stay safe for **10–20 years** — the window in which most estimates place such machines. Once an address has spent (revealing its public key), its key is exposed to "harvest now, break later".

## Design

The vault's **long-term control path** (cancel, rotate — the whole remaining balance) is authorised by a **hash-based signature verified inside the Cardano validator**:

| Parameter | Value |
|---|---|
| Hash | BLAKE2b-256 (the Plutus `blake2b_256` builtin) |
| One-time scheme | Winternitz, n = 32, w = 16, 64 message + 3 checksum chains = 67 |
| Tweakable hash | `F = H(0x00 ‖ seed ‖ u32(leaf) ‖ u8(chain) ‖ u8(step) ‖ x)` — every position domain-separated (blocks multi-target attacks, as in WOTS+/SPHINCS+) |
| Many-time scheme | XMSS-style Merkle tree, height 8 → 256 signatures per key generation; `node = H(0x02 ‖ l ‖ r)` |
| Message | `H(0x03 ‖ seed ‖ u32(leaf) ‖ intent)` — bound to the leaf |
| Signature size | 2,404 bytes (h = 8) |
| Classical / quantum security | ~256-bit / ~128-bit (Grover halves preimage exponent) |
| Key source | 12 BIP-39 words → `secret(g)`, `seed(g)` per generation g (unlimited rotations) |

Normative spec: `packages/pq/src/wots.ts`. On-chain verifier: `contracts/cardano/lib/kawacha/wots.ak`, `xmss.ak`.

## The state problem — solved by the ledger

XMSS is *stateful*: signing two different messages with the same leaf leaks secret chain values (NIST SP 800-208 §1). Wallet software can lose its counter (restored backup, two devices). Kawacha stores `pq_next_leaf` **in the vault datum**; the validator accepts only `sig.leaf == pq_next_leaf` and forces `pq_next_leaf + 1` in the continuing output. Test `guardian_cancel_must_advance_leaf_fails` and `pq_rejects_leaf_reuse` pin this.

## Measured on-chain cost (Aiken v1.1.24, Plutus V3)

| Operation | CPU units | Memory units | Share of tx limit (10e9 / 14e6) |
|---|---|---|---|
| XMSS verify, h = 4 | 1.09 × 10⁹ | 3.38 × 10⁶ | 11% / 24% |
| XMSS verify, h = 8 (production) | 1.14 × 10⁹ | 3.53 × 10⁶ | 11% / 25% |
| Full guardian-cancel transaction | 1.20 × 10⁹ | 3.70 × 10⁶ | 12% / 26% |
| Full rotate transaction | 1.11 × 10⁹ | 3.42 × 10⁶ | 11% / 24% |
| Claim with 2 Ed25519 attestations | 0.25 × 10⁹ | 0.40 × 10⁶ | 2.5% / 3% |

Tree height barely matters (8 extra hashes per level); cost is dominated by the ~500 chain hashes of WOTS.

## Cross-implementation assurance

`packages/core/scripts/gen-aiken-vectors.ts` signs real intents in TypeScript and writes `contracts/cardano/lib/kawacha/vectors.ak`; Aiken tests verify them and reject a redirected destination, a reused leaf and a wrong root.

## Honest limits

- The **fee-paying and collateral inputs** of any Cardano transaction are still Ed25519; an attacker breaking those keys can steal fee change, not vault funds (the vault only moves on a valid XMSS signature or the schedule rules).
- The **beneficiary claim** path uses the receipt NFT held in a normal wallet; a monthly tranche is a bounded exposure. A PQ-locked receipt address is a Phase 2 upgrade (same verifier).
- Attester signatures are Ed25519 (fast, low-value, frequent). Upgrade path: XMSS attesters or a hash-based aggregate once costs allow.
- Unaudited hackathon code.
