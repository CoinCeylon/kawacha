/**
 * ONE COMMAND, the whole Kawacha story on real Cardano Preprod:
 *
 *   npm run demo:preprod                  both halves, fresh log
 *   npm run demo:preprod -- --part ada    the ADA vault story only (8 steps)
 *   npm run demo:preprod -- --part dollars   the dollar vault + pool story (8 steps), APPENDED to the log
 *   (pnpm: pnpm demo:preprod --part dollars)
 *
 * Needs .env: WALLET_MNEMONIC=<TEST wallet>; nothing else (chain data from
 * Koios, no API key). Runs runAllFlows() — the exact script the emulator test
 * runs in CI. Every confirmed step is saved at once to docs/deployments.json
 * and docs/DEPLOYMENTS.md (with cexplorer links), so a dropped connection
 * never loses proof that is already on chain.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { liveSession } from './live.js';
import { runAllFlows, type FlowPart, type FlowStep } from './flows.js';
import { vaultScript, fundScript, drawScript } from './blueprint.js';
import { NETWORKS, txLink, addressLink } from './network.js';

interface LoggedStep extends FlowStep {
  part: FlowPart;
  at: string;
}

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const partArg = (arg('part') ?? 'all').toLowerCase();
if (!['all', 'ada', 'dollars'].includes(partArg)) {
  console.error('--part must be ada, dollars or all');
  process.exit(1);
}
const parts: FlowPart[] = partArg === 'all' ? ['ada', 'dollars'] : [partArg as FlowPart];

const docs = new URL('../../docs/', import.meta.url);
const jsonFile = new URL('deployments.json', docs);
const mdFile = new URL('DEPLOYMENTS.md', docs);
mkdirSync(docs, { recursive: true });

const s = await liveSession();
const ada = (l: bigint) => (Number(l) / 1e6).toFixed(2);
const before = await s.balance();
console.log(`Kawacha live demo on ${s.info.label} — part: ${partArg}\nwallet ${s.address}\nbalance ${ada(before)} ADA`);
const need = parts.includes('ada') ? 400_000_000n : 50_000_000n;
if (before < need) {
  console.error(`Need at least ~${ada(need)} test ADA. Get it free: https://docs.cardano.org/cardano-testnets/tools/faucet`);
  process.exit(1);
}

// A full run starts a fresh log; a single part keeps the other part's steps.
let log: LoggedStep[] = [];
if (partArg !== 'all' && existsSync(jsonFile)) {
  log = (JSON.parse(readFileSync(jsonFile, 'utf8')) as { steps: LoggedStep[] }).steps.filter((x) => !parts.includes(x.part));
}

const id = NETWORKS[s.network].id;
const render = () => {
  const ordered = [...log.filter((x) => x.part === 'ada'), ...log.filter((x) => x.part === 'dollars')];
  const md = [
    `# Live deployment — ${s.info.label}`,
    '',
    `Written by \`npm run demo:preprod\` after every confirmed transaction (last update ${new Date().toISOString()}).`,
    `The same script (\`offchain/src/flows.ts\`) runs on the local Plutus emulator in every CI run.`,
    '',
    '| # | Part | Step | Transaction |',
    '|---|------|------|-------------|',
    ...ordered.map(
      (x, i) =>
        `| ${i + 1} | ${x.part === 'ada' ? 'ADA vault' : 'Dollar vault + pool'} | ${x.label} | ${
          x.hash ? `[${x.hash.slice(0, 12)}…](${txLink(s.network, x.hash)})` : `skipped — ${x.skipped}`
        } |`,
    ),
    '',
    '## Scripts',
    '',
    `- vault (spend): \`${vaultScript(s.blueprint, id).hash}\` · [address](${addressLink(s.network, vaultScript(s.blueprint, id).address)})`,
    `- donor pool (spend): \`${fundScript(s.blueprint, id).hash}\` · [address](${addressLink(s.network, fundScript(s.blueprint, id).address)})`,
    `- fair draw (spend): \`${drawScript(s.blueprint, id).hash}\``,
    `- demo wallet: [${s.address.slice(0, 20)}…](${addressLink(s.network, s.address)})`,
    '',
  ].join('\n');
  writeFileSync(jsonFile, JSON.stringify({ network: s.network, steps: log }, null, 2) + '\n');
  writeFileSync(mdFile, md);
  return md;
};

for (const part of parts) {
  // A "month" lasts 5 minutes: vaults must still hold unvested money when the council acts.
  await runAllFlows(s.chain, {
    periodMs: 300_000n,
    parts: [part],
    onStep: (step) => {
      log.push({ ...step, part, at: new Date().toISOString() });
      render();
    },
  });
}
const md = render();
console.log(`\n${md}\nspent this run: ${ada(before - (await s.balance()))} test ADA\nwritten to docs/DEPLOYMENTS.md and docs/deployments.json`);
