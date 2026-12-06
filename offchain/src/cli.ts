/**
 * Kawacha CLI for Cardano Preprod.
 *
 *   cp .env.example .env   # BLOCKFROST_PROJECT_ID, WALLET_MNEMONIC (TEST wallet only!)
 *   npm run cli -w offchain -- address
 *   npm run cli -w offchain -- create --beneficiary addr_test1... --ada 30 --monthly 10 \
 *        --phrase "<12 words>" [--helper "<12 words>"]... [--threshold 2] [--pool pool1...]
 *   npm run cli -w offchain -- status <vaultTxHash#index>
 *   npm run cli -w offchain -- claim <vaultTxHash#index> [--attest http://localhost:8787]
 *   npm run cli -w offchain -- topup <vaultTxHash#index> --ada 5
 *   npm run cli -w offchain -- cancel <vaultTxHash#index> --phrase "<12 words>" [--helper "<12 words>"] --to addr_test1...
 *   npm run cli -w offchain -- compound <vaultTxHash#index> --rewards-lovelace 1250000
 *   npm run cli -w offchain -- delegate <vaultTxHash#index> --pool pool1...
 *
 * Never commit a mnemonic. Use a throw-away Preprod wallet funded from the faucet.
 */
import { readFileSync, existsSync } from 'node:fs';
import { BlockfrostProvider, MeshWallet, deserializeDatum, type UTxO } from '@meshsdk/core';
import { guardianKey, toHex } from '@kawacha/pq';
import { formatAda, parseAda, MONTH_MS, claimable, periodIndex, type Attestation } from '@kawacha/core';
import { buildCreateVault, buildClaim, buildTopUp, buildCouncilCancel, buildCompound, buildDelegate, guardianFromKey, vaultDatumFromJson, vaultScript, type Ctx, type Blueprint } from './index.js';

function loadEnv() {
  const p = new URL('../../.env', import.meta.url);
  if (!existsSync(p)) return;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]!]) process.env[m[1]!] = m[2]!.replace(/^"|"$/g, '');
  }
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

function args(name: string): string[] {
  return process.argv.flatMap((a, i) => (a === `--${name}` && process.argv[i + 1] ? [process.argv[i + 1]!] : []));
}

