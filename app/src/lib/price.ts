/**
 * ADA → LKR price for display, using our oracle aggregation (median, 2σ
 * filter about the median, quorum floor). Live sources are public APIs; when
 * offline, a clearly labelled practice price is used.
 */
import { aggregate, type Aggregate } from '@kawacha/core';

export const PRACTICE_PRICE_MICRO_LKR = 150_000_000n; // Rs. 150 per ADA (practice only)

export interface PriceInfo extends Aggregate {
  live: boolean;
  sources: { name: string; microLkr: bigint }[];
}

async function coingecko(): Promise<bigint> {
  const r = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=cardano&vs_currencies=lkr');
  const j = (await r.json()) as { cardano?: { lkr?: number } };
  if (!j.cardano?.lkr) throw new Error('no price');
  return BigInt(Math.round(j.cardano.lkr * 1_000_000));
}

async function coinbaseUsdTimesLkr(): Promise<bigint> {
  const [a, b] = await Promise.all([
    fetch('https://api.coinbase.com/v2/prices/ADA-USD/spot').then((r) => r.json() as Promise<{ data: { amount: string } }>),
    fetch('https://api.coinbase.com/v2/exchange-rates?currency=USD').then((r) => r.json() as Promise<{ data: { rates: { LKR: string } } }>),
  ]);
  const v = Number(a.data.amount) * Number(b.data.rates.LKR);
  if (!Number.isFinite(v) || v <= 0) throw new Error('no price');
  return BigInt(Math.round(v * 1_000_000));
}

export async function fetchPrice(): Promise<PriceInfo> {
  const named: [string, () => Promise<bigint>][] = [
    ['CoinGecko', coingecko],
    ['Coinbase × USD/LKR', coinbaseUsdTimesLkr],
  ];
  const results = await Promise.allSettled(named.map(([, f]) => f()));
  const sources = results.flatMap((r, i) => (r.status === 'fulfilled' ? [{ name: named[i]![0], microLkr: r.value }] : []));
  if (sources.length === 0) {
    const demo = [148_900_000n, 150_000_000n, 150_400_000n, 151_200_000n, 410_000_000n];
    return { ...aggregate(demo), live: false, sources: demo.map((microLkr, i) => ({ name: `Practice feed ${i + 1}`, microLkr })) };
  }
  return { ...aggregate(sources.map((s) => s.microLkr)), live: true, sources };
}
