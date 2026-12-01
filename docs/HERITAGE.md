# Techniques carried over from our team's post-quantum L1 research

Our team has been building a post-quantum Layer-1 (Dilithium signatures, ML-KEM transport, RANDAO beacon, native oracle, pooled staking, token locker). For UniHack we did **not** submit that chain. We took the hardest ideas we had already worked through and **re-implemented them from scratch for Cardano and Midnight**:

| Technique from our L1 work | Where it lives in Kawacha |
|---|---|
| Post-quantum signing everywhere (Dilithium / ML-DSA) | ML-DSA-87 credentials (`packages/pq/src/credentials.ts`); hash-based XMSS verified on Cardano (`contracts/cardano/lib/kawacha/xmss.ak`) because Plutus has BLAKE2b but no lattice builtin |
| One seed phrase → many keys (HD derivation) | Recovery phrase → unlimited XMSS key generations for rotation (`packages/pq/src/keys.ts`) |
| RANDAO commit–reveal with decoupled `committee_seed` / `ordering_seed` and missed-reveal slashing | Fair scholarship draw with separate selection/ordering seeds and bond forfeiture (`contracts/cardano/validators/draw.ak`, `packages/core/src/beacon.ts`) |
| Native oracle: median → 2σ filter about the median → 5% movement clamp → quorum floor, integer-only | Rupee price display (`packages/core/src/oracle.ts`, `app/src/lib/price.ts`) |
| Token locker with monthly tranches, remainder-last, pure function of time; validate schedules at genesis | Vault vesting (`lib/kawacha/vesting.ak`, `packages/core/src/vesting.ts`); receipt policy rejects malformed vaults at creation |
| Transferable stake receipts | Transferable receipt NFT = right to claim (`validators/receipt.ak`) |
| Privacy-access log ("transparency replaces trust") | Midnight `logAccess` with real ZK eligibility (`contracts/midnight`) |
| ADMITTED vs FINALISED: never show unsafe confirmation | Plain-language status ladder (`packages/core/src/status.ts`) |
| Threshold committees of independent parties; risk-tiered verification | k-of-n attesters; fast keys for small monthly claims, quantum-safe key for whole-balance control (`packages/core/src/attest.ts`) |
| α^N security analysis for spot-checks | Committee capture probability shown in the app (`committeeCaptureProbability`) |
| Intent-based signing, byte-exact encodings, cross-implementation tests | `packages/core/src/intents.ts` ↔ `lib/kawacha/intent.ak`, generated vectors |

No code, names, documents or data belonging to any client were used.
