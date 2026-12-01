import { useState } from 'react';
import { claimable, nextReleaseMs } from '@kawacha/core';
import { useApp } from '../lib/context';
import { fmt } from '../lib/i18n';
import { money, date } from '../lib/format';
import { claim, proveStudying, isProved, save, schedule, nowMs, RuleError, DEMO_ATTESTER_NAMES } from '../lib/sim';
import { Card, Details } from './ui';

export function Receive() {
  const { t, lang, ledger, setLedger, price } = useApp();
  const [msg, setMsg] = useState<Record<string, string>>({});
  const now = nowMs(ledger);
  const open = ledger.vaults.filter((v) => !v.closed);

  return (
    <div className="stack">
      <h1>{t.receiveTitle}</h1>
      {open.length === 0 && <p className="muted">{t.none}</p>}
      {open.map((v) => {
        const ready = claimable(schedule(v), v.released, now);
        const next = nextReleaseMs(schedule(v), now);
        const needsProof = v.threshold > 0 && !isProved(ledger, v);
        const say = (s: string) => setMsg({ ...msg, [v.id]: s });
        return (
          <Card key={v.id} className="vault">
            <h2>🎓 {v.name}</h2>
            {ready > 0n ? <p className="ready big-line">💰 {fmt(t.readyNow, { amount: money(ready, price, t).main })}</p> : <p>{fmt(t.nothing, { date: next ? date(next, lang) : '—' })}</p>}
            {ready > 0n && needsProof && (
              <button className="primary wide" onClick={() => { const r = proveStudying(ledger, v); setLedger(r.ledger); save(r.ledger); say(t.proved); }}>🕶️ {t.proveStudy}</button>
            )}
            {ready > 0n && !needsProof && (
              <button className="primary wide" onClick={() => {
                try {
                  const r = claim(ledger, v);
                  setLedger(r.ledger);
                  save(r.ledger);
                  say(fmt(t.received, { amount: money(r.amount, price, t).main }));
                } catch (e) {
                  say(e instanceof RuleError && e.message === 'needProof' ? t.needProof : String(e));
                }
              }}>💸 {t.getMoney}</button>
            )}
            {msg[v.id] && <p className="note">{msg[v.id]}</p>}
            {v.threshold > 0 && (
              <Details summary={t.howItWorks}>
                <p><b>Private (stays on the student’s phone):</b> name, student ID, university, family income band, the credential itself (signed by the university with ML-DSA-87 / Dilithium 5).</p>
                <p><b>Public (on Midnight):</b> one hash — “vault <code>{v.id.slice(0, 8)}…</code> is eligible for month {now >= v.startMs ? String((now - v.startMs) / v.periodMs) : '0'}”.</p>
                <p><b>Bridge to Cardano:</b> {v.threshold} of {v.attesters.length} independent attesters ({DEMO_ATTESTER_NAMES.join(', ')}) see that public hash and sign it with Ed25519. The Cardano contract checks their signatures before releasing money.</p>
                <p className="muted">Practice mode simulates the Midnight proof. The real zero-knowledge circuit is in contracts/midnight and is tested with the Compact runtime.</p>
              </Details>
            )}
          </Card>
        );
      })}
    </div>
  );
}
