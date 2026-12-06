import { describe, it, expect } from 'vitest';
import {
  letterKeyFromPhrase, sealLetter, openLetter, sealCredential, openCredential, KEM_SIZES,
  issuerKeygen, issueCredential, fromHex, toHex, H,
} from '../src/index.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';

const phrase = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const other = 'legal winner thank year wave sausage worth useful legal winner thank yellow';

describe('ML-KEM-1024 sealed letters', () => {
  const student = letterKeyFromPhrase(phrase);
  it('student key is deterministic from the 12 words and has FIPS 203 sizes', () => {
    expect(toHex(letterKeyFromPhrase(phrase).publicKey)).toBe(toHex(student.publicKey));
    expect(student.publicKey.length).toBe(KEM_SIZES.publicKey);
  });
  it('only the addressed student can open the letter', () => {
    const letter = sealLetter(student.publicKey, { v: 1, from: 'University of Kelaniya', purpose: 'test', createdAt: 1 }, utf8ToBytes('hello Nethmi'));
    expect(fromHex(letter.kem).length).toBe(KEM_SIZES.cipherText);
    expect(new TextDecoder().decode(openLetter(student.secretKey, letter))).toBe('hello Nethmi');
    expect(() => openLetter(letterKeyFromPhrase(other).secretKey, letter)).toThrow();
  });
  it('tampering with the body or the visible header is detected', () => {
    const letter = sealLetter(student.publicKey, { v: 1, from: 'UoK', purpose: 'test', createdAt: 1 }, utf8ToBytes('x'));
    const body = fromHex(letter.body);
    body[0]! ^= 1;
    expect(() => openLetter(student.secretKey, { ...letter, body: toHex(body) })).toThrow();
    expect(() => openLetter(student.secretKey, { ...letter, header: { ...letter.header, from: 'Fake Uni' } })).toThrow();
  });
  it('carries an ML-DSA-87 credential end to end and verifies it', () => {
    const issuer = issuerKeygen(new Uint8Array(32).fill(4));
    const sc = issueCredential({ holder: toHex(H(utf8ToBytes('s'))), institution: 'University of Kelaniya', term: 202601, incomeBand: 2, issuedAt: 1_764_000_000_000 }, issuer);
    const opened = openCredential(student.secretKey, sealCredential(student.publicKey, 'University of Kelaniya', sc));
    expect(opened.genuine).toBe(true);
    expect(opened.credential.credential.incomeBand).toBe(2);
  });
});
