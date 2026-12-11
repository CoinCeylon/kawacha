/**
 * The whole Kawacha story as one script, run unchanged on two "chains":
 *
 *   - the local emulator (offchain/test/e2e.test.ts, every CI run), and
 *   - real Cardano Preprod (`npm run demo:preprod`), which records explorer
 *     links in docs/DEPLOYMENTS.md for the judges.
 *
 * 16 transactions: ADA vault with auto-stake → private claim → top-up →
 * compound → re-delegate → guardian key rotation → social recovery →
 * quantum-safe 2-of-3 stop; test dollars → dollar vault → dollar claim →
 * dollar pool create / donate / enroll / drip → dollar vault stop.
 */
import { deserializeAddress, deserializeDatum, type UTxO } from '@meshsdk/core';
import { vaultGuardianKey, newRecoveryPhrase, type XmssKeyPair } from '@kawacha/pq';
import { attest, attesterFromSeed, toHex, type Attestation } from '@kawacha/core';
import { fundScript } from './blueprint.js';
import { fundDatumFromJson, vaultDatumFromJson, type AssetRef, type VaultDatum } from './datum.js';
import {
  amountOf,
  buildClaim,
  buildCompound,
  buildCouncilCancel,
  buildCreateFund,
  buildCreateVault,
  buildDelegate,
  buildDonate,
  buildDrip,
  buildEnroll,
  buildGuardianRotate,
  buildMintTestDollars,
  buildSocialRecovery,
  buildTopUp,
  claimPeriod,
  guardianFromKey,
  nextVaultId,
  type Ctx,
} from './vault.js';
import { NETWORKS } from './network.js';

export interface Chain {
  /** fresh context (wallet UTxOs re-read) */
  ctx(): Promise<Ctx>;
  /** sign if needed, submit, wait until the outputs are visible; returns tx hash */
  submit(tx: string, label: string): Promise<string>;
  utxosAt(address: string): Promise<UTxO[]>;
  /** outputs of a confirmed transaction */
  outputsOf(txHash: string): Promise<UTxO[]>;
  /** a stake pool id to delegate to */
  stakePool(): Promise<string>;
  /** staking rewards currently withdrawable for a reward address */
  rewards(rewardAddress: string): Promise<bigint>;
  note(msg: string): void;
}

export interface FlowStep {
  label: string;
  hash?: string;
  skipped?: string;
}

const MIN = 60_000n;

export type FlowPart = 'ada' | 'dollars';

export interface FlowOptions {
  periodMs?: bigint;
  /** which half of the story to run (default both) — lets a live run resume */
  parts?: FlowPart[];
  /** called after every confirmed step (the live demo saves progress here) */
  onStep?: (step: FlowStep) => void;
}

