/**
 * Live session on a real Cardano network (Preprod by default) through
 * Blockfrost + a Mesh wallet from a TEST mnemonic in .env.
 */
import { readFileSync, existsSync } from 'node:fs';
import { BlockfrostProvider, MeshWallet, type UTxO } from '@meshsdk/core';
import type { Blueprint } from './blueprint.js';
import type { Ctx } from './vault.js';
import type { Chain } from './flows.js';
import { NETWORKS, checkBlockfrostKey, parseNetwork, txLink, type Network } from './network.js';

export function loadEnv(file = new URL('../../.env', import.meta.url)) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]!]) process.env[m[1]!] = m[2]!.replace(/^"|"$/g, '');
  }
}

export const loadBlueprint = (): Blueprint =>
  JSON.parse(readFileSync(new URL('../../contracts/cardano/plutus.json', import.meta.url), 'utf8'));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const adaOnly = (u: UTxO) => u.output.amount.length === 1 && u.output.amount[0]!.unit === 'lovelace';
const lovelace = (u: UTxO) => BigInt(u.output.amount.find((a) => a.unit === 'lovelace')?.quantity ?? '0');

export async function liveSession(log: (m: string) => void = console.log) {
  loadEnv();
  const network: Network = parseNetwork(process.env.KAWACHA_NETWORK, process.env);
  const key = process.env.BLOCKFROST_PROJECT_ID;
  const mnemonic = process.env.WALLET_MNEMONIC;
  if (!key || !mnemonic) throw new Error('set BLOCKFROST_PROJECT_ID and WALLET_MNEMONIC in .env (see .env.example) — TEST wallet only');
  checkBlockfrostKey(network, key);
  const info = NETWORKS[network];
  const provider = new BlockfrostProvider(key);
  const wallet = new MeshWallet({
    networkId: info.id,
    fetcher: provider,
    submitter: provider,
    key: { type: 'mnemonic', words: mnemonic.trim().split(/\s+/) },
  });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  const blueprint = loadBlueprint();

  const waitFor = async (hash: string, label: string) => {
    for (let i = 0; i < 90; i++) {
      try {
        const outs = await provider.fetchUTxOs(hash);
        if (outs.length > 0) return outs;
      } catch {
        /* not indexed yet */
      }
      if (i % 6 === 5) log(`  … waiting for ${label} (${(i + 1) * 5}s)`);
      await sleep(5000);
    }
    throw new Error(`${label}: not confirmed after 7.5 minutes — check ${txLink(network, hash)}`);
  };

  // One ADA-only UTxO (5–50 ADA) is set aside as collateral; make one if needed.
  let collateral: UTxO | undefined;
  const pickCollateral = async () => {
    const us = await provider.fetchAddressUTxOs(address);
    return us.find((u) => adaOnly(u) && lovelace(u) >= 5_000_000n && lovelace(u) <= 50_000_000n);
  };
  const ensureCollateral = async () => {
    collateral = collateral ?? (await pickCollateral());
    if (collateral) return collateral;
    log('· creating a 5 ADA collateral output for script transactions');
    const { MeshTxBuilder } = await import('@meshsdk/core');
    const tx = await new MeshTxBuilder({ fetcher: provider })
      .txOut(address, [{ unit: 'lovelace', quantity: '5000000' }])
      .changeAddress(address)
      .selectUtxosFrom(await provider.fetchAddressUTxOs(address))
      .complete();
    const h = await wallet.submitTx(await wallet.signTx(tx, true));
    await waitFor(h, 'collateral');
    collateral = (await provider.fetchAddressUTxOs(address)).find((u) => u.input.txHash === h && adaOnly(u) && lovelace(u) === 5_000_000n);
    if (!collateral) throw new Error('collateral output not found');
    return collateral;
  };

  const ctx = async (): Promise<Ctx> => {
    const col = await ensureCollateral();
    const walletUtxos = (await provider.fetchAddressUTxOs(address)).filter(
      (u) => !(u.input.txHash === col.input.txHash && u.input.outputIndex === col.input.outputIndex),
    );
    // Largest first: the first UTxO seeds the vault id.
    walletUtxos.sort((a, b) => (lovelace(b) > lovelace(a) ? 1 : -1));
    return { blueprint, network, fetcher: provider, evaluator: provider, walletUtxos, changeAddress: address, collateral: col };
  };

  const submit = async (tx: string, label: string) => {
    const signed = await wallet.signTx(tx, true);
    const hash = await wallet.submitTx(signed);
    await waitFor(hash, label);
    await sleep(3000); // let Blockfrost's address index catch up
    return hash;
  };

  const chain: Chain = {
    ctx,
    submit,
    utxosAt: (a) => provider.fetchAddressUTxOs(a),
    outputsOf: (h) => provider.fetchUTxOs(h),
    stakePool: async () => {
      if (process.env.KAWACHA_STAKE_POOL) return process.env.KAWACHA_STAKE_POOL;
      const r = await fetch(`${info.blockfrostUrl}/pools?count=1&order=desc`, { headers: { project_id: key } });
      const pools = (await r.json()) as string[];
      if (!Array.isArray(pools) || !pools[0]) throw new Error('could not list stake pools — set KAWACHA_STAKE_POOL=pool1…');
      return pools[0];
    },
    rewards: async (rewardAddress) => {
      try {
        return BigInt((await provider.fetchAccountInfo(rewardAddress)).rewards ?? '0');
      } catch {
        return 0n;
      }
    },
    note: log,
  };
  const balance = async () => (await provider.fetchAddressUTxOs(address)).reduce((s, u) => s + lovelace(u), 0n);
  return { network, info, provider, wallet, address, blueprint, ctx, submit, chain, balance, waitFor };
}
