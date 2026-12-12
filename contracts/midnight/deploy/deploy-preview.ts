/**
 * Deploy the Kawacha eligibility contract to Midnight PREVIEW (ledger 9) and
 * run the real privacy story on it:
 *
 *   1. deploy          (issuer = a fresh secret, current term + income limit)
 *   2. issueCredential (the university adds one student's credential leaf)
 *   3. proveEligibility(period)  ← a REAL zero-knowledge proof, made by the
 *      proof server, from the STUDENT's private state: the vault id, holder
 *      key and monthly pseudonym never leave this machine
 *   4. logAccess       (the public privacy-access log)
 *
 * Writes docs/midnight-deployment.json with the contract address and tx ids.
 *
 * Run from contracts/midnight/deploy (it has its own package.json so the main
 * install stays light): `npm install && npm run deploy`. `npm run deploy`
 * first copies ../managed and ../src here (see copy-contract.mjs).
 *
 * Needs: contracts compiled WITH ZK keys (`compact compile +0.36.1 …`, no
 * --skip-zk), a proof server on http://127.0.0.1:6300
 * (`docker run -d -p 127.0.0.1:6300:6300 midnightntwrk/proof-server:9.0.2`).
 * Wallet: MIDNIGHT_SEED (hex) if set, otherwise a fresh one; tNIGHT comes from
 * the Preview faucet and DUST registration is automatic (Midnight testkit).
 *
 * Easiest: GitHub → Actions → "Midnight Preview deploy" → Run workflow.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PreviewTestEnvironment,
  StaticProofServerContainer,
  MidnightWalletProvider,
  initializeMidnightProviders,
  createDefaultTestLogger,
  FaucetClient,
  type syncWallet,
} from '@midnight-ntwrk/testkit-js';
import { unshieldedToken } from '@midnight-ntwrk/midnight-js-protocol/v9';
import { deployContract, findDeployedContract } from '@midnight-ntwrk/midnight-js-contracts';
import { CompiledContract } from '@midnight-ntwrk/compact-js';
import { Contract, ledger, pureCircuits, type Credential } from './managed/kawacha_eligibility/contract/index.js';
import { witnesses, type KawachaPrivateState } from './src/witnesses.js';
import { ContractState } from '@midnight-ntwrk/compact-runtime';

const here = dirname(fileURLToPath(import.meta.url));
const zkConfigPath = resolve(here, 'managed/kawacha_eligibility');
const outFile = resolve(here, '../../../docs/midnight-deployment.json');
const seedFile = resolve(here, '.preview-wallet-seed');

if (!existsSync(resolve(zkConfigPath, 'keys'))) {
  console.error('No ZK keys in managed/kawacha_eligibility/keys. Compile without --skip-zk first:\n  compact compile +0.36.1 src/kawacha_eligibility.compact managed/kawacha_eligibility');
  process.exit(1);
}

const random32 = () => crypto.getRandomValues(new Uint8Array(32));
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The real reason sits on `cause` (Midnight.js wraps provider errors). */
const errorChain = (e: unknown) => {
  let out = '';
  for (let c: unknown = e, i = 0; c && i < 8; c = (c as { cause?: unknown }).cause, i++) out += ` | ${String((c as Error)?.message ?? c)}`;
  return out;
};

/** DUST accrues gradually after registration: retry while the wallet is still short. */
async function withDust<T>(label: string, f: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await f();
    } catch (e) {
      const msg = errorChain(e);
      if (attempt >= 40 || !/InsufficientFunds|Insufficient Funds|could not balance|not enough/i.test(msg)) throw e;
      console.log(`  … ${label}: waiting for DUST (${attempt}/40):${msg.slice(0, 160)}`);
      await sleep(30_000);
    }
  }
}

/**
 * A fresh wallet has to scan the whole Preview chain before it can spend. The
 * testkit's own start() allows only 90 s for that and demands a zero-block gap,
 * which a busy public network often misses, so we sync here with a long,
 * configurable deadline, a small allowed gap and short progress lines.
 */
type FacadeState = Awaited<ReturnType<typeof syncWallet>>;
const SYNC_MS = Number(process.env.MIDNIGHT_SYNC_TIMEOUT_MS ?? 45 * 60_000);
const SYNC_GAP = BigInt(process.env.MIDNIGHT_SYNC_GAP ?? 50);
type Progress = { appliedIndex: bigint; highestRelevantWalletIndex: bigint; isConnected: boolean; isCompleteWithin(g?: bigint): boolean };
const show = (p: Progress) => `${p.appliedIndex}/${p.highestRelevantWalletIndex}${p.isConnected ? '' : ' (connecting)'}`;
const done = (p: Progress | undefined) => !!p && p.isConnected && p.isCompleteWithin(SYNC_GAP);