export async function runAllFlows(chain: Chain, opts: FlowOptions = {}): Promise<FlowStep[]> {
  const steps: FlowStep[] = [];
  const parts = opts.parts ?? ['ada', 'dollars'];
  const record = (step: FlowStep) => {
    steps.push(step);
    opts.onStep?.(step);
  };
  const periodMs = opts.periodMs ?? MIN;
  const c0 = await chain.ctx();
  const me = c0.changeAddress;
  const pkh = deserializeAddress(me).pubKeyHash;
  const pool = await chain.stakePool();

  // Fresh, throw-away guardian phrases for this run only. Keys are
  // vault-scoped: the same phrase guards both vaults with separate trees.
  const P = { owner: newRecoveryPhrase(), helper1: newRecoveryPhrase(), helper2: newRecoveryPhrase(), ownerNew: newRecoveryPhrase() };
  const council = (vid: string) => ({
    owner: vaultGuardianKey(P.owner, vid, 0, 8),
    helper1: vaultGuardianKey(P.helper1, vid, 0, 6),
    helper1b: vaultGuardianKey(P.helper1, vid, 1, 6),
    helper2: vaultGuardianKey(P.helper2, vid, 0, 6),
    ownerNew: vaultGuardianKey(P.ownerNew, vid, 0, 8),
  });
  const attesters = [0, 1, 2].map((i) => attesterFromSeed(crypto.getRandomValues(new Uint8Array(32)).fill(i, 0, 1)));

  const run = async (label: string, tx: string) => {
    const hash = await chain.submit(tx, label);
    record({ label, hash });
    chain.note(`✓ ${label}  ${hash}`);
    return hash;
  };
  const vaultOf = async (hash: string) => {
    const utxo = (await chain.outputsOf(hash)).find((u) => u.output.plutusData && u.output.address === vaultAddr)!;
    if (!utxo) throw new Error(`vault output not found in ${hash}`);
    return { utxo, d: vaultDatumFromJson(deserializeDatum(utxo.output.plutusData!)) };
  };
  const receiptOf = async (d: VaultDatum) => {
    const u = (await chain.utxosAt(me)).find((x) => x.output.amount.some((a) => a.unit === d.receiptPolicy + d.vaultId));
    if (!u) throw new Error('receipt NFT not in wallet');
    return u;
  };
  const attestFor = async (d: VaultDatum): Promise<Attestation[]> => {
    // Each attester checks the Midnight eligibility record, then signs
    // eligibility_message(vault_id, period). 2 of 3 is enough.
    const period = claimPeriod(await chain.ctx(), d);
    return [0, 2].map((i) => attest(attesters[i]!, i, d.vaultId, period));
  };
  let vaultAddr = '';

  if (parts.includes('ada')) {
    // ---------------- ADA vault ----------------
    const start = BigInt(Date.now()) - 3n * periodMs - 30_000n;
    const cctx = await chain.ctx();
    const { owner, helper1, helper1b, helper2, ownerNew } = council(nextVaultId(cctx));
    const created = await buildCreateVault(cctx, {
      beneficiaryAddress: me,
      total: 200_000_000n, // 20 monthly tranches: still unvested when the council acts
      tranche: 10_000_000n,
      startMs: start,
      periodMs,
      mode: 0,
      guardians: [owner, helper1, helper2].map(guardianFromKey),
      guardianThreshold: 2,
      attesters: attesters.map((a) => toHex(a.publicKey)),
      threshold: 2,
      beneficiaryTag: toHex(crypto.getRandomValues(new Uint8Array(32))),
      stakePool: pool,
    });
    vaultAddr = created.address;
    let ref = await run('ADA vault created · 2-of-3 quantum-safe council · auto-staked', created.tx);

    let v = await vaultOf(ref);
    const claim = await buildClaim(await chain.ctx(), v.utxo, v.d, await receiptOf(v.d), await attestFor(v.d));
    ref = await run(`Private claim (2-of-3 attesters) · ${claim.amount / 1_000_000n} ADA`, claim.tx);

    v = await vaultOf(ref);
    ref = await run('Top-up 5 ADA (family / donor)', await buildTopUp(await chain.ctx(), v.utxo, v.d, 5_000_000n));

    const rewards = await chain.rewards(created.rewardAddress);
    if (rewards > 0n) {
      v = await vaultOf(ref);
      ref = await run('Staking rewards compounded into the same vault', await buildCompound(await chain.ctx(), v.utxo, v.d, rewards));
    } else {
      record({ label: 'Compound staking rewards', skipped: 'no rewards yet (they start after ~2 epochs); run `cli compound` later' });
      chain.note('· compound skipped: no rewards yet');
    }

    v = await vaultOf(ref);
    await run('Receipt holder re-delegates the vault stake', await buildDelegate(await chain.ctx(), v.d, await receiptOf(v.d), pool));

    v = await vaultOf(ref);
    ref = await run(
      'Guardian rotates own XMSS key (1 signature)',
      await buildGuardianRotate(await chain.ctx(), v.utxo, v.d, 1, helper1, guardianFromKey(helper1b)),
    );

    v = await vaultOf(ref);
    ref = await run(
      'Social recovery: 2 helpers replace the owner’s lost key',
      await buildSocialRecovery(await chain.ctx(), v.utxo, v.d, 0, guardianFromKey(ownerNew), [
        { index: 1, key: helper1b },
        { index: 2, key: helper2 },
      ]),
    );

    v = await vaultOf(ref);
    await run(
      'Quantum-safe 2-of-3 council stops the vault (XMSS verified on-chain)',
      await buildCouncilCancel(await chain.ctx(), v.utxo, v.d, signers([[0, ownerNew], [2, helper2]]), me),
    );
  }

  if (parts.includes('dollars')) {
    // ---------------- Dollar vault + dollar pool ----------------
    let ref: string;
    let v: Awaited<ReturnType<typeof vaultOf>>;
    const minted = await buildMintTestDollars(await chain.ctx(), 5_000n);
    const usd: AssetRef = minted.asset;
    await run('Minted 5,000 test dollars (Preprod stand-in for USDM)', minted.tx);

    const ustart = BigInt(Date.now()) - 2n * periodMs - 30_000n;
    const uctx = await chain.ctx();
    const U = council(nextVaultId(uctx));
    const ucreated = await buildCreateVault(uctx, {
      asset: usd,
      beneficiaryAddress: me,
      total: 1_000_000_000n,
      tranche: 100_000_000n,
      startMs: ustart,
      periodMs,
      mode: 0,
      guardians: [U.owner, U.helper1, U.helper2].map(guardianFromKey),
      guardianThreshold: 2,
    });
    vaultAddr = ucreated.address;
    ref = await run('Dollar vault created · $1,000, $100 a month', ucreated.tx);

    v = await vaultOf(ref);
    const uclaim = await buildClaim(await chain.ctx(), v.utxo, v.d, await receiptOf(v.d), []);
    ref = await run(`Dollar claim · $${uclaim.amount / 1_000_000n}`, uclaim.tx);

    const fundAddr = fundScript((await chain.ctx()).blueprint, NETWORKS[c0.network].id).address;
    const fundTx = await run(
      'Dollar donor pool created · $10 per student per month',
      await buildCreateFund(await chain.ctx(), { manager: pkh, asset: usd, perPeriod: 10_000_000n, periodMs }, 100_000_000n),
    );
    const poolOf = async (hash: string) => {
      const utxo = (await chain.outputsOf(hash)).find((u) => u.output.address === fundAddr)!;
      return { utxo, d: fundDatumFromJson(deserializeDatum(utxo.output.plutusData!)) };
    };
    let p = await poolOf(fundTx);
    let pref = await run('Donor gives $50 to the pool', await buildDonate(await chain.ctx(), p.utxo, p.d, 50_000_000n));
    p = await poolOf(pref);
    v = await vaultOf(ref);
    pref = await run('Manager enrolls the student vault', await buildEnroll(await chain.ctx(), p.utxo, p.d, v.d.vaultId));
    p = await poolOf(pref);
    v = await vaultOf(ref);
    const drip = await buildDrip(await chain.ctx(), p.utxo, p.d, 0, v.utxo, v.d);
    ref = await run(`Monthly drip · $${drip.amount / 1_000_000n} from pool into the vault`, drip.tx);
    if (amountOf((await vaultOf(ref)).utxo, usd) <= 0n) throw new Error('drip did not reach the vault');

    v = await vaultOf(ref);
    await run(
      'Council stops the dollar vault · unvested dollars go home',
      await buildCouncilCancel(await chain.ctx(), v.utxo, v.d, signers([[0, U.owner], [1, U.helper1]]), me),
    );
  }
  return steps;
}

function signers(pairs: [number, XmssKeyPair][]) {
  return pairs.map(([index, key]) => ({ index, key }));
}
