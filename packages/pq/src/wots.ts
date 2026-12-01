/**
 * Kawacha-WOTS — a Winternitz one-time signature over BLAKE2b-256.
 *
 * Why this scheme: Cardano's Plutus VM has a native BLAKE2b-256 builtin but no
 * lattice (ML-DSA / Dilithium) verifier. A hash-based signature is the ONLY
 * post-quantum signature a Cardano validator can check today, and its security
 * rests on nothing but the hash function (Grover only halves the exponent:
 * 256-bit BLAKE2b keeps ~128-bit security against a quantum adversary).
 *
 * This file is the normative spec. `contracts/cardano/lib/kawacha/wots.ak`
 * implements the verifier byte-for-byte; `scripts/gen-aiken-vectors.ts`
 * produces signatures here that the Aiken tests verify on-chain.
 *
 *   n = 32 bytes, w = 16 (4 bits per digit)
 *   len1 = 64 message digits, len2 = 3 checksum digits, len = 67 chains
 *
 * Tweakable hash (domain-separated like WOTS+/SPHINCS+, so one hash output
 * cannot be reused across positions — this blocks multi-target attacks):
 *
 *   F(seed, leaf, chain, step, x) = H(0x00 || seed || u32(leaf) || u8(chain) || u8(step) || x)
 *   sk_i                          = H(0x04 || secret || seed || u32(leaf) || u8(i))
 *   digest(msg)                   = H(0x03 || seed || u32(leaf) || msg)
 *   leafHash                      = H(0x01 || seed || u32(leaf) || pk_0 || ... || pk_66)
 */
import { blake2b } from '@noble/hashes/blake2.js';
import { concatBytes } from '@noble/hashes/utils.js';

export const N = 32;
export const W = 16;
export const LEN1 = 64;
export const LEN2 = 3;
export const LEN = LEN1 + LEN2; // 67

export const TAG_F = 0x00;
export const TAG_LEAF = 0x01;
export const TAG_NODE = 0x02;
export const TAG_MSG = 0x03;
export const TAG_SK = 0x04;

/** BLAKE2b with a 32-byte digest — identical to Plutus `blake2b_256`. */
export function H(data: Uint8Array): Uint8Array {
  return blake2b(data, { dkLen: 32 });
}

export function u32be(n: number): Uint8Array {
  if (!Number.isInteger(n) || n < 0 || n > 0xffffffff) throw new RangeError(`u32 out of range: ${n}`);
  return new Uint8Array([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
}

function u8(n: number): Uint8Array {
  if (!Number.isInteger(n) || n < 0 || n > 0xff) throw new RangeError(`u8 out of range: ${n}`);
  return new Uint8Array([n]);
}

function check32(name: string, b: Uint8Array): void {
  if (b.length !== N) throw new TypeError(`${name} must be ${N} bytes, got ${b.length}`);
}

/** One application of the tweakable chain hash. */
export function chainStep(seed: Uint8Array, leaf: number, chain: number, step: number, x: Uint8Array): Uint8Array {
  return H(concatBytes(u8(TAG_F), seed, u32be(leaf), u8(chain), u8(step), x));
}

/** Apply `steps` chain hashes starting at position `start`. */
export function chain(seed: Uint8Array, leaf: number, chainIdx: number, x: Uint8Array, start: number, steps: number): Uint8Array {
  if (start < 0 || steps < 0 || start + steps > W - 1) throw new RangeError('chain window out of range');
  let v = x;
  for (let j = start; j < start + steps; j++) v = chainStep(seed, leaf, chainIdx, j, v);
  return v;
}

/** Message digest bound to (seed, leaf) — a signature for leaf i is useless at leaf j. */
export function messageDigest(seed: Uint8Array, leaf: number, msg: Uint8Array): Uint8Array {
  return H(concatBytes(u8(TAG_MSG), seed, u32be(leaf), msg));
}

/** 64 base-16 message digits (high nibble first) + 3 checksum digits. */
export function digits(digest: Uint8Array): number[] {
  check32('digest', digest);
  const d: number[] = [];
  for (const b of digest) {
    d.push(b >> 4, b & 0x0f);
  }
  let csum = 0;
  for (const x of d) csum += W - 1 - x;
  d.push((csum >> 8) & 0x0f, (csum >> 4) & 0x0f, csum & 0x0f);
  return d;
}

export function secretElement(secret: Uint8Array, seed: Uint8Array, leaf: number, i: number): Uint8Array {
  return H(concatBytes(u8(TAG_SK), secret, seed, u32be(leaf), u8(i)));
}

/** The 67 chain ends (the uncompressed WOTS public key). */
export function wotsPublicKey(secret: Uint8Array, seed: Uint8Array, leaf: number): Uint8Array[] {
  check32('secret', secret);
  check32('seed', seed);
  const pk: Uint8Array[] = [];
  for (let i = 0; i < LEN; i++) pk.push(chain(seed, leaf, i, secretElement(secret, seed, leaf, i), 0, W - 1));
  return pk;
}

/** Compress the 67 chain ends into one 32-byte Merkle leaf. */
export function leafHash(seed: Uint8Array, leaf: number, pk: Uint8Array[]): Uint8Array {
  if (pk.length !== LEN) throw new TypeError(`expected ${LEN} chain ends`);
  return H(concatBytes(u8(TAG_LEAF), seed, u32be(leaf), ...pk));
}

export function wotsSign(secret: Uint8Array, seed: Uint8Array, leaf: number, msg: Uint8Array): Uint8Array[] {
  const ds = digits(messageDigest(seed, leaf, msg));
  return ds.map((d, i) => chain(seed, leaf, i, secretElement(secret, seed, leaf, i), 0, d));
}

/** Recover the leaf a signature commits to. Valid iff it equals the expected leaf. */
export function wotsRecoverLeaf(seed: Uint8Array, leaf: number, msg: Uint8Array, sig: Uint8Array[]): Uint8Array {
  if (sig.length !== LEN) throw new TypeError(`signature must have ${LEN} elements`);
  const ds = digits(messageDigest(seed, leaf, msg));
  const pk = sig.map((s, i) => {
    check32(`sig[${i}]`, s);
    return chain(seed, leaf, i, s, ds[i]!, W - 1 - ds[i]!);
  });
  return leafHash(seed, leaf, pk);
}

/**
 * Step-by-step trace for the "Explore the technology" panel: every chain,
 * its digit, and how many hashes the verifier performs.
 */
export interface ChainTrace {
  chain: number;
  digit: number;
  verifierSteps: number;
  start: string;
  end: string;
}

export function wotsTrace(seed: Uint8Array, leaf: number, msg: Uint8Array, sig: Uint8Array[]): ChainTrace[] {
  const ds = digits(messageDigest(seed, leaf, msg));
  return sig.map((s, i) => {
    const d = ds[i]!;
    const end = chain(seed, leaf, i, s, d, W - 1 - d);
    return { chain: i, digit: d, verifierSteps: W - 1 - d, start: toHex(s), end: toHex(end) };
  });
}

export function toHex(b: Uint8Array): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

export function fromHex(h: string): Uint8Array {
  const s = h.startsWith('0x') ? h.slice(2) : h;
  if (s.length % 2 !== 0 || /[^0-9a-fA-F]/.test(s)) throw new TypeError('invalid hex');
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}
