/**
 * Live mode engine: the SAME transaction builders that confirmed 15 real
 * transactions on Cardano Preprod (offchain/src/vault.ts), driven from the
 * browser with a CIP-30 wallet (Lace, Eternl, …).
 *
 * Two backends:
 *  - "preprod":  your wallet + Koios (no API key) → real Cardano Preprod.
 *  - "sandbox":  a local Cardano emulator in this tab, with every Plutus
 *                script run by the Scalus VM. No wallet, no network: for
 *                judges and offline demos.
 */
import { BrowserWallet, MeshWallet, deserializeAddress, deserializeDatum, resolveTxHash, type UTxO } from '@meshsdk/core';
import { newRecoveryPhrase, vaultGuardianKey, toHex } from '@kawacha/pq';
import { claimable } from '@kawacha/core';
import {
  ADA,
  Emulator,
  amountOf,
  buildClaim,
  buildCouncilCancel,
  buildCreateVault,
  buildMintTestDollars,
  buildTopUp,
  errorText,
  guardianFromKey,
  isAda,
  makeProvider,
  nextVaultId,
  testDollar,
  txLink,
  vaultDatumFromJson,
  vaultScript,
  type AssetRef,
  type Blueprint,
  type Ctx,
  type VaultDatum,
} from '@kawacha/offchain/browser';
import plutus from '../../../contracts/cardano/plutus.json';

const bp = plutus as unknown as Blueprint;
const VAULT_HASH = vaultScript(bp, 0).hash;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const lovelace = (u: UTxO) => BigInt(u.output.amount.find((a) => a.unit === 'lovelace')?.quantity ?? '0');
const adaOnly = (u: UTxO) => u.output.amount.length === 1 && u.output.amount[0]!.unit === 'lovelace';

export type Backend = 'preprod' | 'sandbox';

export interface WalletInfo {
  id: string;
  name: string;
  icon: string;
}

export function installedWallets(): WalletInfo[] {
  try {
    return BrowserWallet.getInstalledWallets().map((w) => ({ id: w.id, name: w.name, icon: w.icon }));
  } catch {
    return [];
  }
}

export interface Balances {
  ada: bigint;
  dollars: bigint;
}

export interface LiveVault {
  ref: string; // tx hash holding the vault output now
  utxo: UTxO;
  d: VaultDatum;
}

export interface VaultView {
  asset: 'ada' | 'usd';
  locked: bigint;
  total: bigint;
  released: bigint;
  claimableNow: bigint;
  nextReleaseMs: bigint | null;
  guardians: number;
  threshold: number;
}

export interface Engine {
  backend: Backend;
  walletName: string;
  address: string;
  dollar: AssetRef;
  balances(): Promise<Balances>;
  hasCollateral(): Promise<boolean>;
  explorer(hash: string): string | null;
  mintDollars(dollars: bigint, onStatus: (s: string) => void): Promise<string>;
  createVault(
    p: { asset: 'ada' | 'usd'; total: bigint; monthly: bigint; periodMs: bigint; helpers: number },
    onStatus: (s: string) => void,
  ): Promise<{ vault: LiveVault; phrases: string[] }>;
  loadVault(ref: string): Promise<LiveVault>;
  view(v: LiveVault): VaultView;
  claim(v: LiveVault, onStatus: (s: string) => void): Promise<{ hash: string; amount: bigint; vault: LiveVault | null }>;
  topUp(v: LiveVault, amount: bigint, onStatus: (s: string) => void): Promise<{ hash: string; vault: LiveVault }>;
  stop(v: LiveVault, phrases: string[], onStatus: (s: string) => void): Promise<string>;
}

interface Chain {
  ctx(): Promise<Ctx>;
  submit(unsigned: string, onStatus: (s: string) => void): Promise<string>;
  outputsOf(hash: string): Promise<UTxO[]>;
  pool(): Promise<string | undefined>;
}

// ---------------------------------------------------------------------------

