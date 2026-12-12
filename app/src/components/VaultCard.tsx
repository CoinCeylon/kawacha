import { useState } from 'react';
import { nextReleaseMs, claimable, vestedAt, parseAda } from '@kawacha/core';
import { useApp } from '../lib/context';
import { fmt } from '../lib/i18n';
import { money, date, short } from '../lib/format';
import {
  guardianCancel, recoverGuardian, compoundGrowth, pendingGrowth, topUp, save, schedule, nowMs, verifyProof,
  RuleError, DEMO_POOL, type VaultState,
} from '../lib/sim';
import { Card, Money, Progress, Details, MonthStrip } from './ui';
import { ProofViewer } from './ProofViewer';

type Mode = 'idle' | 'stop' | 'add' | 'recover';

export function VaultCard({ v }: { v: VaultState }) {
  const { t, lang, ledger, setLedger, price } = useApp();
  const [mode, setMode] = useState<Mode>('idle');
  const [agreed, setAgreed] = useState<number[]>([]);
  const [lost, setLost] = useState(0);
  const [add, setAdd] = useState('10');
  const [msg, setMsg] = useState('');
  const [newWords, setNewWords] = useState<{ name: string; phrase: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const now = nowMs(ledger);
  const s = schedule(v);
  const vested = vestedAt(s, now);
  const ready = claimable(s, v.released, now);
  const next = nextReleaseMs(s, now);
  const growth = pendingGrowth(ledger, v);
  const usd = v.asset === 'usd';
  const m = (x: bigint) => money(x, price, t, v.asset);
  const lastPq = [...v.history].reverse().find((e) => e.pq?.length)?.pq;
  const inPool = ledger.pool.members.some((x) => x.vaultId === v.id);
  const n = v.guardianThreshold;
  const total = v.guardians.length;

  const run = (f: () => void) => {
    setBusy(true);
    setTimeout(() => {
      try {
        f();
      } catch (e) {
        const code = e instanceof RuleError ? e.message : '';
        setMsg(code === 'wrongWords' ? t.wrongWords : code === 'noGrowth' ? t.noGrowth : String(e instanceof Error ? e.message : e));
      }
      setBusy(false);
    }, 30);
  };

  const signers = (indexes: number[]) => indexes.map((index) => ({ index, phrase: v.guardians[index]!.practicePhrase! }));

  const doStop = () =>
    run(() => {
      const r = guardianCancel(ledger, v, signers(agreed));
      setLedger(r.ledger);
      save(r.ledger);
      setMsg(fmt(t.stopped, { amount: m(r.returned).main }));
      setMode('idle');
      setAgreed([]);
    });

  const doRecover = () =>
    run(() => {
      const r = recoverGuardian(ledger, v, lost, signers(agreed));
      setLedger(r.ledger);
      save(r.ledger);
      setNewWords({ name: v.guardians[lost]!.name, phrase: r.newPhrase });
      setMode('idle');
      setAgreed([]);
    });

  const AgreeList = ({ exclude }: { exclude?: number }) => (
    <div className="agree-list">
      <p className="hint">{fmt(t.needAgree, { n, total })}</p>
      {v.guardians.map((g, i) =>
        i === exclude ? null : agreed.includes(i) ? (
          <span key={i} className="pill pill-safe">{fmt(t.agreed, { name: g.name })}</span>
        ) : (
          <button key={i} className="secondary" disabled={busy} onClick={() => setAgreed([...agreed, i])}>
            {fmt(t.agrees, { name: g.name })}
          </button>
        ),
      )}
    </div>
  );

  return (
    <Card className="vault">
      <div className="vault-head">
        <div>
          <h2>{v.name}</h2>
          <span className="muted">{v.relation}</span>{' '}
          <span className={usd ? 'pill pill-usd' : 'pill pill-ada'}>{usd ? t.badgeUsd : t.badgeAda}</span>
        </div>
        <span className="pill pill-safe">{v.closed ? t.allGiven : t.lockedSafe}</span>
      </div>
      {(() => {
        const months = v.tranche > 0n ? Number((v.total + v.tranche - 1n) / v.tranche) : 1;
        const given = v.tranche > 0n ? Number(v.released / v.tranche) : 0;
        const readyM = v.tranche > 0n ? Number(ready / v.tranche) : 0;
        return months <= 24
          ? <MonthStrip months={months} given={given} ready={readyM} caption={[fmt(t.stripGiven, { n: given }), fmt(t.stripLeft, { n: Math.max(0, months - given - readyM) })]} />
          : <Progress value={v.released} max={v.total} />;
      })()}
      <p className="big-line">{fmt(t.given, { given: m(v.released).main, total: m(v.total).main })}</p>
      {v.closed || (vested >= v.total && ready === 0n) ? (
        <p className="ok">{t.allGiven}</p>
      ) : (
        <>
          {ready > 0n && <p className="ready">{fmt(t.readyNow, { amount: m(ready).main })}</p>}
          {next && <p>{fmt(t.nextGift, { date: date(next, lang) })}</p>}
        </>
      )}

      {!v.closed && (
        <div className="grow-box">
          {usd ? <span>{t.reviewKeepUsd}</span> : <span>{fmt(t.growing, { amount: m(growth + v.compounded).main })}</span>}
          {inPool && <span className="muted"> · 🏫 {fmt(t.supportedBy, { pool: ledger.pool.name })}</span>}
          {growth > 0n && (
            <button className="link" disabled={busy} onClick={() => run(() => { const r = compoundGrowth(ledger, v); setLedger(r.ledger); save(r.ledger); setMsg(fmt(t.grew, { amount: m(r.added).main })); })}>
              {t.addGrowth}
            </button>
          )}
        </div>
      )}

      {msg && <p className="note">{msg}</p>}
      {newWords && (
        <div className="note">
          <p>{fmt(t.recovered, { name: newWords.name })}</p>
          <p className="mini-words">{newWords.phrase}</p>
        </div>
      )}

      {!v.closed && mode === 'idle' && (
        <div className="action-row">
          <button className="secondary" onClick={() => setMode('add')}>{t.addMore}</button>
          {total > 0 && <button className="danger" onClick={() => { setAgreed([]); setMode('stop'); }}>{t.stop}</button>}
          {total > 1 && <button className="link" onClick={() => { setAgreed([]); setLost(0); setMode('recover'); }}>{t.lostWords}</button>}
        </div>
      )}

      {mode === 'add' && (
        <div className="inline-form">
          <label className="field"><span>{usd ? 'US $' : 'ADA'}</span><input inputMode="decimal" value={add} onChange={(e) => setAdd(e.target.value)} /></label>
          <div className="action-row">
            <button className="secondary" onClick={() => setMode('idle')}>{t.back}</button>
            <button className="primary" onClick={() => { const l = topUp(ledger, v, parseAda(add)); setLedger(l); save(l); setMode('idle'); }}>{t.done}</button>
          </div>
        </div>
      )}

      {mode === 'stop' && (
        <div className="inline-form">
          <h3>{t.whoCanStop}</h3>
          <AgreeList />
          <div className="action-row">
            <button className="secondary" onClick={() => setMode('idle')} disabled={busy}>{t.back}</button>
            <button className="danger" disabled={busy || agreed.length < n} onClick={doStop}>{busy ? '…' : t.confirmStop}</button>
          </div>
        </div>
      )}

      {mode === 'recover' && (
        <div className="inline-form">
          <div className="choice-row">
            {v.guardians.map((g, i) => (
              <button key={i} className={i === lost ? 'choice on' : 'choice'} onClick={() => { setLost(i); setAgreed([]); }}>{g.name}</button>
            ))}
          </div>
          <p className="hint">{fmt(t.recoverHelp, { n })}</p>
          <AgreeList exclude={lost} />
          <div className="action-row">
            <button className="secondary" onClick={() => setMode('idle')} disabled={busy}>{t.back}</button>
            <button className="primary" disabled={busy || agreed.length < n} onClick={doRecover}>{busy ? '…' : t.getNewWords}</button>
          </div>
        </div>
      )}

      <Details summary={t.howItWorks}>
        <table className="kv">
          <tbody>
            <tr><th>Vault id (receipt NFT name)</th><td><code>{short(v.id, 10)}</code></td></tr>
            <tr><th>Locked in contract</th><td><Money {...m(v.locked)} /></td></tr>
            <tr><th>Schedule</th><td>{m(v.tranche).main} / month, {v.mode === 0 ? 'stepped' : 'stream'}; released {m(v.released).main}</td></tr>
            <tr><th>Guardian council</th><td>{total === 0 ? 'none — irrevocable vault' : <>{n}-of-{total} quantum-safe XMSS keys: {v.guardians.map((g, i) => <span key={i}><br />• {g.name}: root <code>{short(g.root, 6)}</code>, height {g.height} ({2 ** g.height} signatures), next leaf <b>{g.nextLeaf}</b></span>)}</>}</td></tr>
            <tr><th>Holds</th><td>{usd ? <>A USD stablecoin (mainnet: USDM, policy <code>c48cbb3d…47ad</code>; Preprod: test dollars). Vault keeps a separate 2 ADA reserve the scripts never let anyone drain.</> : 'ADA'}</td></tr>
            <tr><th>Auto-stake</th><td>{usd ? 'Not used — dollar vaults keep their value instead of staking.' : <>Own staking credential, delegated to {DEMO_POOL}. Rewards can only flow back into this vault (stake.ak). Compounded so far: {m(v.compounded).main}</>}</td></tr>
            <tr><th>Eligibility gate</th><td>{v.threshold > 0 ? `${v.threshold}-of-${v.attesters.length} attesters relay a Midnight zero-knowledge proof made with a new private code every month` : 'off'}</td></tr>
            <tr><th>Midnight tag</th><td><code>{short(v.beneficiaryTag)}</code> (reveals nothing about the student)</td></tr>
          </tbody>
        </table>
        <h4>History (every action is a transaction)</h4>
        <ul className="history">
          {v.history.map((e, i) => (
            <li key={i}>
              <b>{e.kind}</b> {e.amount !== undefined && <>· {m(e.amount).main}</>} · {date(e.atMs, lang)} · <code>{short(e.txHash, 6)}</code>
              {e.nym && <> · month code <code>{short(e.nym, 4)}</code></>}
              {e.pq && <> · {e.pq.map((p) => p.guardian).join(' + ')}: {e.pq.every(verifyProof) ? '✅ quantum-safe signatures re-verified' : '❌'}</>}
            </li>
          ))}
        </ul>
        {lastPq?.[0] && <ProofViewer proof={lastPq[0]} />}
      </Details>
    </Card>
  );
}

export function Boxes() {
  const { t, ledger } = useApp();
  return (
    <div className="stack">
      <h1>{t.boxesTitle}</h1>
      {ledger.vaults.length === 0 ? <p className="muted">{t.none}</p> : [...ledger.vaults].reverse().map((v) => <VaultCard key={v.id} v={v} />)}
    </div>
  );
}
