import { describe, it, expect } from 'vitest';
import {
  vestedAt, claimable, periodIndex, nextReleaseMs, fullyVestedMs, MONTH_MS, type Schedule,
  cancelIntent, rotateIntent, replaceIntent, eligibilityMessage, toHex, fromHex, H, utf8ToBytes,
  commitment, masterSeed, selectionSeed, orderingSeed, rankApplicants,
  aggregate, clampMove, updatePrice, isqrt, median,
  parseAda, formatAda, lovelaceToLkr, lkrToLovelace, friendlyStatus,
  attesterFromSeed, attest, checkAttestations, committeeCaptureProbability,
} from '../src/index.js';

const ADA = 1_000_000n;
const s: Schedule = { total: 360n * ADA, tranche: 100n * ADA, startMs: 1_000n, periodMs: MONTH_MS, mode: 0 };

describe('stepped vesting (tranche at start, remainder last)', () => {
  it('nothing before start', () => expect(vestedAt(s, 999n)).toBe(0n));
  it('first tranche at start', () => expect(vestedAt(s, 1_000n)).toBe(100n * ADA));
  it('second tranche after one period', () => expect(vestedAt(s, 1_000n + MONTH_MS)).toBe(200n * ADA));
  it('remainder is the final tranche, never over-releases', () => {
    expect(vestedAt(s, 1_000n + 3n * MONTH_MS)).toBe(360n * ADA);
    expect(vestedAt(s, 1_000n + 99n * MONTH_MS)).toBe(360n * ADA);
  });
  it('claimable subtracts released', () => expect(claimable(s, 100n * ADA, 1_000n + MONTH_MS)).toBe(100n * ADA));
  it('claim frequency cannot extract more', () => {
    let released = 0n;
    for (let m = 0n; m <= 5n; m++) released += claimable(s, released, 1_000n + m * MONTH_MS);
    expect(released).toBe(360n * ADA);
  });
  it('period index / next release / fully vested', () => {
    expect(periodIndex(s, 1_000n + 2n * MONTH_MS + 5n)).toBe(2n);
    expect(nextReleaseMs(s, 1_000n)).toBe(1_000n + MONTH_MS);
    expect(fullyVestedMs(s)).toBe(1_000n + 3n * MONTH_MS);
  });
});

describe('stream vesting (continuous accrual)', () => {
  const st: Schedule = { ...s, mode: 1 };
  it('accrues linearly over 4 periods', () => {
    expect(vestedAt(st, 1_000n)).toBe(0n);
    expect(vestedAt(st, 1_000n + 2n * MONTH_MS)).toBe(180n * ADA);
    expect(vestedAt(st, 1_000n + 4n * MONTH_MS)).toBe(360n * ADA);
  });
});

describe('intents are byte-exact', () => {
  const vid = toHex(H(utf8ToBytes('vault')));
  it('cancel = KWC1 || vault || 01 || pkh28', () => {
    const m = cancelIntent(vid, '11'.repeat(28));
    expect(m.length).toBe(4 + 32 + 1 + 28);
    expect(toHex(m.slice(0, 4))).toBe('4b574331');
    expect(m[36]).toBe(1);
  });
  it('rotate and eligibility lengths', () => {
    expect(rotateIntent(vid, 1, '22'.repeat(32), '33'.repeat(32), 8).length).toBe(4 + 32 + 1 + 1 + 65);
    expect(replaceIntent(vid, 0, '22'.repeat(32), '33'.repeat(32), 8)[36]).toBe(3);
    expect(toHex(eligibilityMessage(vid, 258n).slice(-8))).toBe('0000000000000102');
  });
  it('rejects wrong lengths', () => expect(() => cancelIntent(vid, '11')).toThrow());
});

describe('RANDAO beacon + fair draw', () => {
  const reveals = [1, 2, 3].map((i) => H(new Uint8Array([i])));
  const drawId = H(utf8ToBytes('scholarship-2026'));
  it('commitment binds reveal and member', () => {
    expect(toHex(commitment(reveals[0]!, utf8ToBytes('a')))).not.toBe(toHex(commitment(reveals[0]!, utf8ToBytes('b'))));
  });
  it('seeds are decoupled and deterministic', () => {
    const m = masterSeed(reveals, drawId);
    expect(toHex(selectionSeed(m))).not.toBe(toHex(orderingSeed(m, new Uint8Array())));
    expect(toHex(masterSeed([...reveals].reverse(), drawId))).toBe(toHex(m));
  });
  it('ranking is reproducible and selects k winners', () => {
    const ids = Array.from({ length: 10 }, (_, i) => toHex(H(new Uint8Array([100 + i]))));
    const seed = selectionSeed(masterSeed(reveals, drawId));
    const a = rankApplicants(seed, ids, 3);
    expect(a.filter((x) => x.selected).length).toBe(3);
    expect(rankApplicants(seed, [...ids].reverse(), 3).map((x) => x.id)).toEqual(a.map((x) => x.id));
  });
});

