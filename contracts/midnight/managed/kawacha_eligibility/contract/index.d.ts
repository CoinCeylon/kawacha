import type * as __compactRuntime from '@midnight-ntwrk/compact-runtime';

export type Credential = { term: bigint;
                           incomeBand: bigint;
                           institution: Uint8Array;
                           salt: Uint8Array
                         };

export type AccessRecord = { actor: Uint8Array;
                             subject: Uint8Array;
                             purpose: bigint;
                             term: bigint
                           };

export type Witnesses<PS> = {
  secretKey(context: __compactRuntime.WitnessContext<Ledger, PS>): [PS, Uint8Array];
  credentialData(context: __compactRuntime.WitnessContext<Ledger, PS>): [PS, Credential];
  credentialPath(context: __compactRuntime.WitnessContext<Ledger, PS>,
                 leaf_0: Uint8Array): [PS, { leaf: Uint8Array,
                                             path: { sibling: { field: bigint },
                                                     goes_left: boolean
                                                   }[]
                                           }];
  targetVault(context: __compactRuntime.WitnessContext<Ledger, PS>): [PS, Uint8Array];
}

export type ImpureCircuits<PS> = {
  issueCredential(context: __compactRuntime.CircuitContext<PS>,
                  leaf_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  setTerm(context: __compactRuntime.CircuitContext<PS>,
          term_0: bigint,
          maxBand_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  logAccess(context: __compactRuntime.CircuitContext<PS>,
            subject_0: Uint8Array,
            purpose_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  proveEligibility(context: __compactRuntime.CircuitContext<PS>,
                   period_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
}

export type ProvableCircuits<PS> = {
  issueCredential(context: __compactRuntime.CircuitContext<PS>,
                  leaf_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  setTerm(context: __compactRuntime.CircuitContext<PS>,
          term_0: bigint,
          maxBand_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  logAccess(context: __compactRuntime.CircuitContext<PS>,
            subject_0: Uint8Array,
            purpose_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  proveEligibility(context: __compactRuntime.CircuitContext<PS>,
                   period_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
}

export type PureCircuits = {
  holderKey(sk_0: Uint8Array): Uint8Array;
  issuerKey(sk_0: Uint8Array): Uint8Array;
  credentialLeaf(holder_0: Uint8Array, c_0: Credential): Uint8Array;
  beneficiaryTag(holder_0: Uint8Array, vaultId_0: Uint8Array): Uint8Array;
  monthlyPseudonym(sk_0: Uint8Array, tag_0: Uint8Array, period_0: bigint): Uint8Array;
  eligibilityRecord(tag_0: Uint8Array, period_0: bigint, nym_0: Uint8Array): Uint8Array;
}

export type Circuits<PS> = {
  issueCredential(context: __compactRuntime.CircuitContext<PS>,
                  leaf_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
  setTerm(context: __compactRuntime.CircuitContext<PS>,
          term_0: bigint,
          maxBand_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  logAccess(context: __compactRuntime.CircuitContext<PS>,
            subject_0: Uint8Array,
            purpose_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  proveEligibility(context: __compactRuntime.CircuitContext<PS>,
                   period_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  holderKey(context: __compactRuntime.CircuitContext<PS>, sk_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, Uint8Array>>;
  issuerKey(context: __compactRuntime.CircuitContext<PS>, sk_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, Uint8Array>>;
  credentialLeaf(context: __compactRuntime.CircuitContext<PS>,
                 holder_0: Uint8Array,
                 c_0: Credential): Promise<__compactRuntime.CircuitResults<PS, Uint8Array>>;
  beneficiaryTag(context: __compactRuntime.CircuitContext<PS>,
                 holder_0: Uint8Array,
                 vaultId_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, Uint8Array>>;
  monthlyPseudonym(context: __compactRuntime.CircuitContext<PS>,
                   sk_0: Uint8Array,
                   tag_0: Uint8Array,
                   period_0: bigint): Promise<__compactRuntime.CircuitResults<PS, Uint8Array>>;
  eligibilityRecord(context: __compactRuntime.CircuitContext<PS>,
                    tag_0: Uint8Array,
                    period_0: bigint,
                    nym_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, Uint8Array>>;
}

export type Ledger = {
  readonly issuer: Uint8Array;
  readonly currentTerm: bigint;
  readonly maxIncomeBand: bigint;
  credentials: {
    isFull(): boolean;
    checkRoot(rt_0: { field: bigint }): boolean;
    root(): __compactRuntime.MerkleTreeDigest;
    firstFree(): bigint;
    pathForLeaf(index_0: bigint, leaf_0: Uint8Array): __compactRuntime.MerkleTreePath<Uint8Array>;
    findPathForLeaf(leaf_0: Uint8Array): __compactRuntime.MerkleTreePath<Uint8Array> | undefined;
    history(): Iterator<__compactRuntime.MerkleTreeDigest>
  };
  eligibility: {
    isEmpty(): boolean;
    size(): bigint;
    member(elem_0: Uint8Array): boolean;
    [Symbol.iterator](): Iterator<Uint8Array>
  };
  readonly proofsAccepted: bigint;
  accessLog: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: bigint): boolean;
    lookup(key_0: bigint): AccessRecord;
    [Symbol.iterator](): Iterator<[bigint, AccessRecord]>
  };
  readonly accessCount: bigint;
}

export declare class Contract<PS = any, W extends Witnesses<PS> = Witnesses<PS>> {
  witnesses: W;
  circuits: Circuits<PS>;
  impureCircuits: ImpureCircuits<PS>;
  provableCircuits: ProvableCircuits<PS>;
  constructor(witnesses: W);
  initialState(context: __compactRuntime.ConstructorContext<PS>,
               term_0: bigint,
               maxBand_0: bigint): Promise<__compactRuntime.ConstructorResult<PS>>;
}

export declare function ledger(state: __compactRuntime.StateValue | __compactRuntime.ChargedState): Ledger;
export declare const pureCircuits: PureCircuits;
export declare const expectedVk: Record<string, string>;
export declare const circuitSignatures: __compactRuntime.CircuitSignatures;
export declare const declaredInterfaces: __compactRuntime.DeclaredInterfaces;
