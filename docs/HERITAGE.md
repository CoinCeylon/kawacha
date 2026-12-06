# Techniques carried over from our team's post-quantum L1 research

Our team has been building a post-quantum Layer-1 (Dilithium signatures, ML-KEM transport, RANDAO beacon, native oracle, pooled staking, token locker, privacy IDs). For UniHack we did **not** submit that chain. We took the hardest ideas we had already worked through and **re-implemented them from scratch for Cardano and Midnight**. Concepts that only make sense *inside* a base chain (block production, P2P transport, mempool ordering) are provided by Cardano and Midnight themselves, and are listed at the end.

## Used

| Technique from our L1 work | Where it lives in Kawacha |
|---|---|
| Post-quantum signing everywhere (Dilithium 5 / ML-DSA-87) | ML-DSA-87 student credentials (`packages/pq/src/credentials.ts`) |
| Quantum resistance from day one | XMSS/WOTS hash-based signatures **verified inside Cardano validators** (`lib/kawacha/wots.ak`, `xmss.ak`) — Plutus has BLAKE2b but no lattice builtin |
| ML-KEM-1024 + AES-256-GCM transport | **Sealed letters**: credentials encrypted to the student's ML-KEM-1024 key (`packages/pq/src/kem.ts`) |
| 6-of-9 genesis security council with veto | **Guardian council**: m-of-n quantum-safe multisig + **social recovery** (`lib/kawacha/council.ak`, `vault.ak`) |
| Pooled staking + auto-stake on claim | **Auto-stake**: per-vault staking credential; rewards can only compound back into the vault (`validators/stake.ak`) |
| `topUpRewards` drip (no stake-and-run) | **Donor drip pool**: fixed share per student per period, no back-pay (`validators/fund.ak`) |
| Private ID → rotating Public ID per epoch | **Rotating monthly pseudonyms** on Midnight: `nym = H(sk, tag, month)`, vault id hidden (`kawacha_eligibility.compact`) |
| Privacy-access log ("transparency replaces trust") | Midnight `logAccess` |
| RANDAO commit–reveal with decoupled `committee_seed` / `ordering_seed` and missed-reveal slashing | Fair scholarship draw with separate selection/ordering seeds and bond forfeiture (`validators/draw.ak`, `packages/core/src/beacon.ts`) |
| Native oracle: median → 2σ filter about the median → 5% clamp → quorum floor, integer-only | Rupee price display (`packages/core/src/oracle.ts`, `app/src/lib/price.ts`) |
| Token locker: monthly tranches, remainder-last, pure function of time; validate schedules at genesis | Vault vesting (`lib/kawacha/vesting.ak`); receipt policy rejects malformed vaults and councils at creation |
| Transferable stake receipts | Transferable receipt NFT = right to claim and to choose the stake pool (`validators/receipt.ak`) |
| One seed phrase → many keys (HD derivation) | Recovery phrase → unlimited XMSS generations + the ML-KEM letter key (`packages/pq/src/keys.ts`, `kem.ts`) |
| ADMITTED vs FINALISED — never show unsafe confirmation | Plain-language status ladder (`packages/core/src/status.ts`) |
| Bridge: three independent parties, 8-of-12, risk-tiered verification | k-of-n attester committee; fast keys for small monthly claims, quantum-safe keys for whole-balance control (`packages/core/src/attest.ts`) |
| α^N security analysis for spot-checks | Committee capture probability shown in the app (`committeeCaptureProbability`) |
| Intent-based signing, byte-exact encodings, cross-implementation tests | `packages/core/src/intents.ts` ↔ `lib/kawacha/intent.ak`, generated vectors |
| BLAKE3 everywhere | Same design with BLAKE2b — the hash Cardano provides natively |
| bigint money, no floats | Everywhere |

## Provided by Cardano / Midnight (not re-implemented on purpose)

Lane BFT / CometBFT fork and three-tier blocks (Ouroboros, Midnight consensus) · ML-KEM P2P transport between validators · canonical ordering / MEV design · signature stripping and archival · validator join/exit · metered compute units (Plutus execution units) · native fee model · DEX/AMM (many already exist on Cardano) · explorer indexer (Cardano explorers + Blockfrost/Koios).

No code, names, documents or data belonging to any client were used.
