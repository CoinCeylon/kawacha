import { readFileSync } from 'node:fs';
import { MeshWallet, type UTxO } from '@meshsdk/core';
import { Emulator } from './emulator.js';
import type { Chain } from './flows.js';
import type { Blueprint } from './blueprint.js';
import type { Ctx } from './vault.js';

/** A syntactically valid Preprod pool id (the emulator does not check pool registration). */
export const EMULATOR_POOL = 'pool1z5uqdk7dzdxaae5633fqfcu2eqzy3a3rgtuvy087fdld7yws0xt';

/** The Chain interface over the local emulator, with a funded throw-away wallet. */
export async function emulatorChain(opts: { quiet?: boolean; rewards?: bigint } = {}) {
  const em = new Emulator();
  const bp: Blueprint = JSON.parse(readFileSync(new URL('../../contracts/cardano/plutus.json', import.meta.url), 'utf8'));
  const w = new MeshWallet({ networkId: 0, key: { type: 'mnemonic', words: MeshWallet.brew() as string[] } });
  await w.init();
  const addr = await w.getChangeAddress();
  const collateral = em.fund(addr, [{ unit: 'lovelace', quantity: '5000000' }]);
  em.fund(addr, [{ unit: 'lovelace', quantity: '2000000000' }]);
  const ctxNow = (): Ctx => ({
    blueprint: bp,
    network: 'preprod',
    fetcher: em.fetcher,
    evaluator: em.evaluator,
    walletUtxos: em.utxosAt(addr).filter((u) => u.input.txHash !== collateral.input.txHash),
    changeAddress: addr,
    collateral,
  });
  const chain: Chain = {
    ctx: async () => ctxNow(),
    submit: (tx, label) => em.submit(tx, label),
    utxosAt: async (a) => em.utxosAt(a),
    outputsOf: async (h) => em.utxosAll().filter((u: UTxO) => u.input.txHash === h),
    stakePool: async () => EMULATOR_POOL,
    rewards: async () => opts.rewards ?? 1_250_000n,
    note: (m) => {
      if (!opts.quiet) console.log(m);
    },
  };
  return { em, chain, ctxNow, addr };
}
