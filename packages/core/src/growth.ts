/**
 * Auto-stake growth and donor-drip math (mirrors validators/stake.ak and
 * validators/fund.ak). Integer-only, like every amount in Kawacha.
 */
export const YEAR_MS = 365n * 86_400_000n;
/** Cardano staking yield is roughly 2–3% a year; shown to users as "about". */
export const DEFAULT_STAKING_APY_BPS = 250n;
/** Cardano pays rewards once per 5-day epoch. */
export const EPOCH_MS = 5n * 86_400_000n;

/** Rewards earned by `lovelace` delegated for `ms` (whole epochs only, like the chain). */
export function stakingRewards(lovelace: bigint, ms: bigint, apyBps = DEFAULT_STAKING_APY_BPS): bigint {
  if (lovelace <= 0n || ms <= 0n) return 0n;
  const epochs = ms / EPOCH_MS;
  return (lovelace * apyBps * epochs * EPOCH_MS) / (10_000n * YEAR_MS);
}

export interface PoolMember {
  vaultId: string;
  paid: bigint;
  joinedMs: bigint;
}

/** fund.ak `entitled`: one share at enrollment, one more each period; no back-pay. */
export function dripEntitled(perPeriod: bigint, periodMs: bigint, m: PoolMember, nowMs: bigint): bigint {
  if (nowMs < m.joinedMs) return 0n;
  return ((nowMs - m.joinedMs) / periodMs + 1n) * perPeriod;
}

/** fund.ak `Drip`: owed amount, capped by what the pool can pay above its reserve. */
export function dripAmount(poolLovelace: bigint, perPeriod: bigint, periodMs: bigint, m: PoolMember, nowMs: bigint, reserve = 2_000_000n): bigint {
  const owed = dripEntitled(perPeriod, periodMs, m, nowMs) - m.paid;
  const available = poolLovelace - reserve;
  const amount = owed < available ? owed : available;
  return amount > 0n ? amount : 0n;
}

/** How many months a pool lasts at its current rate (for the donor dashboard). */
export function monthsOfRunway(poolLovelace: bigint, perPeriod: bigint, members: number): bigint {
  if (members === 0 || perPeriod <= 0n) return 0n;
  return poolLovelace / (perPeriod * BigInt(members));
}