export async function connectPreprod(walletId: string): Promise<Engine> {
  const wallet = await BrowserWallet.enable(walletId);
  const networkId = await wallet.getNetworkId();
  if (networkId !== 0) throw new Error('Your wallet is on Mainnet. Switch it to the Preprod test network and connect again.');
  const address = await wallet.getChangeAddress();
  const prov = makeProvider('preprod', {}, (m) => console.info(m));
  const raw = prov.raw;

  let params: Ctx['params'];
  try {
    params = await raw.fetchProtocolParameters(Number.NaN);
    await (raw as { fetchCostModels?: () => Promise<unknown> }).fetchCostModels?.();
  } catch (e) {
    throw new Error(`Could not reach Cardano Preprod (Koios): ${errorText(e).slice(0, 120)}`);
  }

  const collateral = async (): Promise<UTxO | undefined> => {
    const fromWallet = await wallet.getCollateral().catch(() => [] as UTxO[]);
    if (fromWallet[0]) return fromWallet[0];
    const us = await wallet.getUtxos();
    return us.find((u) => adaOnly(u) && lovelace(u) >= 5_000_000n && lovelace(u) <= 50_000_000n);
  };

  const chain: Chain = {
    async ctx() {
      const col = await collateral();
      if (!col) throw new Error('NO_COLLATERAL');
      const utxos = (await wallet.getUtxos()).filter((u) => !(u.input.txHash === col.input.txHash && u.input.outputIndex === col.input.outputIndex));
      utxos.sort((a, b) => (lovelace(b) > lovelace(a) ? 1 : -1));
      prov.remember([...utxos, col]);
      return { blueprint: bp, network: 'preprod', fetcher: prov.fetcher, evaluator: prov.evaluator, walletUtxos: utxos, changeAddress: address, collateral: col, params };
    },
    async submit(unsigned, onStatus) {
      onStatus('✍️ Please approve the transaction in your wallet…');
      const signed = await wallet.signTx(unsigned, true);
      const hash = resolveTxHash(signed);
      onStatus('📡 Sending to Cardano Preprod…');
      try {
        await prov.submitter.submitTx(signed);
      } catch (e) {
        // A lost reply is not a lost transaction: check before failing.
        if (!(await landed(hash, 6))) throw new Error(`The network refused it: ${errorText(e).slice(0, 300)}`);
      }
      onStatus('⏳ Waiting for a Cardano block (usually 20–60 seconds)…');
      if (!(await landed(hash, 60))) throw new Error(`Not confirmed after 5 minutes. Check ${txLink('preprod', hash)}`);
      // let the wallet and Koios see the new outputs
      for (let i = 0; i < 20; i++) {
        const mine = await wallet.getUtxos().catch(() => [] as UTxO[]);
        if (mine.some((u) => u.input.txHash === hash)) break;
        await sleep(3000);
      }
      return hash;
    },
    outputsOf: async (h) => {
      const us = await raw.fetchUTxOs(h);
      prov.remember(us);
      return us;
    },
    pool: async () => prov.firstPool().catch(() => undefined),
  };
  async function landed(hash: string, tries: number) {
    for (let i = 0; i < tries; i++) {
      try {
        if ((await raw.fetchUTxOs(hash)).length > 0) return true;
      } catch {
        /* not yet */
      }
      await sleep(5000);
    }
    return false;
  }

  const balances = async (): Promise<Balances> => {
    const us = await wallet.getUtxos();
    const t = testDollar(address);
    return {
      ada: us.reduce((s, u) => s + lovelace(u), 0n),
      dollars: us.reduce((s, u) => s + amountOf(u, t), 0n),
    };
  };
  return makeEngine('preprod', walletId, address, chain, balances, async () => !!(await collateral()));
}

// ---------------------------------------------------------------------------

export async function connectSandbox(): Promise<Engine> {
  const em = new Emulator();
  const w = new MeshWallet({ networkId: 0, key: { type: 'mnemonic', words: MeshWallet.brew() as string[] } });
  await w.init();
  const address = await w.getChangeAddress();
  const col = em.fund(address, [{ unit: 'lovelace', quantity: '5000000' }]);
  em.fund(address, [{ unit: 'lovelace', quantity: '10000000000' }]);
  const chain: Chain = {
    async ctx() {
      return {
        blueprint: bp,
        network: 'preprod',
        fetcher: em.fetcher,
        evaluator: em.evaluator,
        walletUtxos: em.utxosAt(address).filter((u) => u.input.txHash !== col.input.txHash),
        changeAddress: address,
        collateral: col,
      };
    },
    async submit(unsigned, onStatus) {
      onStatus('⚙️ Running the Plutus scripts in this tab (Scalus VM)…');
      return em.submit(unsigned, 'sandbox');
    },
    outputsOf: async (h) => em.utxosAll().filter((u) => u.input.txHash === h),
    pool: async () => 'pool1z5uqdk7dzdxaae5633fqfcu2eqzy3a3rgtuvy087fdld7yws0xt',
  };
  const balances = async (): Promise<Balances> => {
    const us = em.utxosAt(address);
    const t = testDollar(address);
    return { ada: us.reduce((s, u) => s + lovelace(u), 0n), dollars: us.reduce((s, u) => s + amountOf(u, t), 0n) };
  };
  return makeEngine('sandbox', 'In-browser sandbox', address, chain, balances, async () => true);
}

// ---------------------------------------------------------------------------

