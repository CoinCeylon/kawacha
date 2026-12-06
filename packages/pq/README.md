# @kawacha/pq — quantum-safe cryptography

Hash-based signatures that a **Cardano validator can verify today**, plus post-quantum credentials.

| File | What |
|---|---|
| `src/wots.ts` | Winternitz one-time signature over BLAKE2b-256 (n=32, w=16, 67 chains). **Normative spec** for `contracts/cardano/lib/kawacha/wots.ak`. |
| `src/xmss.ts` | XMSS-style Merkle tree of WOTS keys: keygen, sign, verify, auth paths, JSON encoding. |
| `src/keys.ts` | 12/24-word recovery phrase → unlimited key generations (for rotation). |
| `src/credentials.ts` | ML-DSA-87 (Dilithium 5, FIPS 204) signed student credentials. |
| `src/kem.ts` | ML-KEM-1024 (FIPS 203) + HKDF-SHA256 + AES-256-GCM **sealed letters**; student key from the 12 words. |

```bash
npm test -w packages/pq        # 19 tests
```

```ts
import { guardianKey, xmssSign, xmssVerify } from '@kawacha/pq';
const kp = guardianKey('twelve words …', 0, 8);   // ~1.5 s, 256 signatures
const sig = xmssSign(kp, 0, message);
xmssVerify(kp.publicKey, message, sig);           // true
```

Signing time ≈ 1–5 ms; key generation h=8 ≈ 1.5 s (Node/Chrome). Signature = 2,404 bytes.
