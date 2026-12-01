/**
 * Byte-exact intent encodings. These are the messages a guardian signs with
 * their quantum-safe key and attesters sign with Ed25519. The Aiken validator
 * rebuilds the SAME bytes from the transaction (contracts/cardano/lib/kawacha/intent.ak),
 * so a signature can only ever authorise the exact action it names.
 *
 * Signing an intent instead of the transaction hash avoids a circular
 * dependency (the redeemer that carries the signature is itself committed to
 * by the transaction body) — the same "intent" idea our L1 uses for its
 * wallet-signed transactions.
 */
import { concatBytes, uintBE, fromHex, utf8ToBytes } from './bytes.js';

export const MAGIC = utf8ToBytes('KWC1');
export const TAG_CANCEL = 0x01;
export const TAG_ROTATE = 0x02;
export const TAG_ELIGIBLE = 0x10;

function b(hexOrBytes: string | Uint8Array, len: number, name: string): Uint8Array {
  const v = typeof hexOrBytes === 'string' ? fromHex(hexOrBytes) : hexOrBytes;
  if (v.length !== len) throw new TypeError(`${name} must be ${len} bytes`);
  return v;
}

/** Guardian cancels: unvested funds go to `destKeyHash` (28-byte payment key hash). */
export function cancelIntent(vaultId: string | Uint8Array, destKeyHash: string | Uint8Array): Uint8Array {
  return concatBytes(MAGIC, b(vaultId, 32, 'vaultId'), new Uint8Array([TAG_CANCEL]), b(destKeyHash, 28, 'destKeyHash'));
}

/** Guardian rotates to a fresh quantum-safe key tree (next generation). */
export function rotateIntent(
  vaultId: string | Uint8Array,
  newRoot: string | Uint8Array,
  newSeed: string | Uint8Array,
  newHeight: number,
): Uint8Array {
  return concatBytes(
    MAGIC,
    b(vaultId, 32, 'vaultId'),
    new Uint8Array([TAG_ROTATE]),
    b(newRoot, 32, 'newRoot'),
    b(newSeed, 32, 'newSeed'),
    uintBE(newHeight, 1),
  );
}

/** Attesters vouch: "this vault's beneficiary proved eligibility for `period`" (proof lives on Midnight). */
export function eligibilityMessage(vaultId: string | Uint8Array, period: bigint | number): Uint8Array {
  return concatBytes(MAGIC, b(vaultId, 32, 'vaultId'), new Uint8Array([TAG_ELIGIBLE]), uintBE(period, 8));
}
