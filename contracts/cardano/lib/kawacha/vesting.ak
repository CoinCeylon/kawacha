//// Vesting math, a pure function of (schedule, time). Mirror of
//// packages/core/src/vesting.ts — same results on every device and on-chain.
////
//// mode 0 (STEPPED): first tranche at start, one per period, remainder last.
//// mode 1 (STREAM):  continuous accrual over ceil(total / tranche) periods.

use aiken/fuzz

pub fn periods_total(total: Int, tranche: Int) -> Int {
  ( total + tranche - 1 ) / tranche
}

pub fn vested_at(
  total: Int,
  tranche: Int,
  start_ms: Int,
  period_ms: Int,
  mode: Int,
  now_ms: Int,
) -> Int {
  if total <= 0 || now_ms < start_ms {
    0
  } else {
    let elapsed = now_ms - start_ms
    if mode == 1 {
      let duration = periods_total(total, tranche) * period_ms
      if elapsed >= duration {
        total
      } else {
        total * elapsed / duration
      }
    } else {
      let v = ( elapsed / period_ms + 1 ) * tranche
      if v > total {
        total
      } else {
        v
      }
    }
  }
}

pub fn period_index(start_ms: Int, period_ms: Int, now_ms: Int) -> Int {
  if now_ms < start_ms {
    0
  } else {
    ( now_ms - start_ms ) / period_ms
  }
}

test stepped_first_tranche_at_start() {
  vested_at(360, 100, 1000, 10, 0, 1000) == 100
}

test stepped_remainder_last() {
  vested_at(360, 100, 1000, 10, 0, 1030) == 360 && vested_at(
    360,
    100,
    1000,
    10,
    0,
    9999,
  ) == 360
}

test stepped_nothing_before_start() {
  vested_at(360, 100, 1000, 10, 0, 999) == 0
}

test stream_linear() {
  vested_at(360, 100, 0, 10, 1, 20) == 180 && vested_at(360, 100, 0, 10, 1, 40) == 360
}

fn fuzz_time() -> Fuzzer<Int> {
  fuzz.int_between(0, 200_000_000)
}

test vested_never_exceeds_total(t via fuzz_time()) {
  vested_at(1234567, 10000, 0, 1000, t % 2, t) <= 1234567
}

test vested_is_monotonic(t via fuzz_time()) {
  vested_at(1234567, 10000, 0, 1000, 0, t) <= vested_at(
    1234567,
    10000,
    0,
    1000,
    0,
    t + 777,
  )
}
