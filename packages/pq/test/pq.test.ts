import { describe, it, expect } from 'vitest';
import {
  H, digits, wotsSign, wotsRecoverLeaf, wotsPublicKey, leafHash, LEN, W, toHex, fromHex,
  xmssKeygen, xmssSign, xmssVerify, rootFromPath, signatureBytes, signatureToJson, signatureFromJson,
  newRecoveryPhrase, isValidRecoveryPhrase, guardianKey, deriveGeneration, masterFromPhrase,
  issuerKeygen, issueCredential, verifyCredential, credentialId,
} from '../src/index.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';

const secret = H(utf8ToBytes('test secret'));
const seed = H(utf8ToBytes('test seed'));
const msg = utf8ToBytes('withdraw 100 ADA to grandchild');

describe('BLAKE2b-256 matches the Plutus builtin', () => {
  it('known vector: blake2b-256("abc")', () => {
    // RFC 7693 family, 32-byte output; same value Plutus blake2b_256 returns.
    expect(toHex(H(utf8ToBytes('abc')))).toBe('bddd813c634239723171ef3fee98579b94964e3bb1cb3e427262c8c068d52319');
  });
});

describe('WOTS digits + checksum', () => {
  it('produces 67 base-16 digits and a correct checksum', () => {
    const d = digits(H(msg));
    expect(d.length).toBe(LEN);
    const csum = d.slice(0, 64).reduce((a, x) => a + (W - 1 - x), 0);
    expect((d[64]! << 8) | (d[65]! << 4) | d[66]!).toBe(csum);
    d.forEach((x) => expect(x).toBeLessThan(16));
  });
  it('all-zero digest has maximal checksum 960', () => {
    const d = digits(new Uint8Array(32));
    expect((d[64]! << 8) | (d[65]! << 4) | d[66]!).toBe(960);
  });
});

describe('WOTS one-time signature', () => {
  const pk = wotsPublicKey(secret, seed, 3);
  const expectedLeaf = leafHash(seed, 3, pk);
  it('a valid signature recovers the leaf', () => {
    const sig = wotsSign(secret, seed, 3, msg);
    expect(toHex(wotsRecoverLeaf(seed, 3, msg, sig))).toBe(toHex(expectedLeaf));
  });
  it('a different message recovers a different leaf', () => {
    const sig = wotsSign(secret, seed, 3, msg);
    expect(toHex(wotsRecoverLeaf(seed, 3, utf8ToBytes('steal everything'), sig))).not.toBe(toHex(expectedLeaf));
  });
  it('the signature is bound to its leaf index', () => {
    const sig = wotsSign(secret, seed, 3, msg);
    expect(toHex(wotsRecoverLeaf(seed, 4, msg, sig))).not.toBe(toHex(expectedLeaf));
  });
  it('a flipped bit in any chain breaks verification', () => {
    const sig = wotsSign(secret, seed, 3, msg);
    const bad = sig.map((s) => s.slice());
    bad[10]![0]! ^= 1;
    expect(toHex(wotsRecoverLeaf(seed, 3, msg, bad))).not.toBe(toHex(expectedLeaf));
  });
});

describe('XMSS Merkle tree with ledger-held state', () => {
  const kp = xmssKeygen(secret, seed, 4);
  it('every leaf signs and verifies under one root', () => {
    for (let leaf = 0; leaf < 16; leaf++) {
      const sig = xmssSign(kp, leaf, msg);
      expect(xmssVerify(kp.publicKey, msg, sig)).toBe(true);
    }
  });
  it('rejects wrong message, wrong leaf claim, tampered path', () => {
    const sig = xmssSign(kp, 5, msg);
    expect(xmssVerify(kp.publicKey, utf8ToBytes('x'), sig)).toBe(false);
    expect(xmssVerify(kp.publicKey, msg, { ...sig, leaf: 6 })).toBe(false);
    const path = sig.authPath.map((p) => p.slice());
    path[2]![31]! ^= 0xff;
    expect(xmssVerify(kp.publicKey, msg, { ...sig, authPath: path })).toBe(false);
    expect(xmssVerify(kp.publicKey, msg, { ...sig, leaf: 99 })).toBe(false);
  });
  it('root from path equals the tree root', () => {
    const sig = xmssSign(kp, 9, msg);
    const leaf = wotsRecoverLeaf(seed, 9, msg, sig.wots);
    expect(toHex(rootFromPath(leaf, 9, sig.authPath))).toBe(toHex(kp.publicKey.root));
  });
  it('JSON round-trip and size', () => {
    const sig = xmssSign(kp, 1, msg);
    expect(xmssVerify(kp.publicKey, msg, signatureFromJson(signatureToJson(sig)))).toBe(true);
    expect(signatureBytes(8)).toBe(67 * 32 + 8 * 32 + 4);
  });
});

describe('recovery phrase → guardian key generations', () => {
  it('phrase is valid and deterministic', () => {
    const p = newRecoveryPhrase();
    expect(p.split(' ').length).toBe(12);
    expect(isValidRecoveryPhrase(p)).toBe(true);
    const a = guardianKey(p, 0, 2);
    const b = guardianKey(p, 0, 2);
    expect(toHex(a.publicKey.root)).toBe(toHex(b.publicKey.root));
  });
  it('generations are independent', () => {
    const m = masterFromPhrase('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');
    expect(toHex(deriveGeneration(m, 0).seed)).not.toBe(toHex(deriveGeneration(m, 1).seed));
    expect(toHex(deriveGeneration(m, 0).secret)).not.toBe(toHex(deriveGeneration(m, 0).seed));
  });
  it('rejects a mistyped phrase', () => {
    expect(isValidRecoveryPhrase('abandon abandon abandon')).toBe(false);
  });
});

describe('ML-DSA-87 credentials', () => {
  const issuer = issuerKeygen(new Uint8Array(32).fill(7));
  const cred = { holder: toHex(H(utf8ToBytes('student'))), institution: 'University of Kelaniya', term: 202601, incomeBand: 2, issuedAt: 1_764_000_000_000 };
  it('issues and verifies; tampering fails', () => {
    const sc = issueCredential(cred, issuer);
    expect(fromHex(sc.signature).length).toBe(4627);
    expect(verifyCredential(sc)).toBe(true);
    expect(verifyCredential({ ...sc, credential: { ...cred, incomeBand: 1 } })).toBe(false);
    expect(credentialId(cred)).toHaveLength(64);
  });
});

describe('vault-scoped guardian keys (no one-time-key reuse across vaults)', () => {
  it('same phrase, different vaults → different XMSS trees; same vault → reproducible', async () => {
    const { vaultGuardianKey, newRecoveryPhrase } = await import('../src/index.js');
    const phrase = newRecoveryPhrase();
    const a = vaultGuardianKey(phrase, '11'.repeat(32), 0, 4);
    const b = vaultGuardianKey(phrase, '22'.repeat(32), 0, 4);
    const a2 = vaultGuardianKey(phrase, '11'.repeat(32), 0, 4);
    expect(Buffer.from(a.publicKey.root).equals(Buffer.from(b.publicKey.root))).toBe(false);
    expect(Buffer.from(a.publicKey.root).equals(Buffer.from(a2.publicKey.root))).toBe(true);
    expect(() => vaultGuardianKey(phrase, 'abcd')).toThrow();
  });
});
