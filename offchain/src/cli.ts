/**
 * Kawacha CLI — Cardano Preprod by default (KAWACHA_NETWORK=preprod|preview).
 *
 *   cp .env.example .env   # BLOCKFROST_PROJECT_ID, WALLET_MNEMONIC (TEST wallet only!)
 *
 *   npm run cli -w offchain -- address
 *   npm run cli -w offchain -- mint-dollars --amount 1000                 # Preprod test dollars (tUSD)
 *   npm run cli -w offchain -- create --ada 30 --monthly 10 --phrase "<12 words>" [--helper "<12 words>"]... [--threshold 2] [--pool pool1…]
 *   npm run cli -w offchain -- create --dollars 300 --monthly 100 --phrase "<12 words>" [--asset <policy>.<name>]
 *   npm run cli -w offchain -- status  <txHash#index>
 *   npm run cli -w offchain -- claim   <txHash#index> [--nym <hex>] [--attest http://localhost:8787]
 *   npm run cli -w offchain -- topup   <txHash#index> --amount 5
 *   npm run cli -w offchain -- cancel  <txHash#index> --phrase "<12 words>" --helper "<12 words>" [--to addr_test1…]
 *   npm run cli -w offchain -- compound <txHash#index>
 *   npm run cli -w offchain -- delegate <txHash#index> --pool pool1…
 *   npm run cli -w offchain -- pool-create --per-month 10 --amount 100 [--dollars]
 *   npm run cli -w offchain -- pool-donate <poolTx#index> --amount 50
 *   npm run cli -w offchain -- pool-enroll <poolTx#index> --vault <vaultTx#index>
 *   npm run cli -w offchain -- pool-drip   <poolTx#index> --vault <vaultTx#index>
 *
 * Amounts are in ADA or in dollars, matching the vault/pool asset. Guardian
 * keys are derived per vault from the phrase (vault-scoped XMSS trees).
 * Never commit a mnemonic. Use a throw-away wallet from the faucet.
 */
import { deserializeDatum, type UTxO } from '@meshsdk/core';
import { vaultGuardianKey, toHex } from '@kawacha/pq';
import { MONTH_MS, claimable, periodIndex, type Attestation } from '@kawacha/core';
import { liveSession } from './live.js';
import { txLink } from './network.js';
import {
  ADA,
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
  buildMintTestDollars,
  buildTopUp,
  claimPeriod,
  fundDatumFromJson,
  guardianFromKey,
  isAda,
  nextVaultId,
  stakeScript,
  testDollar,
  vaultDatumFromJson,
  vaultScript,
  type AssetRef,
} from './index.js';

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const args = (name: string) => process.argv.flatMap((a, i) => (a === `--${name}` && process.argv[i + 1] ? [process.argv[i + 1]!] : []));
const has = (name: string) => process.argv.includes(`--${name}`);

/** "12.5" → 12_500_000 (both ADA and our dollars use 6 decimals). */
function units(s: string | undefined, fallback: string): bigint {
  const [i, f = ''] = (s ?? fallback).split('.');
  if (!/^\d+$/.test(i!) || !/^\d{0,6}$/.test(f)) throw new Error(`bad amount "${s}"`);
  return BigInt(i!) * 1_000_000n + BigInt(f.padEnd(6, '0'));
}
const fmt = (u: bigint, a: AssetRef = ADA) => `${isAda(a) ? '' : '$'}${(Number(u) / 1e6).toFixed(2)}${isAda(a) ? ' ADA' : ''}`;