describe('oracle aggregation (median, 2σ about median, clamp, quorum)', () => {
  it('median/isqrt basics', () => {
    expect(median([1n, 2n, 3n, 4n])).toBe(2n);
    expect(isqrt(99n)).toBe(9n);
  });
  it('drops a manipulated outlier', () => {
    const a = aggregate([150_000_000n, 151_000_000n, 149_500_000n, 150_500_000n, 900_000_000n]);
    expect(a.dropped).toBe(1);
    expect(a.price).toBeGreaterThan(149_000_000n);
    expect(a.price).toBeLessThan(152_000_000n);
  });
  it('clamps big moves to 5%', () => expect(clampMove(100n, 200n, 50n)).toBe(105n));
  it('quorum floor keeps old price', () => {
    const prev = { price: 100n, updatedMs: 0, sources: 3 };
    expect(updatePrice(prev, [1n, 2n], 1)).toBe(prev);
  });
});

describe('money display', () => {
  it('parses and formats ADA without floats', () => {
    expect(parseAda('12.5')).toBe(12_500_000n);
    expect(formatAda(12_345_678n)).toBe('12.34');
    expect(() => parseAda('1.1234567')).toThrow();
  });
  it('LKR conversions round in the saver’s favour', () => {
    const price = 150_000_000n; // Rs.150 per ADA
    expect(lovelaceToLkr(10n * ADA, price)).toBe(1500n);
    expect(lkrToLovelace(1500n, price)).toBe(10n * ADA);
    expect(lkrToLovelace(1n, price)).toBe(6667n);
  });
  it('status never says safe too early', () => {
    expect(friendlyStatus(0)).toBe('waiting');
    expect(friendlyStatus(3)).toBe('almost');
    expect(friendlyStatus(10)).toBe('safe');
  });
});

describe('attester committee', () => {
  const keys = [1, 2, 3].map((i) => attesterFromSeed(new Uint8Array(32).fill(i)));
  const pks = keys.map((k) => toHex(k.publicKey));
  const vid = 'aa'.repeat(32);
  it('2-of-3 passes, 1-of-3 fails, duplicates fail', () => {
    const a0 = attest(keys[0]!, 0, vid, 5n);
    const a2 = attest(keys[2]!, 2, vid, 5n);
    expect(checkAttestations(pks, 2, vid, 5n, [a0, a2])).toBe(true);
    expect(checkAttestations(pks, 2, vid, 5n, [a0])).toBe(false);
    expect(checkAttestations(pks, 2, vid, 5n, [a0, a0])).toBe(false);
    expect(checkAttestations(pks, 2, vid, 6n, [a0, a2])).toBe(false);
  });
  it('capture probability shrinks with committee size', () => {
    expect(committeeCaptureProbability(0.2, 9, 6)).toBeLessThan(committeeCaptureProbability(0.2, 3, 2));
  });
  it('fromHex round trip', () => expect(toHex(fromHex('00ff'))).toBe('00ff'));
});

describe('cross-check with Aiken draw.ak', () => {
  it('master seed of two reveals equals H(xor || drawId) as asserted on-chain', () => {
    const s0 = fromHex('11'.repeat(32));
    const s1 = fromHex('22'.repeat(32));
    const id = utf8ToBytes('scholarship-2026');
    expect(toHex(masterSeed([s0, s1], id))).toBe(toHex(H(new Uint8Array([...fromHex('33'.repeat(32)), ...id]))));
  });
});

import { stakingRewards, dripEntitled, dripAmount, monthsOfRunway, YEAR_MS, EPOCH_MS } from '../src/index.js';

describe('auto-stake growth', () => {
  it('about 2.5% a year, paid per whole 5-day epoch', () => {
    expect(stakingRewards(1_000_000_000n, YEAR_MS)).toBe(25_000_000n); // 365 days = exactly 73 epochs
    expect(stakingRewards(1_000_000_000n, EPOCH_MS - 1n)).toBe(0n);
  });
});

describe('donor drip (mirrors fund.ak tests)', () => {
  const ADA = 1_000_000n;
  const a = { vaultId: 'a1', paid: 0n, joinedMs: 0n };
  const b = { vaultId: 'b2', paid: 0n, joinedMs: 2500n };
  it('three periods owed at t = 2500 for a member since 0', () => expect(dripAmount(100n * ADA, 10n * ADA, 1000n, a, 2500n)).toBe(30n * ADA));
  it('late joiner gets no back pay', () => expect(dripEntitled(10n * ADA, 1000n, b, 2600n)).toBe(10n * ADA));
  it('pays what is left when the pool runs low', () => expect(dripAmount(9n * ADA, 10n * ADA, 1000n, a, 2500n)).toBe(7n * ADA));
  it('runway', () => expect(monthsOfRunway(1000n * ADA, 10n * ADA, 4)).toBe(25n));
});
