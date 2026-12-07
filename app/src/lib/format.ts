import { formatAda, lovelaceToLkr } from '@kawacha/core';
import type { PriceInfo } from './price';
import type { Dict, Lang } from './i18n';

export type Kind = 'ada' | 'usd';

/** Amount in micro-units of `kind` → rupees first (what grandma reads), the asset underneath. */
export function money(amount: bigint, price: PriceInfo | null, t: Dict, kind: Kind = 'ada'): { main: string; sub: string } {
  if (kind === 'usd') {
    const usd = `$${formatAda(amount)}`;
    const rate = price?.usdLkr ?? 0n;
    if (rate <= 0n) return { main: usd, sub: '' };
    return { main: `${t.rupees} ${lovelaceToLkr(amount, rate).toLocaleString('en-US')}`, sub: `${usd} · ${t.steadyDollars}` };
  }
  const lovelace = amount;
  const ada = `${formatAda(lovelace)} ADA`;
  if (!price || price.price <= 0n) return { main: ada, sub: '' };
  return { main: `${t.rupees} ${lovelaceToLkr(lovelace, price.price).toLocaleString('en-US')}`, sub: ada };
}

const locales: Record<Lang, string> = { en: 'en-GB', si: 'si-LK', ta: 'ta-LK' };

export function date(ms: bigint | number, lang: Lang): string {
  return new Date(Number(ms)).toLocaleDateString(locales[lang], { day: 'numeric', month: 'long', year: 'numeric' });
}

export function short(hex: string, n = 8): string {
  return hex.length <= n * 2 ? hex : `${hex.slice(0, n)}…${hex.slice(-n)}`;
}
