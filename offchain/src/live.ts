/**
 * Live session on a real Cardano network (Preprod by default) through
 * Koios (default, no key) or Blockfrost + a Mesh wallet from a TEST mnemonic in .env.
 */
import { readFileSync, existsSync } from 'node:fs';
import { MeshWallet, resolveTxHash, type UTxO } from '@meshsdk/core';
import { errorText, isLedgerRejection, makeProvider } from './provider.js';
import type { Blueprint } from './blueprint.js';
import type { Ctx } from './vault.js';
import type { Chain } from './flows.js';
import { NETWORKS, parseNetwork, txLink, type Network } from './network.js';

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
  const mnemonic = process.env.WALLET_MNEMONIC;
  if (!mnemonic || mnemonic.includes('word1')) throw new Error('set WALLET_MNEMONIC in .env (see .env.example) — a TEST wallet only');
  const info = NETWORKS[network];
  const prov = makeProvider(network, process.env, log);
  const provider = prov.raw;
  const wallet = new MeshWallet({
    networkId: info.id,
    fetcher: provider,
    submitter: prov.submitter,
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
    prov.remember(await provider.fetchAddressUTxOs(address));
    log('· creating a 5 ADA collateral output for script transactions');
    const { MeshTxBuilder } = await import('@meshsdk/core');
    const tx = await new MeshTxBuilder({ fetcher: prov.fetcher, params })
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

  // Fees and min-UTxO from the live chain (Mesh defaults if the call fails).
  let params: Ctx['params'];
  try {
    params = await provider.fetchProtocolParameters(Number.NaN);
  } catch {
    log('· could not read protocol parameters; using Mesh defaults');
  }
  try {
    await (provider as { fetchCostModels?: () => Promise<unknown> }).fetchCostModels?.();
  } catch (e) {
    // Mesh's built-in defaults may differ from the live network, and the node
    // then rejects every script tx (ScriptIntegrityHashMismatch). Stop early.
    throw new Error(`could not read Plutus cost models from the chain: ${String((e as Error)?.message ?? e)}`);
  }

  const ctx = async (): Promise<Ctx> => {
    const col = await ensureCollateral();
    const walletUtxos = (await provider.fetchAddressUTxOs(address)).filter(
      (u) => !(u.input.txHash === col.input.txHash && u.input.outputIndex === col.input.outputIndex),
    );
    // Largest first: the first UTxO seeds the vault id.
    walletUtxos.sort((a, b) => (lovelace(b) > lovelace(a) ? 1 : -1));
    prov.remember([...walletUtxos, col]);
    return { blueprint, network, fetcher: prov.fetcher, evaluator: prov.evaluator, walletUtxos, changeAddress: address, collateral: col, params };
  };

  /** Is the transaction already on chain? (Checked before any resubmission.) */
  const landed = async (hash: string, tries: number) => {
    for (let i = 0; i < tries; i++) {
      try {
        if ((await provider.fetchUTxOs(hash)).length > 0) return true;
      } catch {
        /* not indexed yet */
      }
      await sleep(5000);
    }
    return false;
  };

  const submit = async (tx: string, label: string) => {
    const signed = await wallet.signTx(tx, true);
    // The hash is known before sending, so a lost reply never means a lost tx.
    const hash = resolveTxHash(signed);
    for (let attempt = 1; ; attempt++) {
      try {
        await prov.submitter.submitTx(signed);
        break;
      } catch (e) {
        if (await landed(hash, 12)) break; // the reply was lost, the tx was not
        if (isLedgerRejection(e)) throw new Error(`${label}: the node rejected the transaction: ${errorText(e).slice(0, 600)}`);
        if (attempt >= 4) throw new Error(`${label}: could not reach the network after 4 tries (${errorText(e).slice(0, 120)})`);
        log(`  … ${label}: network trouble while sending, retry ${attempt}/3`);
        await sleep(4000 * attempt);
      }
    }
    await waitFor(hash, label);
    // Every Kawacha tx returns change to the wallet: wait until the address
    // index shows it, so the next tx never selects an already-spent input.
    for (let i = 0; i < 30; i++) {
      const mine = await provider.fetchAddressUTxOs(address).catch(() => [] as UTxO[]);
      if (mine.some((u) => u.input.txHash === hash)) break;
      await sleep(3000);
    }
    return hash;
  };

  const chain: Chain = {
    ctx,
    submit,
    utxosAt: async (a) => {
      const us = await provider.fetchAddressUTxOs(a);
      prov.remember(us);
      return us;
    },
    outputsOf: async (h) => {
      const us = await provider.fetchUTxOs(h);
      prov.remember(us);
      return us;
    },
    stakePool: async () => {
      if (process.env.KAWACHA_STAKE_POOL) return process.env.KAWACHA_STAKE_POOL;
      try {
        return await prov.firstPool();
      } catch {
        throw new Error('could not list stake pools — set KAWACHA_STAKE_POOL=pool1… in .env');
      }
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
  log(`· chain data: ${prov.name}${prov.name === 'koios' && !process.env.KOIOS_TOKEN ? ' (public tier, no key)' : ''}`);
  return { network, info, provider, wallet, address, blueprint, ctx, submit, chain, balance, waitFor };
}
