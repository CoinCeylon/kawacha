/**
 * Kawacha-XMSS — many quantum-safe signatures under one 32-byte public key.
 *
 * A WOTS key may sign exactly ONE message. XMSS (RFC 8391) fixes that by
 * hashing 2^h WOTS public keys into a Merkle tree; the root is the long-term
 * public key and each signature carries the leaf index + authentication path.
 *
 * The classic danger of stateful hash-based signatures (NIST SP 800-208) is
 * reusing a leaf, which leaks secret chain values. Kawacha removes that risk
 * by storing the "next leaf" counter IN THE VAULT DATUM: the Cardano validator
 * only accepts leaf == next_leaf and forces next_leaf + 1 in the continuing
 * output. The ledger itself is the state, so a leaf can never be used twice —
 * not even if the guardian restores an old backup of their device.
 *
 *   node(l, r) = H(0x02 || l || r)
 *   auth path  = siblings bottom-up; bit k of the leaf index picks the side
 */
import { concatBytes } from '@noble/hashes/utils.js';
import {
  H,
  TAG_NODE,
  LEN,
  leafHash,
  wotsPublicKey,
  wotsRecoverLeaf,
  wotsSign,
  equalBytes,
  toHex,
  fromHex,
} from './wots.js';

export const MAX_HEIGHT = 16;

export function nodeHash(left: Uint8Array, right: Uint8Array): Uint8Array {
  return H(concatBytes(new Uint8Array([TAG_NODE]), left, right));
}

export interface XmssPublicKey {
  /** public seed (tweak for every hash) */
  seed: Uint8Array;
  /** Merkle root of all WOTS leaves */
  root: Uint8Array;
  height: number;
}

export interface XmssSignature {
  leaf: number;
  wots: Uint8Array[];
  authPath: Uint8Array[];
}

export interface XmssKeyPair {
  publicKey: XmssPublicKey;
  /** secret used to derive every WOTS secret chain start; never leaves the device */
  secret: Uint8Array;
  /** full tree, level 0 = leaves; kept in memory so signing is fast */
  levels: Uint8Array[][];
}

/** Build the complete tree. Cost: 2^h × 67 × 15 hashes (h=8 → ~257k hashes). */
export function xmssKeygen(secret: Uint8Array, seed: Uint8Array, height: number): XmssKeyPair {
  if (!Number.isInteger(height) || height < 1 || height > MAX_HEIGHT) {
    throw new RangeError(`height must be 1..${MAX_HEIGHT}`);
  }
  const leaves: Uint8Array[] = [];
  for (let i = 0; i < 1 << height; i++) leaves.push(leafHash(seed, i, wotsPublicKey(secret, seed, i)));
  const levels: Uint8Array[][] = [leaves];
  while (levels[levels.length - 1]!.length > 1) {
    const prev = levels[levels.length - 1]!;
    const next: Uint8Array[] = [];
    for (let i = 0; i < prev.length; i += 2) next.push(nodeHash(prev[i]!, prev[i + 1]!));
    levels.push(next);
  }
  const root = levels[levels.length - 1]![0]!;
  return { publicKey: { seed, root, height }, secret, levels };
}

export function authPath(kp: XmssKeyPair, leaf: number): Uint8Array[] {
  const path: Uint8Array[] = [];
  let idx = leaf;
  for (let lvl = 0; lvl < kp.publicKey.height; lvl++) {
    path.push(kp.levels[lvl]![idx ^ 1]!);
    idx >>= 1;
  }
  return path;
}

export function xmssSign(kp: XmssKeyPair, leaf: number, msg: Uint8Array): XmssSignature {
  if (leaf < 0 || leaf >= 1 << kp.publicKey.height) throw new RangeError('leaf index out of range');
  return {
    leaf,
    wots: wotsSign(kp.secret, kp.publicKey.seed, leaf, msg),
    authPath: authPath(kp, leaf),
  };
}

/** Fold an authentication path from a leaf up to the root. */
export function rootFromPath(leafValue: Uint8Array, leaf: number, path: Uint8Array[]): Uint8Array {
  let cur = leafValue;
  let idx = leaf;
  for (const sib of path) {
    cur = (idx & 1) === 0 ? nodeHash(cur, sib) : nodeHash(sib, cur);
    idx >>= 1;
  }
  return cur;
}

export function xmssVerify(pk: XmssPublicKey, msg: Uint8Array, sig: XmssSignature): boolean {
  try {
    if (sig.leaf < 0 || sig.leaf >= 1 << pk.height) return false;
    if (sig.authPath.length !== pk.height || sig.wots.length !== LEN) return false;
    const leafValue = wotsRecoverLeaf(pk.seed, sig.leaf, msg, sig.wots);
    return equalBytes(rootFromPath(leafValue, sig.leaf, sig.authPath), pk.root);
  } catch {
    return false;
  }
}

/** Size of a signature on the wire, for the docs / UI. */
export function signatureBytes(height: number): number {
  return LEN * 32 + height * 32 + 4;
}

export interface XmssSignatureJson {
  leaf: number;
  wots: string[];
  authPath: string[];
}

export function signatureToJson(sig: XmssSignature): XmssSignatureJson {
  return { leaf: sig.leaf, wots: sig.wots.map(toHex), authPath: sig.authPath.map(toHex) };
}

export function signatureFromJson(j: XmssSignatureJson): XmssSignature {
  return { leaf: j.leaf, wots: j.wots.map(fromHex), authPath: j.authPath.map(fromHex) };
}
