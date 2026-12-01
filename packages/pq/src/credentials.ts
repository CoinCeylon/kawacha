/**
 * Post-quantum verifiable credentials (ML-DSA-87 / Dilithium 5, NIST FIPS 204).
 *
 * An institution (university, scholarship board) issues a credential to a
 * student: "holder H is enrolled for term T with income band B". The
 * credential is signed with ML-DSA-87 — the same signature family our team
 * runs in its post-quantum L1 — so a forged credential stays infeasible even
 * against a quantum adversary.
 *
 * The student never shows this credential to anyone. Instead the issuer
 * publishes a COMMITMENT to it in the Midnight eligibility contract's Merkle
 * tree, and the student proves in zero knowledge that they hold a committed
 * credential meeting the programme rules (contracts/midnight).
 */
import { ml_dsa87 } from '@noble/post-quantum/ml-dsa.js';
import { concatBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { H, toHex, fromHex, u32be } from './wots.js';

export interface Credential {
  /** 32-byte holder key hash (derived from the student's Midnight secret) */
  holder: string;
  institution: string;
  term: number;
  incomeBand: number;
  issuedAt: number;
}

export interface SignedCredential {
  credential: Credential;
  issuerPublicKey: string;
  signature: string;
}

const DOMAIN = utf8ToBytes('kawacha/credential/v1');

export function credentialBytes(c: Credential): Uint8Array {
  const inst = utf8ToBytes(c.institution);
  if (inst.length > 255) throw new RangeError('institution name too long');
  return concatBytes(
    DOMAIN,
    fromHex(c.holder),
    new Uint8Array([inst.length]),
    inst,
    u32be(c.term),
    new Uint8Array([c.incomeBand & 0xff]),
    u32be(Math.floor(c.issuedAt / 1000)),
  );
}

export function credentialId(c: Credential): string {
  return toHex(H(credentialBytes(c)));
}

export function issuerKeygen(seed32?: Uint8Array): { publicKey: Uint8Array; secretKey: Uint8Array } {
  return ml_dsa87.keygen(seed32);
}

export function issueCredential(c: Credential, issuer: { publicKey: Uint8Array; secretKey: Uint8Array }): SignedCredential {
  const signature = ml_dsa87.sign(credentialBytes(c), issuer.secretKey);
  return { credential: c, issuerPublicKey: toHex(issuer.publicKey), signature: toHex(signature) };
}

export function verifyCredential(sc: SignedCredential): boolean {
  try {
    return ml_dsa87.verify(fromHex(sc.signature), credentialBytes(sc.credential), fromHex(sc.issuerPublicKey));
  } catch {
    return false;
  }
}

export const ML_DSA_87_SIZES = { publicKey: 2592, signature: 4627 } as const;
