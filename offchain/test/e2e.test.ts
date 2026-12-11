/**
 * END-TO-END on the local emulator. runAllFlows() is the SAME script that
 * `npm run demo:preprod` runs on real Preprod: 16 transactions built by the
 * Mesh builders, every Plutus script executed by Scalus (a full Plutus V3
 * VM). Fails if any script rejects, a tx exceeds 16 KB, or a budget exceeds
 * the protocol limits. Also proves attacks are rejected by the scripts.
 */
import { writeFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { deserializeDatum } from '@meshsdk/core';
import { newRecoveryPhrase, vaultGuardianKey } from '@kawacha/pq';
import { emulatorChain } from '../src/emulator-chain.js';
import { runAllFlows } from '../src/flows.js';
import { buildCreateVault, buildCouncilCancel, guardianFromKey, nextVaultId, vaultDatumFromJson } from '../src/index.js';

const MAX_TX = 16_384;
const MAX_CPU = 10_000_000_000;
const MAX_MEM = 14_000_000;

describe('all 16 Kawacha transactions on the emulator', () => {
  it('runs the full story; every script passes within protocol limits', async () => {
    const { em, chain } = await emulatorChain({ quiet: true });
    const steps = await runAllFlows(chain);
    expect(steps.filter((s) => s.hash)).toHaveLength(16);
    for (const l of em.log) {
      expect(l.size, `${l.label} size`).toBeLessThanOrEqual(MAX_TX);
      for (const b of l.budgets) {
        expect(b.cpu, `${l.label} cpu`).toBeLessThanOrEqual(MAX_CPU);
        expect(b.mem, `${l.label} mem`).toBeLessThanOrEqual(MAX_MEM);
      }
    }
    // Quantum-safe paths really verify XMSS on-chain (> 1e9 CPU each).
    for (const l of em.log.filter((x) => /stops|recovery|rotates/i.test(x.label))) {
      expect(Math.max(...l.budgets.map((b) => b.cpu)), l.label).toBeGreaterThan(1_000_000_000);
    }
    if (process.env.E2E_REPORT) {
      writeFileSync(process.env.E2E_REPORT, JSON.stringify(em.log.map(({ label, size, budgets }) => ({ label, size, budgets })), null, 2));
    }
  }, 120_000);
});

describe('attacks are rejected by the on-chain scripts', () => {
  async function councilVault(startMs = BigInt(Date.now()) - 90_000n) {
    const { em, chain, ctxNow, addr } = await emulatorChain({ quiet: true });
    const P = [newRecoveryPhrase(), newRecoveryPhrase(), newRecoveryPhrase()];
    const ctx = ctxNow();
    const vid = nextVaultId(ctx);
    const keys = P.map((p, i) => vaultGuardianKey(p, vid, 0, i === 0 ? 8 : 6));
    const r = await buildCreateVault(ctx, {
      beneficiaryAddress: addr,
      total: 60_000_000n,
      tranche: 10_000_000n,
      startMs,
      periodMs: 60_000n,
      mode: 0,
      guardians: keys.map(guardianFromKey),
      guardianThreshold: 2,
    });
    const h = await chain.submit(r.tx, 'create');
    const utxo = em.find((u) => u.input.txHash === h && !!u.output.plutusData)!;
    return { em, ctxNow, addr, keys, utxo, d: vaultDatumFromJson(deserializeDatum(utxo.output.plutusData!)) };
  }

  it('one guardian alone cannot stop the vault (needs 2 of 3)', async () => {
    const { ctxNow, keys, utxo, d, addr } = await councilVault();
    await expect(buildCouncilCancel(ctxNow(), utxo, d, [{ index: 0, key: keys[0]! }], addr)).rejects.toThrow();
  }, 60_000);

  it('a stranger’s quantum key is refused', async () => {
    const { ctxNow, utxo, d, addr } = await councilVault();
    const thief = vaultGuardianKey(newRecoveryPhrase(), d.vaultId, 0, 8);
    // Bypass the friendly off-chain check by pretending to be guardian 0.
    const forged = { ...d, guardians: d.guardians.map((g, i) => (i === 0 ? { ...g, root: Buffer.from(thief.publicKey.root).toString('hex') } : g)) };
    await expect(
      buildCouncilCancel(ctxNow(), utxo, forged, [{ index: 0, key: thief }, { index: 1, key: thief }], addr),
    ).rejects.toThrow();
  }, 60_000);

  it('once everything has vested, even the council cannot take it back', async () => {
    const { ctxNow, keys, utxo, d, addr } = await councilVault(BigInt(Date.now()) - 3_600_000n);
    await expect(
      buildCouncilCancel(ctxNow(), utxo, d, [{ index: 0, key: keys[0]! }, { index: 1, key: keys[1]! }], addr),
    ).rejects.toThrow(/nothing left to stop/);
  }, 60_000);
});