function makeEngine(
  backend: Backend,
  walletName: string,
  address: string,
  chain: Chain,
  balances: () => Promise<Balances>,
  hasCollateral: () => Promise<boolean>,
): Engine {
  const t = testDollar(address);
  const dollar: AssetRef = { policy: t.policy, name: t.name };

  const vaultIn = async (hash: string): Promise<LiveVault> => {
    for (let i = 0; i < 6; i++) {
      const outs = await chain.outputsOf(hash).catch(() => [] as UTxO[]);
      const utxo = outs.find((u) => u.output.plutusData && deserializeAddress(u.output.address).scriptHash === VAULT_HASH);
      if (utxo) return { ref: hash, utxo, d: vaultDatumFromJson(deserializeDatum(utxo.output.plutusData!)) };
      if (backend === 'sandbox') break;
      await sleep(3000);
    }
    throw new Error('No Kawacha vault output in that transaction (or it was already spent).');
  };

  const receiptOf = async (d: VaultDatum): Promise<UTxO> => {
    const c = await chain.ctx();
    const r = c.walletUtxos.find((u) => u.output.amount.some((a) => a.unit === d.receiptPolicy + d.vaultId));
    if (!r) throw new Error('This wallet does not hold the vault’s receipt, so it cannot claim.');
    return r;
  };

  return {
    backend,
    walletName,
    address,
    dollar,
    balances,
    hasCollateral,
    explorer: (h) => (backend === 'preprod' ? txLink('preprod', h) : null),

    async mintDollars(n, onStatus) {
      onStatus('🧱 Building the transaction…');
      const r = await buildMintTestDollars(await chain.ctx(), n);
      return chain.submit(r.tx, onStatus);
    },

    async createVault(p, onStatus) {
      onStatus('🔐 Making quantum-safe keys (a few seconds)…');
      await sleep(30);
      const c = await chain.ctx();
      const vid = nextVaultId(c);
      const phrases = Array.from({ length: 1 + p.helpers }, () => newRecoveryPhrase());
      const keys = phrases.map((ph, i) => vaultGuardianKey(ph, vid, 0, i === 0 ? 8 : 6));
      onStatus('🧱 Building the transaction…');
      const asset = p.asset === 'usd' ? dollar : ADA;
      const r = await buildCreateVault(c, {
        asset,
        beneficiaryAddress: address,
        total: p.total,
        tranche: p.monthly,
        startMs: BigInt(Date.now()) - 120_000n, // first month claimable right away
        periodMs: p.periodMs,
        mode: 0,
        guardians: keys.map(guardianFromKey),
        guardianThreshold: p.helpers > 0 ? 2 : 1,
        stakePool: isAda(asset) ? await chain.pool() : undefined,
      });
      const hash = await chain.submit(r.tx, onStatus);
      return { vault: await vaultIn(hash), phrases };
    },

    loadVault: (ref) => vaultIn(ref.trim().split('#')[0]!),

    view(v) {
      const now = BigInt(Date.now());
      // the chain sees "now" as the validity lower bound (~60 s earlier)
      const ready = claimable(v.d, v.d.released, now - 61_000n);
      const periodsDone = (now - v.d.startMs) / v.d.periodMs + 1n;
      const next = v.d.startMs + periodsDone * v.d.periodMs;
      const asset = v.d.asset && !isAda(v.d.asset) ? 'usd' : 'ada';
      return {
        asset,
        locked: amountOf(v.utxo, v.d.asset ?? ADA),
        total: v.d.total,
        released: v.d.released,
        claimableNow: ready,
        nextReleaseMs: v.d.released >= v.d.total ? null : next + 61_000n,
        guardians: v.d.guardians.length,
        threshold: v.d.guardianThreshold,
      };
    },

    async claim(v, onStatus) {
      onStatus('🧱 Building the transaction…');
      const r = await buildClaim(await chain.ctx(), v.utxo, v.d, await receiptOf(v.d), []);
      const hash = await chain.submit(r.tx, onStatus);
      let next: LiveVault | null = null;
      try {
        next = await vaultIn(hash);
      } catch {
        next = null; // fully paid out: the vault closed
      }
      return { hash, amount: r.amount, vault: next };
    },

    async topUp(v, amount, onStatus) {
      onStatus('🧱 Building the transaction…');
      const hash = await chain.submit(await buildTopUp(await chain.ctx(), v.utxo, v.d, amount), onStatus);
      return { hash, vault: await vaultIn(hash) };
    },

    async stop(v, phrases, onStatus) {
      onStatus('🔐 Checking the helpers’ words…');
      const signers = phrases
        .map((ph) => ph.trim().toLowerCase().replace(/\s+/g, ' '))
        .filter(Boolean)
        .map((ph) => {
          for (const h of [8, 6]) {
            const key = vaultGuardianKey(ph, v.d.vaultId, 0, h);
            const index = v.d.guardians.findIndex((g) => g.root === toHex(key.publicKey.root));
            if (index >= 0) return { index, key };
          }
          throw new Error('One set of words does not belong to this vault’s council.');
        });
      if (signers.length < v.d.guardianThreshold) throw new Error(`${v.d.guardianThreshold} people must agree; you gave ${signers.length}.`);
      onStatus('🧱 Building the transaction (verifying quantum-safe signatures)…');
      const tx = await buildCouncilCancel(await chain.ctx(), v.utxo, v.d, signers, address);
      return chain.submit(tx, onStatus);
    },
  };
}
