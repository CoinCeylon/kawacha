# @kawacha/core — shared protocol logic

Used by the app, the off-chain builders and the attester so all three agree with the contracts.

| File | What | On-chain mirror |
|---|---|---|
| `intents.ts` | Byte-exact messages the guardian / attesters sign | `lib/kawacha/intent.ak` |
| `vesting.ts` | Stepped & streaming vesting, pure function of time | `lib/kawacha/vesting.ak` |
| `beacon.ts` | Commit–reveal beacon, decoupled seeds, fair ranking | `validators/draw.ak` |
| `attest.ts` | k-of-n Ed25519 attestations + capture-probability math | `vault.ak › eligibility_ok` |
| `growth.ts` | Staking rewards per epoch, drip entitlement / amount / runway | `stake.ak`, `fund.ak` |
| `oracle.ts` | Median → 2σ filter → clamp → quorum (display price) | — |
| `money.ts`, `status.ts` | ADA/LKR formatting without floats; plain-language status | — |

```bash
npm test -w packages/core      # 30 tests
npm run vectors                # regenerate Aiken cross-implementation test vectors
```