async function waitSynced(w: MidnightWalletProvider, label: string, until: (s: FacadeState) => boolean = () => true): Promise<FacadeState> {
  const started = Date.now();
  let lastLog = 0;
  return new Promise<FacadeState>((resolveSync, reject) => {
    const sub = w.wallet.state().subscribe({
      next: (s) => {
        const sh = s.shielded.progress as unknown as Progress;
        const un = s.unshielded.progress as unknown as Progress;
        const du = s.dust.progress as unknown as Progress;
        const settled = ((s as unknown as { protocol?: { _tag?: string } }).protocol?._tag ?? 'Settled') === 'Settled';
        const ok = done(sh) && done(un) && done(du) && settled && until(s);
        const now = Date.now();
        if (ok || now - lastLog > 20_000) {
          lastLog = now;
          console.log(`  [${label}] ${Math.round((now - started) / 1000)}s  shielded ${show(sh)} · unshielded ${show(un)} · dust ${show(du)}${ok ? '  ✓' : ''}`);
        }
        if (ok) { clearTimeout(timer); sub.unsubscribe(); resolveSync(s); }
        else if (now - started > SYNC_MS) { clearTimeout(timer); sub.unsubscribe(); reject(new Error(`${label}: not synced after ${SYNC_MS / 60_000} min`)); }
      },
      error: (e) => { clearTimeout(timer); reject(e); },
    });
    const timer = setTimeout(() => { sub.unsubscribe(); reject(new Error(`${label}: no wallet update for ${SYNC_MS / 60_000} min`)); }, SYNC_MS);
  });
}

async function startPatiently(w: MidnightWalletProvider, faucetUrl: string | undefined) {
  const NIGHT = unshieldedToken().raw;
  const night = (s: FacadeState) => s.unshielded.balances[NIGHT] ?? 0n;
  const address = w.unshieldedKeystore.getBech32Address().asString();
  console.log(`Starting wallet ${address} (sync deadline ${SYNC_MS / 60_000} min)…`);
  await w.wallet.start(w.seeds as never);
  let s = await waitSynced(w, 'sync');

  if (night(s) === 0n) {
    if (faucetUrl) {
      try {
        await new FaucetClient(faucetUrl, logger).requestTokens(address);
        console.log('  faucet: tNIGHT requested');
      } catch (e) {
        console.log(`  faucet request failed (${String((e as Error)?.message ?? e).slice(0, 120)}).`);
      }
    }
    console.log(`  Waiting for tNIGHT. If it does not arrive, send some from https://faucet.preview.midnight.network to:\n  ${address}`);
    s = await waitSynced(w, 'funds', (x) => night(x) > 0n);
  }
  console.log(`  tNIGHT balance: ${night(s)}`);

  // DUST is the fee token. A registration only counts once its DUST coin is
  // confirmed and spendable, so wait for a real available coin, not a projection.
  const hasDust = (x: FacadeState) => x.dust.availableCoins.length > 0 && x.dust.balance(new Date()) > 0n;
  if (!hasDust(s)) {
    const coins = s.unshielded.availableCoins.filter((c) => c.utxo.type === NIGHT && c.meta.registeredForDustGeneration === false);
    if (coins.length) {
      console.log(`  registering ${coins.length} NIGHT UTXO(s) for DUST…`);
      const recipe = await w.wallet.registerNightUtxosForDustGeneration(coins, w.unshieldedKeystore.getPublicKey(), (p) => w.unshieldedKeystore.signDataAsync(p));
      const txId = await w.wallet.submitTransaction(await w.wallet.finalizeRecipe(recipe));
      console.log(`  DUST registration tx: ${txId}`);
    }
    s = await waitSynced(w, 'dust', hasDust);
  }
  console.log(`  DUST balance: ${s.dust.balance(new Date())} in ${s.dust.availableCoins.length} coin(s) — wallet ready`);
}

const logger = createDefaultTestLogger();
const env = new PreviewTestEnvironment(logger);
const config = await env.start(new StaticProofServerContainer(Number(process.env.PROOF_SERVER_PORT ?? 6300)));

const seed = process.env.MIDNIGHT_SEED || (existsSync(seedFile) ? readFileSync(seedFile, 'utf8').trim() : hex(random32()));
if (!process.env.MIDNIGHT_SEED) writeFileSync(seedFile, seed); // reuse the funded wallet next time (git-ignored)
const wallet = await MidnightWalletProvider.build(logger, config, seed);
await startPatiently(wallet, config.faucet);

