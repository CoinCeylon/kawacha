/**
 * Real transactions on Cardano Preprod, written by `npm run demo:preprod`
 * (docs/deployments.json is the single source; this file only reads it).
 */
import data from '../../../docs/deployments.json';

export interface LiveStep {
  label: string;
  hash?: string;
  skipped?: string;
  part: 'ada' | 'dollars';
}

export const LIVE_NETWORK: string = (data as { network: string }).network;
export const LIVE_STEPS: LiveStep[] = (data as { steps: LiveStep[] }).steps;
export const LIVE_CONFIRMED = LIVE_STEPS.filter((s) => s.hash).length;
export const explorerTx = (hash: string) => `https://${LIVE_NETWORK === 'mainnet' ? '' : `${LIVE_NETWORK}.`}cexplorer.io/tx/${hash}`;

/** The steps a judge should open first. */
export const isHighlight = (s: LiveStep) => /quantum-safe|social recovery|rotates|drip/i.test(s.label);
