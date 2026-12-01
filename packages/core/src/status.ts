/**
 * Plain-language transaction status — our L1's ADMITTED vs FINALISED rule,
 * mapped to Cardano confirmations. Nothing is ever shown as "safe" before it
 * is deep enough in the chain to be practically irreversible.
 */
export type FriendlyStatus = 'waiting' | 'sending' | 'almost' | 'safe' | 'failed';

export function friendlyStatus(confirmations: number | null, failed = false, safeDepth = 10): FriendlyStatus {
  if (failed) return 'failed';
  if (confirmations === null) return 'sending';
  if (confirmations <= 0) return 'waiting';
  if (confirmations < safeDepth) return 'almost';
  return 'safe';
}