async function main() {
  const cmd = process.argv[2];
  const s = await liveSession();
  const ctx = () => s.ctx();
  const send = async (tx: string, label: string) => {
    const h = await s.submit(tx, label);
    console.log(`✓ ${label}: ${txLink(s.network, h)}`);
    return h;
  };
  const byRef = async (ref: string) => {
    const [hash, idx] = ref.split('#');
    const utxo = (await s.provider.fetchUTxOs(hash!, Number(idx ?? 0)))[0];
    if (!utxo?.output.plutusData) throw new Error(`${ref}: output not found or has no datum`);
    return utxo;
  };
  const loadVault = async (ref: string) => {
    const utxo = await byRef(ref);
    return { utxo, d: vaultDatumFromJson(deserializeDatum(utxo.output.plutusData!)) };
  };
  const loadPool = async (ref: string) => {
    const utxo = await byRef(ref);
    return { utxo, d: fundDatumFromJson(deserializeDatum(utxo.output.plutusData!)) };
  };
  const receiptFor = async (unit: string): Promise<UTxO> => {
    const r = (await s.provider.fetchAddressUTxOs(s.address)).find((u) => u.output.amount.some((a) => a.unit === unit));
    if (!r) throw new Error('this wallet does not hold the vault receipt NFT');
    return r;
  };
  const chosenAsset = (): AssetRef => {
    const a = arg('asset');
    if (a) {
      const [policy, name = ''] = a.split('.');
      return { policy: policy!, name };
    }
    const t = testDollar(s.address);
    return { policy: t.policy, name: t.name };
  };

  switch (cmd) {
    case 'address':
      console.log(`network: ${s.info.label}\nwallet:  ${s.address}\nbalance: ${fmt(await s.balance())}\nvault script: ${vaultScript(s.blueprint, s.info.id).address}`);
      break;

    case 'mint-dollars': {
      const r = await buildMintTestDollars(await ctx(), BigInt(arg('amount') ?? '1000'));
      await send(r.tx, `minted test dollars ${r.asset.policy}.${r.asset.name}`);
      break;
    }

    case 'create': {
      const dollars = has('dollars');
      const asset = dollars ? chosenAsset() : ADA;
      const c = await ctx();
      const vid = nextVaultId(c);
      const phrases = [...args('phrase'), ...args('helper')];
      const council = phrases.map((p, i) => guardianFromKey(vaultGuardianKey(p, vid, 0, i === 0 ? 8 : 6)));
      const r = await buildCreateVault(c, {
        asset,
        beneficiaryAddress: arg('beneficiary') ?? s.address,
        total: units(arg(dollars ? 'dollars' : 'ada'), '30'),
        tranche: units(arg('monthly'), '10'),
        startMs: BigInt(Date.now()),
        periodMs: BigInt(arg('period-ms') ?? MONTH_MS.toString()),
        mode: has('stream') ? 1 : 0,
        guardians: council,
        guardianThreshold: Number(arg('threshold') ?? Math.min(2, council.length)),
        stakePool: arg('pool'),
      });
      console.log(`vault id: ${r.vaultId}\nasset: ${isAda(asset) ? 'ADA' : `${asset.policy}.${asset.name}`}\nvault address: ${r.address}`);
      if (isAda(asset)) console.log(`auto-stake credential: ${r.rewardAddress}`);
      const h = await send(r.tx, 'vault created');
      console.log(`vault ref: ${h}#0`);
      break;
    }

    case 'status': {
      const { utxo, d } = await loadVault(process.argv[3]!);
      const now = BigInt(Date.now());
      const a = d.asset ?? ADA;
      console.log({
        vaultId: d.vaultId,
        asset: isAda(a) ? 'ADA' : `${a.policy}.${a.name}`,
        locked: fmt(amountOf(utxo, a), a),
        released: fmt(d.released, a),
        claimableNow: fmt(claimable(d, d.released, now), a),
        period: periodIndex(d, now),
        guardians: d.guardians.length,
        guardianThreshold: d.guardianThreshold,
        attesterThreshold: d.threshold,
      });
      break;
    }

    case 'claim': {
      const ref = process.argv[3]!;
      const { utxo, d } = await loadVault(ref);
      const c = await ctx();
      let atts: Attestation[] = [];
      if (d.threshold > 0) {
        const nym = arg('nym');
        if (!nym) throw new Error('--nym <monthly pseudonym hex> required (the app computes it with the Midnight proof)');
        const url = arg('attest') ?? 'http://localhost:8787';
        const res = await fetch(`${url}/attest?vaultRef=${encodeURIComponent(ref)}&period=${claimPeriod(c, d)}&nym=${nym}`);
        if (!res.ok) throw new Error(`attester: ${res.status} ${await res.text()}`);
        atts = ((await res.json()) as { attestations: Attestation[] }).attestations;
      }
      const r = await buildClaim(c, utxo, d, await receiptFor(d.receiptPolicy + d.vaultId), atts);
      await send(r.tx, `claimed ${fmt(r.amount, d.asset)} (period ${r.period})`);
      break;
    }

    case 'topup': {
      const { utxo, d } = await loadVault(process.argv[3]!);
      await send(await buildTopUp(await ctx(), utxo, d, units(arg('amount'), '5')), 'topped up');
      break;
    }

    case 'cancel': {
      const { utxo, d } = await loadVault(process.argv[3]!);
      const phrases = [...args('phrase'), ...args('helper')];
      if (phrases.length === 0) throw new Error('--phrase "<12 words>" required (plus --helper for each extra guardian)');
      const signers = phrases.map((p) => {
        const match = [8, 6, 4, 10].flatMap((h) => {
          const key = vaultGuardianKey(p, d.vaultId, 0, h);
          const index = d.guardians.findIndex((g) => g.root === toHex(key.publicKey.root));
          return index >= 0 ? [{ index, key }] : [];
        })[0];
        if (!match) throw new Error('a phrase does not belong to this vault’s council (rotated keys: use the app)');
        return match;
      });
      await send(await buildCouncilCancel(await ctx(), utxo, d, signers, arg('to') ?? s.address), 'council stopped the vault');
      break;
    }

    case 'compound': {
      const { utxo, d } = await loadVault(process.argv[3]!);
      const stake = stakeScript(s.blueprint, vaultScript(s.blueprint, s.info.id).hash, d.receiptPolicy, d.vaultId, s.info.id);
      const rewards = await s.chain.rewards(stake.rewardAddress);
      if (rewards === 0n) throw new Error('no staking rewards yet (they start ~2 epochs after delegation)');
      await send(await buildCompound(await ctx(), utxo, d, rewards), `compounded ${fmt(rewards)}`);
      break;
    }

    case 'delegate': {
      const { d } = await loadVault(process.argv[3]!);
      const pool = arg('pool') ?? (await s.chain.stakePool());
      await send(await buildDelegate(await ctx(), d, await receiptFor(d.receiptPolicy + d.vaultId), pool), `delegated to ${pool}`);
      break;
    }

    case 'pool-create': {
      const asset = has('dollars') ? chosenAsset() : ADA;
      const pkh = (await import('@meshsdk/core')).deserializeAddress(s.address).pubKeyHash;
      const tx = await buildCreateFund(
        await ctx(),
        { manager: pkh, asset, perPeriod: units(arg('per-month'), '10'), periodMs: BigInt(arg('period-ms') ?? MONTH_MS.toString()) },
        units(arg('amount'), '100'),
      );
      const h = await send(tx, 'donor pool created');
      console.log(`pool ref: ${h}#0`);
      break;
    }

    case 'pool-donate': {
      const { utxo, d } = await loadPool(process.argv[3]!);
      await send(await buildDonate(await ctx(), utxo, d, units(arg('amount'), '10')), 'donated');
      break;
    }

    case 'pool-enroll': {
      const { utxo, d } = await loadPool(process.argv[3]!);
      const v = await loadVault(arg('vault') ?? '');
      await send(await buildEnroll(await ctx(), utxo, d, v.d.vaultId), 'student vault enrolled');
      break;
    }

    case 'pool-drip': {
      const { utxo, d } = await loadPool(process.argv[3]!);
      const v = await loadVault(arg('vault') ?? '');
      const index = d.members.findIndex((m) => m.vaultId === v.d.vaultId);
      if (index < 0) throw new Error('that vault is not enrolled in this pool');
      const r = await buildDrip(await ctx(), utxo, d, index, v.utxo, v.d);
      await send(r.tx, `dripped ${fmt(r.amount, d.asset)}`);
      break;
    }

    default:
      console.log('commands: address | mint-dollars | create | status | claim | topup | cancel | compound | delegate | pool-create | pool-donate | pool-enroll | pool-drip');
      console.log('one-command live story: npm run demo:preprod');
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
