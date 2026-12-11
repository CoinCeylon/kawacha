import { useEffect, useState } from 'react';
import { formatAda } from '@kawacha/core';
import { Card } from './ui';
import { loadEngine } from '../live/load';
import type { Engine, LiveVault, VaultView, WalletInfo, Balances } from '../live/engine';

type EngineMod = Awaited<ReturnType<typeof loadEngine>>;

interface LogLine {
  text: string;
  hash?: string;
  link?: string | null;
  error?: boolean;
}

const MINUTE = 60_000n;
const DAY = 86_400_000n;

function parseAmount(s: string): bigint {
  const [i, f = ''] = s.trim().split('.');
  if (!/^\d+$/.test(i ?? '') || !/^\d{0,6}$/.test(f)) throw new Error(`"${s}" is not an amount`);
  return BigInt(i!) * 1_000_000n + BigInt(f.padEnd(6, '0'));
}
const money = (u: bigint, kind: 'ada' | 'usd') => (kind === 'usd' ? `$${formatAda(u)}` : `${formatAda(u)} ADA`);
const short = (s: string) => `${s.slice(0, 14)}…${s.slice(-6)}`;

const SAVED_KEY = 'kawacha-live-vaults';
function savedRefs(): string[] {
  try {
    return JSON.parse(localStorage.getItem(SAVED_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
}
function saveRef(ref: string, replaces?: string) {
  try {
    const list = savedRefs().filter((r) => r !== replaces && r !== ref);
    localStorage.setItem(SAVED_KEY, JSON.stringify([ref, ...list].slice(0, 10)));
  } catch {
    /* storage unavailable: fine */
  }
}

export function LiveMode() {
  const [mod, setMod] = useState<EngineMod | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [engine, setEngine] = useState<Engine | null>(null);
  const [wallets, setWallets] = useState<WalletInfo[]>([]);
  const [busy, setBusy] = useState('');
  const [log, setLog] = useState<LogLine[]>([]);
  const [bal, setBal] = useState<Balances | null>(null);
  const [collateralOk, setCollateralOk] = useState(true);
  const [vault, setVault] = useState<LiveVault | null>(null);
  const [view, setView] = useState<VaultView | null>(null);
  const [phrases, setPhrases] = useState<string[]>([]);

  useEffect(() => {
    loadEngine()
      .then((m) => {
        setMod(m);
        setWallets(m.installedWallets());
      })
      .catch((e) => setLoadErr(String(e?.message ?? e)));
  }, []);

  const say = (l: LogLine) => setLog((x) => [l, ...x].slice(0, 30));

  async function refresh(e: Engine | null = engine, v: LiveVault | null = vault) {
    if (!e) return;
    setBal(await e.balances().catch(() => null));
    setCollateralOk(await e.hasCollateral().catch(() => false));
    if (v) setView(e.view(v));
  }

  // tick the "ready now" view every 10 s
  useEffect(() => {
    if (!engine || !vault) return;
    const id = setInterval(() => setView(engine.view(vault)), 10_000);
    return () => clearInterval(id);
  }, [engine, vault]);

  async function run<T>(label: string, f: (onStatus: (s: string) => void) => Promise<T>): Promise<T | undefined> {
    setBusy('Starting…');
    try {
      return await f(setBusy);
    } catch (e) {
      const msg = String((e as Error)?.message ?? e);
      say({
        text:
          msg === 'NO_COLLATERAL'
            ? `${label}: your wallet needs a collateral (5 ADA). In Lace: Settings → Collateral → Set collateral.`
            : `${label}: ${msg}`,
        error: true,
      });
      return undefined;
    } finally {
      setBusy('');
    }
  }

  async function connect(kind: 'preprod' | 'sandbox', walletId?: string) {
    if (!mod) return;
    const e = await run('Connect', async (st) => {
      st(kind === 'sandbox' ? 'Starting a local Cardano in this tab…' : 'Asking your wallet…');
      return kind === 'sandbox' ? mod.connectSandbox() : mod.connectPreprod(walletId!);
    });
    if (!e) return;
    setEngine(e);
    say({ text: `Connected: ${e.walletName} · ${short(e.address)}` });
    const last = e.backend === 'preprod' ? savedRefs()[0] : undefined;
    if (last) {
      const v = await e.loadVault(last).catch(() => null);
      if (v) {
        setVault(v);
        setView(e.view(v));
      }
    }
    await refresh(e, null);
  }

  const done = (text: string, hash: string) => say({ text, hash, link: engine?.explorer(hash) });

  if (loadErr) return <Card><h2>Live mode could not load</h2><p>{loadErr}</p></Card>;

  return (
    <div className="stack live">
      <h1>🔗 Real Cardano (Preprod test network)</h1>
      <p className="lead">
        The same smart contracts and transaction code that already ran on Cardano Preprod. Test ADA only: it has no money value.
      </p>

      {busy && <div className="live-busy" role="status">⏳ {busy}</div>}

      {!engine && (
        <Card>
          <h2>1 · Connect</h2>
          {!mod && <p>Loading the Cardano engine…</p>}
          {mod && (
            <>
              {wallets.length > 0 ? (
                <div className="live-wallets">
                  {wallets.map((w) => (
                    <button key={w.id} onClick={() => connect('preprod', w.id)} disabled={!!busy}>
                      <img src={w.icon} alt="" width={24} height={24} /> {w.name}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="muted">
                  No Cardano wallet found. Install <a href="https://www.lace.io" target="_blank" rel="noreferrer">Lace</a>, switch it to <b>Preprod</b>, and get test ADA from the{' '}
                  <a href="https://docs.cardano.org/cardano-testnets/tools/faucet" target="_blank" rel="noreferrer">faucet</a>.
                </p>
              )}
              <p className="muted">No wallet at hand? Try everything in a private Cardano sandbox that runs inside this tab:</p>
              <button className="ghost" onClick={() => connect('sandbox')} disabled={!!busy}>🧪 Use the in-browser sandbox</button>
            </>
          )}
        </Card>
      )}

      {engine && (
        <Card>
          <h2>{engine.backend === 'preprod' ? '✅ Wallet connected' : '🧪 Sandbox running'}</h2>
          <p>
            <b>{engine.walletName}</b> · <code>{short(engine.address)}</code>
          </p>
          {bal && (
            <p>
              {money(bal.ada, 'ada')} · {money(bal.dollars, 'usd')} test dollars
            </p>
          )}
          {!collateralOk && (
            <p className="warn">
              ⚠️ Smart-contract transactions need a <b>collateral</b> of 5 ADA. In Lace: Settings → Collateral → Set collateral, then press Refresh.
            </p>
          )}
          <div className="row">
            <button className="ghost" onClick={() => refresh()} disabled={!!busy}>↻ Refresh</button>
            <button
              className="ghost"
              disabled={!!busy}
              onClick={async () => {
                const h = await run('Get test dollars', (st) => engine.mintDollars(1_000n, st));
                if (h) {
                  done('Minted $1,000 test dollars', h);
                  await refresh();
                }
              }}
            >
              💵 Get $1,000 test dollars
            </button>
          </div>
        </Card>
      )}

      {engine && !vault && <CreateVault engine={engine} busy={!!busy} run={run} onCreated={async (v, ph) => {
        setVault(v);
        setPhrases(ph);
        setView(engine.view(v));
        if (engine.backend === 'preprod') saveRef(v.ref);
        done('Vault created', v.ref);
        await refresh(engine, v);
      }} />}

      {engine && !vault && <LoadVault engine={engine} busy={!!busy} run={run} onLoaded={(v) => { setVault(v); setView(engine.view(v)); }} />}

      {engine && vault && view && (
        <VaultPanel
          engine={engine}
          vault={vault}
          view={view}
          phrases={phrases}
          busy={!!busy}
          run={run}
          onTx={async (text, hash, next) => {
            done(text, hash);
            if (next) {
              if (engine.backend === 'preprod') saveRef(next.ref, vault.ref);
              setVault(next);
              setView(engine.view(next));
            } else {
              setVault(null);
              setView(null);
            }
            await refresh(engine, next);
          }}
          onClose={() => { setVault(null); setView(null); }}
        />
      )}

      {log.length > 0 && (
        <Card>
          <h2>Activity</h2>
          <ul className="live-log">
            {log.map((l, i) => (
              <li key={i} className={l.error ? 'err' : ''}>
                {l.error ? '❌ ' : '✅ '}
                {l.text}{' '}
                {l.hash && (l.link ? <a href={l.link} target="_blank" rel="noreferrer">open in explorer ↗</a> : <code>{l.hash.slice(0, 12)}…</code>)}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

type Run = <T>(label: string, f: (onStatus: (s: string) => void) => Promise<T>) => Promise<T | undefined>;

function CreateVault(props: { engine: Engine; busy: boolean; run: Run; onCreated: (v: LiveVault, phrases: string[]) => void }) {
  const [asset, setAsset] = useState<'usd' | 'ada'>('usd');
  const [total, setTotal] = useState('300');
  const [monthly, setMonthly] = useState('100');
  const [fast, setFast] = useState(true);
  const [helpers, setHelpers] = useState(2);
  return (
    <Card>
      <h2>2 · Lock savings in a vault</h2>
      <div className="keep-grid">
        {(['usd', 'ada'] as const).map((k) => (
          <button key={k} className={asset === k ? 'keep on' : 'keep'} onClick={() => setAsset(k)} aria-pressed={asset === k}>
            <b>{k === 'usd' ? '💵 Steady dollars' : '🌱 Growing ADA'}</b>
            <span>{k === 'usd' ? 'Test dollars (USDM on mainnet). Press "Get test dollars" first.' : 'Auto-staked; rewards can only flow back into this vault.'}</span>
          </button>
        ))}
      </div>
      <div className="live-form">
        <label className="field"><span>Total ({asset === 'usd' ? '$' : 'ADA'})</span><input inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} /></label>
        <label className="field"><span>Each month ({asset === 'usd' ? '$' : 'ADA'})</span><input inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} /></label>
        <label className="field"><span>Trusted helpers</span>
          <select value={helpers} onChange={(e) => setHelpers(Number(e.target.value))}>
            <option value={2}>2 helpers · any 2 of 3 must agree</option>
            <option value={0}>none · only my own words</option>
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={fast} onChange={(e) => setFast(e.target.checked)} /> Demo speed: one "month" = 5 minutes</label>
      </div>
      <button
        className="primary"
        disabled={props.busy}
        onClick={async () => {
          const r = await props.run('Create vault', (st) =>
            props.engine.createVault(
              { asset, total: parseAmount(total), monthly: parseAmount(monthly), periodMs: fast ? 5n * MINUTE : 30n * DAY, helpers },
              st,
            ),
          );
          if (r) props.onCreated(r.vault, r.phrases);
        }}
      >
        🔒 Lock it on Cardano
      </button>
      <p className="muted small">Quantum-safe XMSS keys for you and your helpers are made in this browser and never leave it.</p>
    </Card>
  );
}

function LoadVault(props: { engine: Engine; busy: boolean; run: Run; onLoaded: (v: LiveVault) => void }) {
  const [ref, setRef] = useState('');
  return (
    <Card>
      <h2>…or open a vault</h2>
      <label className="field"><span>Transaction hash of the vault</span><input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="e.g. 7d73aafb3284…" /></label>
      <button className="ghost" disabled={props.busy || ref.trim().length < 64} onClick={async () => {
        const v = await props.run('Open vault', () => props.engine.loadVault(ref));
        if (v) props.onLoaded(v);
      }}>Open</button>
    </Card>
  );
}

function VaultPanel(props: {
  engine: Engine;
  vault: LiveVault;
  view: VaultView;
  phrases: string[];
  busy: boolean;
  run: Run;
  onTx: (text: string, hash: string, next: LiveVault | null) => void;
  onClose: () => void;
}) {
  const { engine, vault, view } = props;
  const [add, setAdd] = useState('10');
  const [p1, setP1] = useState(props.phrases[0] ?? '');
  const [p2, setP2] = useState(props.phrases[1] ?? '');
  const [showWords, setShowWords] = useState(props.phrases.length > 0);
  const k = view.asset;
  const next = view.nextReleaseMs ? new Date(Number(view.nextReleaseMs)) : null;
  return (
    <>
      <Card>
        <h2>3 · Your vault</h2>
        <p className="muted">
          <code>{short(vault.ref)}</code>{' '}
          {engine.explorer(vault.ref) && <a href={engine.explorer(vault.ref)!} target="_blank" rel="noreferrer">explorer ↗</a>}
        </p>
        <div className="live-stats">
          <div><small>Locked now</small><b>{money(view.locked, k)}</b></div>
          <div><small>Paid out</small><b>{money(view.released, k)} / {money(view.total, k)}</b></div>
          <div><small>Ready to claim</small><b>{money(view.claimableNow, k)}</b></div>
          <div><small>Council</small><b>{view.guardians > 1 ? `${view.threshold} of ${view.guardians}` : 'owner only'}</b></div>
        </div>
        {next && <p className="muted small">Next release: {next.toLocaleTimeString()} {next.toLocaleDateString()}</p>}
        <div className="row">
          <button className="primary" disabled={props.busy || view.claimableNow <= 0n} onClick={async () => {
            const r = await props.run('Claim', (st) => engine.claim(vault, st));
            if (r) props.onTx(`Claimed ${money(r.amount, k)}`, r.hash, r.vault);
          }}>🎓 Claim {money(view.claimableNow, k)}</button>
          <button className="ghost" onClick={props.onClose} disabled={props.busy}>Close</button>
        </div>
      </Card>

      {showWords && props.phrases.length > 0 && (
        <Card className="live-words">
          <h2>📝 Write these words down</h2>
          <p className="muted">They are the quantum-safe keys. They are shown only now and are never stored.</p>
          {props.phrases.map((ph, i) => (
            <p key={i}><b>{i === 0 ? 'You' : `Helper ${i}`}:</b> <code>{ph}</code></p>
          ))}
          <button className="ghost" onClick={() => setShowWords(false)}>I have written them down</button>
        </Card>
      )}

      <Card>
        <h2>Add more</h2>
        <div className="row">
          <label className="field"><span>{k === 'usd' ? 'US $' : 'ADA'}</span><input inputMode="decimal" value={add} onChange={(e) => setAdd(e.target.value)} /></label>
          <button className="ghost" disabled={props.busy} onClick={async () => {
            const r = await props.run('Top up', (st) => engine.topUp(vault, parseAmount(add), st));
            if (r) props.onTx(`Added ${add} ${k === 'usd' ? 'dollars' : 'ADA'}`, r.hash, r.vault);
          }}>➕ Add</button>
        </div>
      </Card>

      <Card>
        <h2>🛑 Stop the vault (council)</h2>
        <p className="muted">
          {view.guardians > 1 ? 'Any 2 of the 3 people must agree.' : 'Only the owner’s words are needed.'} Unvested money goes back to the wallet; money already earned stays for the student.
          The contract checks quantum-safe XMSS signatures on-chain.
        </p>
        <label className="field"><span>First person’s words</span><input value={p1} onChange={(e) => setP1(e.target.value)} /></label>
        {view.guardians > 1 && <label className="field"><span>Second person’s words</span><input value={p2} onChange={(e) => setP2(e.target.value)} /></label>}
        <button className="danger" disabled={props.busy} onClick={async () => {
          const h = await props.run('Stop', (st) => engine.stop(vault, view.guardians > 1 ? [p1, p2] : [p1], st));
          if (h) props.onTx('Council stopped the vault (quantum-safe signatures verified on-chain)', h, null);
        }}>Stop and return the rest</button>
      </Card>
    </>
  );
}
