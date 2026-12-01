import { useState } from 'react';
import { nextReleaseMs, claimable, vestedAt, parseAda } from '@kawacha/core';
import { useApp } from '../lib/context';
import { fmt } from '../lib/i18n';
import { money, date, short } from '../lib/format';
import { guardianCancel, topUp, save, schedule, nowMs, verifyProof, RuleError, type VaultState } from '../lib/sim';
import { Card, Money, Progress, Details, StatusPill } from './ui';
import { ProofViewer } from './ProofViewer';

export function VaultCard({ v }: { v: VaultState }) {
  const { t, lang, ledger, setLedger, price } = useApp();
  const [mode, setMode] = useState<'idle' | 'stop' | 'add'>('idle');
  const [words, setWords] = useState('');
  const [add, setAdd] = useState('10');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const now = nowMs(ledger);
  const s = schedule(v);
  const vested = vestedAt(s, now);
  const ready = claimable(s, v.released, now);
  const next = nextReleaseMs(s, now);
  const m = (x: bigint) => money(x, price, t);
  const lastPq = [...v.history].reverse().find((e) => e.pq)?.pq;

  const doStop = (phrase: string) => {
    setBusy(true);
    setTimeout(() => {
      try {
        const r = guardianCancel(ledger, v, phrase);
        setLedger(r.ledger);
        save(r.ledger);
        setMsg(fmt(t.stopped, { amount: m(r.returned).main }));
        setMode('idle');
      } catch (e) {
        setMsg(e instanceof RuleError && e.message === 'wrongWords' ? t.wrongWords : String(e instanceof Error ? e.message : e));
      }
      setBusy(false);
    }, 30);
  };

  return (
    <Card className="vault">
      <div className="vault-head">
        <div>
          <h2>🎁 {v.name}</h2>
          <span className="muted">{v.relation}</span>
        </div>
        <StatusPill confirmations={12} />
      </div>
      <Progress value={v.released} max={v.total} />
      <p className="big-line">{fmt(t.given, { given: m(v.released).main, total: m(v.total).main })}</p>
      {v.closed || vested >= v.total && ready === 0n ? (
        <p className="ok">{t.allGiven}</p>
      ) : (
        <>
          {ready > 0n && <p className="ready">💰 {fmt(t.readyNow, { amount: m(ready).main })}</p>}
          {next && <p>📅 {fmt(t.nextGift, { date: date(next, lang) })}</p>}
        </>
      )}
      {msg && <p className="note">{msg}</p>}

      {!v.closed && mode === 'idle' && (
        <div className="action-row">
          <button className="secondary" onClick={() => setMode('add')}>➕ {t.addMore}</button>
          {v.pqHeight > 0 && <button className="danger" onClick={() => setMode('stop')}>✋ {t.stop}</button>}
        </div>
      )}

      {mode === 'add' && (
        <div className="inline-form">
          <label className="field"><span>ADA</span><input inputMode="decimal" value={add} onChange={(e) => setAdd(e.target.value)} /></label>
          <div className="action-row">
            <button className="secondary" onClick={() => setMode('idle')}>{t.back}</button>
            <button className="primary" onClick={() => { const l = topUp(ledger, v, parseAda(add)); setLedger(l); save(l); setMode('idle'); }}>{t.done}</button>
          </div>
        </div>
      )}

      {mode === 'stop' && (
        <div className="inline-form">
          <label className="field"><span>{t.typeWords}</span><textarea rows={3} value={words} onChange={(e) => setWords(e.target.value)} /></label>
          <div className="action-row">
            <button className="secondary" onClick={() => setMode('idle')} disabled={busy}>{t.back}</button>
            {v.practicePhrase && <button className="secondary" disabled={busy} onClick={() => doStop(v.practicePhrase!)}>{t.usePractice}</button>}
            <button className="danger" disabled={busy || words.trim().split(/\s+/).length < 12} onClick={() => doStop(words)}>{t.confirmStop}</button>
          </div>
        </div>
      )}

      <Details summary={t.howItWorks}>
        <table className="kv">
          <tbody>
            <tr><th>Vault id (receipt NFT name)</th><td><code>{short(v.id, 10)}</code></td></tr>
            <tr><th>Locked in contract</th><td><Money {...m(v.locked)} /></td></tr>
            <tr><th>Schedule</th><td>{m(v.tranche).main} / month, {v.mode === 0 ? 'stepped' : 'stream'}; released {m(v.released).main}</td></tr>
            <tr><th>Guardian key</th><td>{v.pqHeight > 0 ? <>XMSS root <code>{short(v.pqRoot)}</code>, height {v.pqHeight} ({2 ** v.pqHeight} quantum-safe signatures), next leaf <b>{v.pqNextLeaf}</b></> : 'none — irrevocable vault'}</td></tr>
            <tr><th>Eligibility gate</th><td>{v.threshold > 0 ? `${v.threshold}-of-${v.attesters.length} attesters relay a Midnight zero-knowledge proof each month` : 'off'}</td></tr>
            <tr><th>Midnight tag</th><td><code>{short(v.beneficiaryTag)}</code> (reveals nothing about the student)</td></tr>
          </tbody>
        </table>
        <h4>History (every action is a transaction)</h4>
        <ul className="history">
          {v.history.map((e, i) => (
            <li key={i}><b>{e.kind}</b> {e.amount !== undefined && <>· {m(e.amount).main}</>} · {date(e.atMs, lang)} · <code>{short(e.txHash, 6)}</code>{e.pq && <> · {verifyProof(e.pq) ? '✅ quantum-safe signature re-verified' : '❌'}</>}</li>
          ))}
        </ul>
        {lastPq && <ProofViewer proof={lastPq} />}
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
