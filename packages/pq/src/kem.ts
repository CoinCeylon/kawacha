/**
 * Quantum-safe sealed letters (ML-KEM-1024 + AES-256-GCM).
 *
 * The university sends each student their signed credential in a "sealed
 * letter" that only the student's phone can open. It is encrypted to the
 * student's ML-KEM-1024 key (NIST FIPS 203, the same KEM our L1 used for
 * validator transport), so a letter recorded today can't be read later by a
 * quantum computer ("harvest now, decrypt later").
 *
 *   (ct, ss)  = ML-KEM-1024.Encapsulate(student_pk)
 *   key       = HKDF-SHA256(ss, salt = H(ct), info = "kawacha/letter/v1")
 *   sealed    = AES-256-GCM(key, nonce, plaintext, aad = header)
 *
 * The header (sender name, purpose, version) is authenticated but readable,
 * so the app can show "Letter from University of Kelaniya" before opening.
 * Inside, the credential is ML-DSA-87 signed: the student checks it really
 * came from the institution, even if the letter travelled by WhatsApp.
 *
 * Student keys derive from the same 12 recovery words — nothing extra to keep.
 */
import { ml_kem1024 } from '@noble/post-quantum/ml-kem.js';
import { gcm } from '@noble/ciphers/aes.js';
import { randomBytes } from '@noble/ciphers/utils.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { concatBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { H, toHex, fromHex } from './wots.js';
import { masterFromPhrase } from './keys.js';
import { verifyCredential, type SignedCredential } from './credentials.js';

export const KEM_SIZES = { publicKey: 1568, cipherText: 1568, secretKey: 3168 } as const;

export interface KemKeyPair {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
}

/** Deterministic student letter key from the recovery phrase (64-byte KEM seed). */
export function letterKeyFromPhrase(phrase: string, passphrase = ''): KemKeyPair {
  const master = masterFromPhrase(phrase, passphrase);
  const seed = concatBytes(
    H(concatBytes(new Uint8Array([0x07]), utf8ToBytes('kawacha/kem/d'), master)),
    H(concatBytes(new Uint8Array([0x08]), utf8ToBytes('kawacha/kem/z'), master)),
  );
  return ml_kem1024.keygen(seed);
}

export interface LetterHeader {
  v: 1;
  from: string;
  purpose: string;
  createdAt: number;
}

export interface SealedLetter {
  header: LetterHeader;
  /** ML-KEM-1024 ciphertext (hex, 1568 bytes) */
  kem: string;
  nonce: string;
  body: string;
}

function headerBytes(h: LetterHeader): Uint8Array {
  return utf8ToBytes(JSON.stringify([h.v, h.from, h.purpose, h.createdAt]));
}

function deriveKey(sharedSecret: Uint8Array, kemCt: Uint8Array): Uint8Array {
  return hkdf(sha256, sharedSecret, H(kemCt), utf8ToBytes('kawacha/letter/v1'), 32);
}

export function sealLetter(recipientPublicKey: Uint8Array, header: LetterHeader, plaintext: Uint8Array): SealedLetter {
  const { cipherText, sharedSecret } = ml_kem1024.encapsulate(recipientPublicKey);
  const nonce = randomBytes(12);
  const body = gcm(deriveKey(sharedSecret, cipherText), nonce, headerBytes(header)).encrypt(plaintext);
  return { header, kem: toHex(cipherText), nonce: toHex(nonce), body: toHex(body) };
}

/** Throws if the letter was tampered with or is not addressed to this key. */
export function openLetter(secretKey: Uint8Array, letter: SealedLetter): Uint8Array {
  const kemCt = fromHex(letter.kem);
  const sharedSecret = ml_kem1024.decapsulate(kemCt, secretKey);
  return gcm(deriveKey(sharedSecret, kemCt), fromHex(letter.nonce), headerBytes(letter.header)).decrypt(fromHex(letter.body));
}

/** Seal an ML-DSA-87 signed credential for a student. */
export function sealCredential(recipientPublicKey: Uint8Array, from: string, sc: SignedCredential): SealedLetter {
  return sealLetter(
    recipientPublicKey,
    { v: 1, from, purpose: 'scholarship-credential', createdAt: Date.now() },
    utf8ToBytes(JSON.stringify(sc)),
  );
}

export interface OpenedCredential {
  credential: SignedCredential;
  /** ML-DSA-87 signature by the institution verifies */
  genuine: boolean;
}

export function openCredential(secretKey: Uint8Array, letter: SealedLetter): OpenedCredential {
  const sc = JSON.parse(new TextDecoder().decode(openLetter(secretKey, letter))) as SignedCredential;
  return { credential: sc, genuine: verifyCredential(sc) };
}
