/**
 * Price aggregation for the "Rs." amounts grandma sees — ported from our L1's
 * native oracle (integer-only, manipulation-bounded):
 *
 *   median → 2-sigma outlier filter ABOUT THE MEDIAN → movement clamp → band
 *
 * A mean-centred filter can be shielded by the very outlier it should drop,
 * so the spread is measured around the median. Everything is bigint: the
 * same inputs give the same price on every device.
 *
 * Inputs are ADA/LKR quotes in micro-rupees (1 LKR = 1_000_000) from several
 * independent sources (exchange APIs, Koios-fed DEX pools). Used for DISPLAY
 * only — no on-chain amount depends on it.
 */
export function median(sorted: bigint[]): bigint {
  const n = sorted.length;
  if (n === 0) return 0n;
  if (n % 2 === 1) return sorted[(n - 1) / 2]!;
  const lo = sorted[n / 2 - 1]!;
  const hi = sorted[n / 2]!;
  return lo + (hi - lo) / 2n;
}

export function isqrt(n: bigint): bigint {
  if (n < 0n) throw new RangeError('isqrt of negative');
  if (n < 2n) return n;
  let x = n / 2n + 1n;
  let y = (x + n / x) / 2n;
  while (y < x) {
    x = y;
    y = (x + n / x) / 2n;
  }
  return x;
}

export interface Aggregate {
  price: bigint;
  kept: number;
  dropped: number;
  sigma: bigint;
}

export function aggregate(observations: bigint[]): Aggregate {
  if (observations.length === 0) return { price: 0n, kept: 0, dropped: 0, sigma: 0n };
  const sorted = [...observations].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const med = median(sorted);
  if (sorted.length < 3) return { price: med, kept: sorted.length, dropped: 0, sigma: 0n };
  let sum = 0n;
  for (const p of sorted) {
    const d = p > med ? p - med : med - p;
    sum += d * d;
  }
  const sigma = isqrt(sum / BigInt(sorted.length));
  if (sigma === 0n) return { price: med, kept: sorted.length, dropped: 0, sigma };
  const kept = sorted.filter((p) => (p > med ? p - med : med - p) <= 2n * sigma);
  if (kept.length === 0) return { price: med, kept: sorted.length, dropped: 0, sigma };
  return { price: median(kept), kept: kept.length, dropped: sorted.length - kept.length, sigma };
}

/** Bound one update to at most `maxMovePermille`/1000 away from the previous price. */
export function clampMove(prev: bigint, candidate: bigint, maxMovePermille: bigint): bigint {
  if (prev === 0n || maxMovePermille >= 1000n) return candidate;
  const bound = (prev * maxMovePermille) / 1000n;
  if (candidate > prev && candidate - prev > bound) return prev + bound;
  if (candidate < prev && prev - candidate > bound) return prev - bound;
  return candidate;
}

export interface PriceState {
  price: bigint;
  updatedMs: number;
  sources: number;
}

/** Full update step with the quorum floor: fewer than `minSources` keeps the old price. */
export function updatePrice(
  prev: PriceState,
  observations: bigint[],
  nowMs: number,
  opts: { minSources?: number; maxMovePermille?: bigint } = {},
): PriceState {
  const minSources = opts.minSources ?? 3;
  if (observations.length < minSources) return prev;
  const agg = aggregate(observations);
  const price = clampMove(prev.price, agg.price, opts.maxMovePermille ?? 50n);
  return { price, updatedMs: nowMs, sources: agg.kept };
}