async function main() {
  loadEnv();
  const cmd = process.argv[2];
  const key = process.env.BLOCKFROST_PROJECT_ID;
  const mnemonic = process.env.WALLET_MNEMONIC;
  if (!key || !mnemonic) throw new Error('set BLOCKFROST_PROJECT_ID and WALLET_MNEMONIC in .env (see .env.example)');
  const provider = new BlockfrostProvider(key);
  const wallet = new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider, key: { type: 'mnemonic', words: mnemonic.trim().split(/\s+/) } });
  await wallet.init();
  const blueprint: Blueprint = JSON.parse(readFileSync(new URL('../../contracts/cardano/plutus.json', import.meta.url), 'utf8'));
  const changeAddress = await wallet.getChangeAddress();
  const walletUtxos = await wallet.getUtxos();
  const collateral = (await wallet.getCollateral())[0] ?? walletUtxos.find((u) => u.output.amount.length === 1);
  if (!collateral) throw new Error('need an ADA-only UTxO (5 ADA) for collateral');
  const ctx: Ctx = { blueprint, network: 'preprod', fetcher: provider, evaluator: provider, walletUtxos, changeAddress, collateral: collateral as UTxO };
  const vault = vaultScript(blueprint, 0);

  const loadVault = async (ref: string) => {
    const [hash, idx] = ref.split('#');
    const utxo = (await provider.fetchUTxOs(hash!, Number(idx ?? 0)))[0];
    if (!utxo?.output.plutusData) throw new Error('vault UTxO not found (already spent?)');
    return { utxo, d: vaultDatumFromJson(deserializeDatum(utxo.output.plutusData)) };
  };
  const send = async (tx: string) => {
    const signed = await wallet.signTx(tx, true);
    const h = await wallet.submitTx(signed);
    console.log(`submitted: https://preprod.cexplorer.io/tx/${h}`);
  };

  switch (cmd) {
    case 'address':
      console.log(`wallet: ${changeAddress}\nvault script: ${vault.address}`);
      break;
    case 'create': {
      const phrases = [...args('phrase'), ...args('helper')];
      const council = phrases.map((p) => guardianFromKey(guardianKey(p, 0, 8)));
      const r = await buildCreateVault(ctx, {
        beneficiaryAddress: arg('beneficiary') ?? changeAddress,
        total: parseAda(arg('ada') ?? '30'),
        tranche: parseAda(arg('monthly') ?? '10'),
        startMs: BigInt(Date.now()),
        periodMs: BigInt(arg('period-ms') ?? MONTH_MS.toString()),
        mode: arg('stream') ? 1 : 0,
        guardians: council,
        guardianThreshold: Number(arg('threshold') ?? Math.min(2, council.length)),
        stakePool: arg('pool'),
      });
      console.log(`vault id: ${r.vaultId}\nreceipt policy: ${r.policyId}\nvault address: ${r.address}\nstaking (auto-stake): ${r.rewardAddress}`);
      await send(r.tx);
      break;
    }
    case 'status': {
      const { utxo, d } = await loadVault(process.argv[3]!);
      const now = BigInt(Date.now());
      console.log({ ...d, lockedAda: formatAda(BigInt(utxo.output.amount[0]!.quantity)), claimableNow: formatAda(claimable(d, d.released, now)), period: periodIndex(d, now) });
      break;
    }
    case 'claim': {
      const { utxo, d } = await loadVault(process.argv[3]!);
      const receipt = walletUtxos.find((u) => u.output.amount.some((a) => a.unit === d.receiptPolicy + d.vaultId));
      if (!receipt) throw new Error('this wallet does not hold the vault receipt NFT');
      let atts: Attestation[] = [];
      if (d.threshold > 0) {
        const url = arg('attest') ?? 'http://localhost:8787';
        const period = periodIndex(d, BigInt(Date.now()) - 60_000n);
        const nym = arg('nym');
        if (!nym) throw new Error('--nym <monthly pseudonym hex> required (the app computes it after the Midnight proof)');
        const res = await fetch(`${url}/attest?vaultRef=${encodeURIComponent(process.argv[3]!)}&period=${period}&nym=${nym}`);
        atts = ((await res.json()) as { attestations: Attestation[] }).attestations;
      }
      const r = await buildClaim(ctx, utxo, d, receipt, atts);
      console.log(`claiming ${formatAda(r.amount)} ADA for period ${r.period}`);
      await send(r.tx);
      break;
    }
    case 'topup': {
      const { utxo, d } = await loadVault(process.argv[3]!);
      await send(await buildTopUp(ctx, utxo, d, parseAda(arg('ada') ?? '5')));
      break;
    }
    case 'cancel': {
      const { utxo, d } = await loadVault(process.argv[3]!);
      const phrases = [...args('phrase'), ...args('helper')];
      if (phrases.length === 0) throw new Error('--phrase "<12 recovery words>" required (plus --helper for each extra guardian)');
      const signers = phrases.map((p) => {
        const key = guardianKey(p, 0, 8);
        const index = d.guardians.findIndex((g) => g.root === toHex(key.publicKey.root));
        if (index < 0) throw new Error('a phrase does not belong to this vault’s council');
        return { index, key };
      });
      await send(await buildCouncilCancel(ctx, utxo, d, signers, arg('to') ?? changeAddress));
      break;
    }
    case 'compound': {
      const { utxo, d } = await loadVault(process.argv[3]!);
      await send(await buildCompound(ctx, utxo, d, BigInt(arg('rewards-lovelace') ?? '0')));
      break;
    }
    case 'delegate': {
      const { d } = await loadVault(process.argv[3]!);
      const receipt = walletUtxos.find((u) => u.output.amount.some((a) => a.unit === d.receiptPolicy + d.vaultId));
      if (!receipt) throw new Error('this wallet does not hold the vault receipt NFT');
      await send(await buildDelegate(ctx, d, receipt, arg('pool') ?? ''));
      break;
    }
    default:
      console.log('commands: address | create | status | claim | topup | cancel | compound | delegate   (see header of offchain/src/cli.ts)');
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
