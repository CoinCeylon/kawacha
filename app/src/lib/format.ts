import { formatAda, lovelaceToLkr } from '@kawacha/core';
import type { PriceInfo } from './price';
import type { Dict, Lang } from './i18n';

export function money(lovelace: bigint, price: PriceInfo | null, t: Dict): { main: string; sub: string } {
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
