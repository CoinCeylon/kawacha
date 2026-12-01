import { createContext, useContext } from 'react';
import type { Dict, Lang } from './i18n';
import type { Ledger } from './sim';
import type { PriceInfo } from './price';

export interface AppCtx {
  t: Dict;
  lang: Lang;
  ledger: Ledger;
  setLedger: (l: Ledger) => void;
  price: PriceInfo | null;
  go: (screen: Screen) => void;
}

export type Screen = { name: 'home' } | { name: 'create' } | { name: 'boxes' } | { name: 'receive' } | { name: 'explore' };

export const Ctx = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('AppCtx missing');
  return c;
}
