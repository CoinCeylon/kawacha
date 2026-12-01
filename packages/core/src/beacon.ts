/**
 * Fair-draw beacon — the RANDAO commit-reveal construction from our L1,
 * moved onto Cardano for scholarship lotteries.
 *
 *  1. Every committee member commits  c_i = H(reveal_i || member_i)
 *  2. After the commit deadline they reveal reveal_i (checked on-chain)
 *  3. master = H(reveal_1 XOR ... XOR reveal_k || drawId)
 *  4. Two INDEPENDENT seeds are derived — never use master directly:
 *        selectionSeed = H(master || "select")      → who wins
 *        orderingSeed  = H(master || "ordering" || context) → payout order
 *     Biasing one does not help with the other (halves the attack value).
 *
 * As long as ONE member is honest the seed is unpredictable to everyone,
 * including a quantum computer (it's hashing only). A member who commits and
 * does not reveal forfeits their bond to the scholarship fund — the on-chain
 * analogue of our L1's missed-reveal slash. contracts/cardano/validators/draw.ak
 * enforces steps 1–3 and stores the master seed.
 */
import { H, concatBytes, xorBytes, utf8ToBytes, fromHex, toHex } from './bytes.js';

export function commitment(reveal: Uint8Array, member: Uint8Array): Uint8Array {
  if (reveal.length !== 32) throw new TypeError('reveal must be 32 bytes');
  return H(concatBytes(reveal, member));
}

export function masterSeed(reveals: Uint8Array[], drawId: Uint8Array): Uint8Array {
  if (reveals.length === 0) throw new RangeError('need at least one reveal');
  const x = reveals.reduce((acc, r) => xorBytes(acc, r), new Uint8Array(32));
  return H(concatBytes(x, drawId));
}

export function selectionSeed(master: Uint8Array): Uint8Array {
  return H(concatBytes(master, utf8ToBytes('select')));
}

export function orderingSeed(master: Uint8Array, context: Uint8Array): Uint8Array {
  return H(concatBytes(master, utf8ToBytes('ordering'), context));
}

export interface RankedApplicant {
  id: string;
  score: string;
  rank: number;
  selected: boolean;
}

/**
 * Rank applicants by H(selectionSeed || id). Deterministic and re-computable by
 * anyone — the explorer panel re-runs this in the browser so a parent can
 * check the draw themselves.
 */
export function rankApplicants(seed: Uint8Array, applicantIds: string[], winners: number): RankedApplicant[] {
  const scored = applicantIds.map((id) => ({ id, score: toHex(H(concatBytes(seed, fromHex(id)))) }));
  scored.sort((a, b) => (a.score < b.score ? -1 : a.score > b.score ? 1 : 0));
  return scored.map((s, i) => ({ ...s, rank: i + 1, selected: i < winners }));
}