type PCK = 'issueCredential' | 'setTerm' | 'logAccess' | 'proveEligibility';
const providers = initializeMidnightProviders<PCK, KawachaPrivateState>(wallet, config, {
  privateStateStoreName: 'kawacha-eligibility-private-state',
  zkConfigPath,
});

const compiledContract = CompiledContract.make('kawacha_eligibility', Contract<KawachaPrivateState>).pipe(
  CompiledContract.withWitnesses(witnesses as never),
  CompiledContract.withCompiledFileAssets(zkConfigPath),
);

const TERM = 202601n;
const issuerSecret = random32();
const studentSecret = random32();
const vaultId = random32(); // stands in for the Cardano vault id; stays private
const credential: Credential = { term: TERM, incomeBand: 2n, institution: random32(), salt: random32() };
const holder = pureCircuits.holderKey(studentSecret);
const leaf = pureCircuits.credentialLeaf(holder, credential);

const steps: { step: string; txId?: string; note?: string }[] = [];
const save = (contractAddress: string) => {
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(
    outFile,
    JSON.stringify(
      { network: 'midnight-preview', ledger: 9, contract: 'kawacha_eligibility', contractAddress, deployedAt: new Date().toISOString(), steps },
      null,
      2,
    ) + '\n',
  );
};

console.log('1/4 Deploying the eligibility contract…');
type Deployed = {
  deployTxData: { public: { txId: string; contractAddress: string } };
  callTx: unknown;
};
const deployed = (await withDust('deploy', () =>
  deployContract(providers as never, {
    compiledContract,
    privateStateId: 'issuer',
    initialPrivateState: { secretKey: issuerSecret },
    args: [TERM, 3n],
  } as never),
)) as unknown as Deployed;
const contractAddress = deployed.deployTxData.public.contractAddress;
steps.push({ step: 'deploy', txId: deployed.deployTxData.public.txId });
save(contractAddress);
console.log(`   contract: ${contractAddress}`);

console.log('2/4 Issuer adds the student credential leaf…');
const issuerCalls = deployed.callTx as unknown as Record<PCK, (...a: unknown[]) => Promise<{ public: { txId: string } }>>;
const issued = await withDust('issueCredential', () => issuerCalls.issueCredential(leaf));
steps.push({ step: 'issueCredential', txId: issued.public.txId, note: 'only a hash of the credential is public' });
save(contractAddress);

console.log('3/4 Student proves eligibility privately (zero-knowledge proof)…');
const asStudent = await findDeployedContract(providers as never, {
  compiledContract,
  contractAddress,
  privateStateId: 'student',
  initialPrivateState: { secretKey: studentSecret, credential, vaultId },
} as never);
const studentCalls = (asStudent as unknown as { callTx: Record<PCK, (...a: unknown[]) => Promise<{ public: { txId: string } }>> }).callTx;
const PERIOD = 4n;
const proved = await withDust('proveEligibility', () => studentCalls.proveEligibility(PERIOD));
steps.push({ step: 'proveEligibility', txId: proved.public.txId, note: 'vault id, holder and pseudonym stayed private; one record hash disclosed' });
save(contractAddress);

console.log('4/4 Issuer writes the public access-log entry…');
const logged = await withDust('logAccess', () => issuerCalls.logAccess(holder, 1n));
steps.push({ step: 'logAccess', txId: logged.public.txId });
save(contractAddress);

// Read the public ledger back and check the proof's record is there.
const read = await providers.publicDataProvider.queryContractState(contractAddress);
if (read) {
  const l = ledger((read.contractState.deserialize({ v9: ContractState } as never) as { data: unknown }).data as never);
  const tag = pureCircuits.beneficiaryTag(holder, vaultId);
  const record = pureCircuits.eligibilityRecord(tag, PERIOD, pureCircuits.monthlyPseudonym(studentSecret, tag, PERIOD));
  const ok = l.eligibility.member(record);
  steps.push({ step: 'verify', note: `proofsAccepted=${l.proofsAccepted}, accessCount=${l.accessCount}, record found on-chain: ${ok}` });
  save(contractAddress);
  console.log(`   on-chain check: proofsAccepted=${l.proofsAccepted}, record found=${ok}`);
}

console.log(`\nDone. Contract ${contractAddress}\nWritten to docs/midnight-deployment.json`);
console.log(`Issuer/student secrets were random for this run and are not stored (student secret ${hex(studentSecret).slice(0, 8)}…).`);
await wallet.stop();
await env.shutdown();
process.exit(0);
