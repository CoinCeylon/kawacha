/**
 * Attester committee (k-of-n Ed25519) that carries Midnight eligibility
 * results to Cardano — the same threshold-committee pattern our L1 uses for
 * its bridge (independent parties, no single one can act alone).
 *
 * Risk-proportional security (also from our bridge design: small transfers,
 * fewer checks; big ones, all checks): a monthly allowance claim is a
 * low-value, frequent action, so attesters use fast Ed25519. The vault's
 * long-lived control path (cancel/rotate — the whole remaining balance, for
 * years) uses the quantum-safe XMSS key.
 */
import { ed25519 } from '@noble/curves/ed25519.js';
import { eligibilityMessage } from './intents.js';
import { toHex, fromHex } from './bytes.js';

export interface AttesterKey {
  secretKey: Uint8Array;
  publicKey: Uint8Array;
}

export function attesterFromSeed(seed32: Uint8Array): AttesterKey {
  return { secretKey: seed32, publicKey: ed25519.getPublicKey(seed32) };
}

export interface Attestation {
  index: number;
  signature: string;
}

export function attest(key: AttesterKey, index: number, vaultId: string, period: bigint): Attestation {
  return { index, signature: toHex(ed25519.sign(eligibilityMessage(vaultId, period), key.secretKey)) };
}

/** Mirror of the on-chain rule: strictly increasing indexes, ≥ threshold valid signatures. */
export function checkAttestations(
  attesters: string[],
  threshold: number,
  vaultId: string,
  period: bigint,
  atts: Attestation[],
): boolean {
  if (threshold === 0) return true;
  const msg = eligibilityMessage(vaultId, period);
  let last = -1;
  let ok = 0;
  for (const a of atts) {
    if (a.index <= last) return false;
    last = a.index;
    const pk = attesters[a.index];
    if (!pk) return false;
    if (!ed25519.verify(fromHex(a.signature), msg, fromHex(pk))) return false;
    ok++;
  }
  return ok >= threshold;
}

/**
 * Probability that an attacker controlling fraction `alpha` of an attester
 * pool corrupts a k-of-n committee drawn at random (hypergeometric-free
 * binomial bound) — same α^N style analysis as our L1's spot-checks.
 */
export function committeeCaptureProbability(alpha: number, n: number, k: number): number {
  let p = 0;
  for (let i = k; i <= n; i++) p += binom(n, i) * alpha ** i * (1 - alpha) ** (n - i);
  return p;
}

function binom(n: number, k: number): number {
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}
