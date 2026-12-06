/**
 * Runs the compiled Compact circuits locally (no network, no proof server)
 * with @midnight-ntwrk/compact-runtime — the same pattern as Midnight's
 * official example simulators.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  createCircuitContext,
  createConstructorContext,
  sampleContractAddress,
  type CircuitContext,
} from '@midnight-ntwrk/compact-runtime';
import { Contract, ledger, pureCircuits, type Credential } from '../managed/kawacha_eligibility/contract/index.js';
import { witnesses, type KawachaPrivateState } from '../src/witnesses.js';

const bytes = (n: number) => new Uint8Array(32).fill(n);
const issuerSecret = bytes(1);
const studentSecret = bytes(2);
const vaultId = bytes(9);
const TERM = 202601n;

const credential: Credential = { term: TERM, incomeBand: 2n, institution: bytes(5), salt: bytes(6) };

class Sim {
  contract = new Contract<KawachaPrivateState>(witnesses as never);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  contractState: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  zswap: any;
  privateState!: KawachaPrivateState;
  async init() {
    const s = await this.contract.initialState(createConstructorContext({ secretKey: issuerSecret }, '0'.repeat(64)), TERM, 3n);
    this.contractState = s.currentContractState.data;
    this.zswap = s.currentZswapLocalState;
    this.privateState = s.currentPrivateState;
  }
  as(ps: KawachaPrivateState) {
    this.privateState = ps;
  }
  get state() {
    return ledger(this.contractState);
  }
  async run(name: 'issueCredential' | 'setTerm' | 'logAccess' | 'proveEligibility', ...args: unknown[]) {
    const ctx: CircuitContext<KawachaPrivateState> = createCircuitContext({
      circuitId: name,
      contractAddress: sampleContractAddress(),
      coinPublicKeyOrZswapState: this.zswap,
      contractState: this.contractState,
      privateState: this.privateState,
    } as never);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await (this.contract.impureCircuits[name] as any)(ctx, ...args);
    const cc = r.context.callContext;
    this.contractState = cc.currentQueryContext.state;
    this.zswap = cc.currentZswapLocalState;
    this.privateState = cc.currentPrivateState;
  }
}

describe('Kawacha eligibility (Midnight / Compact)', () => {
  let sim: Sim;
  const holder = pureCircuits.holderKey(studentSecret);
  const leaf = pureCircuits.credentialLeaf(holder, credential);
  const tag = pureCircuits.beneficiaryTag(holder, vaultId);
  const student = { secretKey: studentSecret, credential, vaultId };
  const recordFor = (period: bigint) =>
    pureCircuits.eligibilityRecord(tag, period, pureCircuits.monthlyPseudonym(studentSecret, tag, period));

  beforeEach(async () => {
    sim = new Sim();
    await sim.init();
  });

  it('deploys with the issuer key, term and income limit', () => {
    expect(sim.state.issuer).toEqual(pureCircuits.issuerKey(issuerSecret));
    expect(sim.state.currentTerm).toBe(TERM);
    expect(sim.state.maxIncomeBand).toBe(3n);
  });

  it('issuer issues; student proves eligibility privately; record is public', async () => {
    await sim.run('issueCredential', leaf);
    sim.as(student);
    await sim.run('proveEligibility', 4n);
    expect(sim.state.eligibility.member(recordFor(4n))).toBe(true);
    expect(sim.state.proofsAccepted).toBe(1n);
    // The public state contains only the record hash — no holder, vault, income or institution.
    expect([...sim.state.eligibility].length).toBe(1);
  });

  it('rotating pseudonyms: months are unlinkable and outsiders cannot recompute records', async () => {
    await sim.run('issueCredential', leaf);
    sim.as(student);
    await sim.run('proveEligibility', 4n);
    await sim.run('proveEligibility', 5n);
    const n4 = pureCircuits.monthlyPseudonym(studentSecret, tag, 4n);
    const n5 = pureCircuits.monthlyPseudonym(studentSecret, tag, 5n);
    expect(n4).not.toEqual(n5);
    expect(sim.state.eligibility.member(recordFor(5n))).toBe(true);
    // An observer who knows the vault, its public tag and the public holder key
    // still cannot produce the pseudonym (it needs the secret key).
    const guess = pureCircuits.eligibilityRecord(tag, 4n, pureCircuits.monthlyPseudonym(holder, tag, 4n));
    expect(sim.state.eligibility.member(guess)).toBe(false);
  });

  it('a different eligible student cannot prove for someone else\'s vault', async () => {
    const other = bytes(8);
    const otherCred: Credential = { ...credential, salt: bytes(7) };
    await sim.run('issueCredential', pureCircuits.credentialLeaf(pureCircuits.holderKey(other), otherCred));
    sim.as({ secretKey: other, credential: otherCred, vaultId });
    await sim.run('proveEligibility', 4n);
    // Their record is bound to THEIR tag, never to the victim vault's tag.
    expect(sim.state.eligibility.member(recordFor(4n))).toBe(false);
  });

  it('a non-issuer cannot issue credentials', async () => {
    sim.as({ secretKey: studentSecret });
    await expect(sim.run('issueCredential', leaf)).rejects.toThrow(/only the issuer/);
  });

  it('an un-issued credential cannot prove anything', async () => {
    sim.as(student);
    await expect(sim.run('proveEligibility', 4n)).rejects.toThrow();
  });

  it('income above the programme limit is rejected', async () => {
    const rich: Credential = { ...credential, incomeBand: 7n };
    await sim.run('issueCredential', pureCircuits.credentialLeaf(holder, rich));
    sim.as({ ...student, credential: rich });
    await expect(sim.run('proveEligibility', 4n)).rejects.toThrow(/income band/);
  });

  it('last term’s credential stops working when the term changes', async () => {
    await sim.run('issueCredential', leaf);
    await sim.run('setTerm', 202602n, 3n);
    sim.as(student);
    await expect(sim.run('proveEligibility', 5n)).rejects.toThrow(/current term/);
  });

  it('someone else cannot use the student’s credential', async () => {
    await sim.run('issueCredential', leaf);
    sim.as({ ...student, secretKey: bytes(3) });
    await expect(sim.run('proveEligibility', 4n)).rejects.toThrow();
  });

  it('every administrator access is logged publicly', async () => {
    await sim.run('logAccess', holder, 1n);
    await sim.run('logAccess', holder, 2n);
    expect(sim.state.accessCount).toBe(2n);
    expect(sim.state.accessLog.lookup(1n).purpose).toBe(2n);
    sim.as({ secretKey: studentSecret });
    await expect(sim.run('logAccess', holder, 1n)).rejects.toThrow(/only the issuer/);
  });
});
