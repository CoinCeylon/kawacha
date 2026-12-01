/**
 * Vesting math — a PURE function of (schedule, time). No accrual state to
 * tick, so the app, the off-chain builder and the Aiken validator can never
 * drift (same design rule as our L1 token locker).
 *
 * Two release styles from the same four numbers:
 *  - STEPPED (mode 0): one tranche at start, then one per period. The final
 *    tranche is whatever remains, so totals that don't divide evenly still
 *    vest exactly and never over-release.
 *  - STREAM  (mode 1): continuous accrual — the claimable amount ticks up
 *    every millisecond over the same total duration (no cliffs, no
 *    mass-unlock day).
 *
 * All amounts are bigint lovelace. Floats never touch money.
 */
export interface Schedule {
  total: bigint;
  tranche: bigint;
  startMs: bigint;
  periodMs: bigint;
  mode: 0 | 1;
}

export function periodsTotal(s: Schedule): bigint {
  if (s.tranche <= 0n) throw new RangeError('tranche must be > 0');
  return (s.total + s.tranche - 1n) / s.tranche;
}

export function vestedAt(s: Schedule, nowMs: bigint): bigint {
  if (s.total <= 0n || nowMs < s.startMs) return 0n;
  if (s.tranche <= 0n || s.periodMs <= 0n) throw new RangeError('invalid schedule');
  const elapsed = nowMs - s.startMs;
  if (s.mode === 1) {
    const duration = periodsTotal(s) * s.periodMs;
    if (elapsed >= duration) return s.total;
    return (s.total * elapsed) / duration;
  }
  const periods = elapsed / s.periodMs + 1n;
  const v = periods * s.tranche;
  return v > s.total ? s.total : v;
}

export function claimable(s: Schedule, released: bigint, nowMs: bigint): bigint {
  const v = vestedAt(s, nowMs) - released;
  return v > 0n ? v : 0n;
}

/** Index of the period `nowMs` falls in (what attesters sign eligibility for). */
export function periodIndex(s: Pick<Schedule, 'startMs' | 'periodMs'>, nowMs: bigint): bigint {
  if (nowMs < s.startMs) return 0n;
  return (nowMs - s.startMs) / s.periodMs;
}

export function nextReleaseMs(s: Schedule, nowMs: bigint): bigint | null {
  if (s.mode === 1) return null;
  if (vestedAt(s, nowMs) >= s.total) return null;
  if (nowMs < s.startMs) return s.startMs;
  return s.startMs + (periodIndex(s, nowMs) + 1n) * s.periodMs;
}

export function fullyVestedMs(s: Schedule): bigint {
  const p = periodsTotal(s);
  return s.mode === 1 ? s.startMs + p * s.periodMs : s.startMs + (p - 1n) * s.periodMs;
}

export const DAY_MS = 86_400_000n;
export const MONTH_MS = 30n * DAY_MS;
