/**
 * Witness implementations — the PRIVATE inputs of the Midnight contract.
 * They run on the user's own device; their return values never go on-chain.
 * Only the zero-knowledge proof that the circuit ran correctly does.
 */
import type { WitnessContext } from '@midnight-ntwrk/compact-runtime';
import type { Credential, Ledger } from '../managed/kawacha_eligibility/contract/index.js';

export interface KawachaPrivateState {
  /** 32-byte secret: the student's holder secret or the issuer's admin secret */
  secretKey: Uint8Array;
  /** the student's credential (opened from the ML-KEM sealed letter) */
  credential?: Credential;
  /** the Cardano vault this month's proof is for (kept private) */
  vaultId?: Uint8Array;
}

export const witnesses = {
  secretKey: ({ privateState }: WitnessContext<Ledger, KawachaPrivateState>): [KawachaPrivateState, Uint8Array] => [
    privateState,
    privateState.secretKey,
  ],
  credentialData: ({ privateState }: WitnessContext<Ledger, KawachaPrivateState>): [KawachaPrivateState, Credential] => {
    if (!privateState.credential) throw new Error('no credential in private state');
    return [privateState, privateState.credential];
  },
  credentialPath: ({ privateState, ledger }: WitnessContext<Ledger, KawachaPrivateState>, leaf: Uint8Array) => {
    const path = ledger.credentials.findPathForLeaf(leaf);
    if (!path) throw new Error('credential not found in issuer tree');
    return [privateState, path] as [KawachaPrivateState, typeof path];
  },
  targetVault: ({ privateState }: WitnessContext<Ledger, KawachaPrivateState>): [KawachaPrivateState, Uint8Array] => {
    if (!privateState.vaultId) throw new Error('no target vault in private state');
    return [privateState, privateState.vaultId];
  },
};
