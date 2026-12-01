/** Display helpers: lovelace ↔ ADA ↔ Rupees, never using floats for value. */
export const LOVELACE_PER_ADA = 1_000_000n;
export const MICRO = 1_000_000n;

export function parseAda(input: string): bigint {
  const s = input.trim().replace(/,/g, '');
  if (!/^\d+(\.\d{0,6})?$/.test(s)) throw new TypeError('enter an amount like 12.5');
  const [whole, frac = ''] = s.split('.');
  return BigInt(whole!) * LOVELACE_PER_ADA + BigInt(frac.padEnd(6, '0'));
}

export function formatAda(lovelace: bigint, decimals = 2): string {
  const neg = lovelace < 0n;
  const v = neg ? -lovelace : lovelace;
  const whole = v / LOVELACE_PER_ADA;
  const frac = (v % LOVELACE_PER_ADA).toString().padStart(6, '0').slice(0, decimals);
  return `${neg ? '-' : ''}${whole.toLocaleString('en-US')}${decimals > 0 ? '.' + frac : ''}`;
}

/** lovelace → rupees (rounded down), given price in micro-LKR per ADA. */
export function lovelaceToLkr(lovelace: bigint, microLkrPerAda: bigint): bigint {
  return (lovelace * microLkrPerAda) / (LOVELACE_PER_ADA * MICRO);
}

/** rupees → lovelace (rounded up so the saver never under-funds). */
export function lkrToLovelace(lkr: bigint, microLkrPerAda: bigint): bigint {
  if (microLkrPerAda <= 0n) throw new RangeError('price unavailable');
  const num = lkr * MICRO * LOVELACE_PER_ADA;
  return (num + microLkrPerAda - 1n) / microLkrPerAda;
}

export function formatLkr(lkr: bigint): string {
  return `Rs. ${lkr.toLocaleString('en-US')}`;
}
