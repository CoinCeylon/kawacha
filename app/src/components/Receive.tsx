import { useState } from 'react';
import { claimable, nextReleaseMs, periodIndex } from '@kawacha/core';
import { useApp } from '../lib/context';
import { fmt } from '../lib/i18n';
import { money, date, short } from '../lib/format';
import { claim, proveStudying, isProved, openStudentLetter, save, schedule, nowMs, RuleError, DEMO_ATTESTER_NAMES, DEMO_INSTITUTION } from '../lib/sim';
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
        const gated = v.threshold > 0;
        const needsLetter = gated && !v.letterOpened;
        const needsProof = gated && !needsLetter && !isProved(ledger, v);
        const say = (s: string) => setMsg((old) => ({ ...old, [v.id]: s }));
        const period = periodIndex(v, now).toString();
        const codes = v.history.filter((e) => e.kind === 'proved' && e.nym);
        const thisMonth = codes.find((e) => e.period === period);
        return (
          <Card key={v.id} className="vault">
            <h2>🎓 {v.name}</h2>
            {ready > 0n ? (
              <p className="ready big-line">💰 {fmt(t.readyNow, { amount: money(ready, price, t, v.asset).main })}</p>
            ) : (
              <p>{fmt(t.nothing, { date: next ? date(next, lang) : '—' })}</p>
            )}

            {gated && needsLetter && (
              v.letter ? (
                <div className="letter">
                  <p className="big-line">{fmt(t.letterWaiting, { from: v.letter.header.from })}</p>
                  <button className="primary wide" onClick={() => {
                    try {
                      const r = openStudentLetter(ledger, v);
                      setLedger(r.ledger);
                      save(r.ledger);
                      say(r.genuine ? fmt(t.letterOk, { from: DEMO_INSTITUTION }) : '❌');
                    } catch (e) {
                      say(String(e instanceof Error ? e.message : e));
                    }
                  }}>✉️ {t.openLetter}</button>
                </div>
              ) : (
                <p className="hint">⏳ {t.needLetter}</p>
              )
            )}

            {ready > 0n && needsProof && (
              <button className="primary wide" onClick={() => { const r = proveStudying(ledger, v); setLedger(r.ledger); save(r.ledger); say(t.proved); }}>
                🕶️ {t.proveStudy}
              </button>
            )}
            {ready > 0n && !needsLetter && !needsProof && (
              <button className="primary wide" onClick={() => {
                try {
                  const r = claim(ledger, v);
                  setLedger(r.ledger);
                  save(r.ledger);
                  say(fmt(t.received, { amount: money(r.amount, price, t, v.asset).main }));
                } catch (e) {
                  say(e instanceof RuleError && e.message === 'needProof' ? t.needProof : String(e));
                }
              }}>💸 {t.getMoney}</button>
            )}
            {thisMonth?.nym && <p className="hint">🔄 {fmt(t.monthCode, { code: short(thisMonth.nym, 4) })}</p>}
            {msg[v.id] && <p className="note">{msg[v.id]}</p>}

            {gated && (
              <Details summary={t.howItWorks}>
                <p><b>1 · Sealed letter (ML-KEM-1024 + AES-256-GCM).</b> The university sends the credential encrypted to a key made from the student’s 12 words. Even a recording of the letter can’t be opened later by a quantum computer. Inside, the credential is signed with ML-DSA-87 (Dilithium 5) so the student knows it is genuine.</p>
                <p><b>2 · Private proof (Midnight).</b> Stays on the phone: name, ID, university, income band, credential, and even which vault. Public: one hash per month, H(tag, month, private code).</p>
                <p><b>3 · New private code every month.</b> Nobody can compute the hash from public data or link one month to the next{codes.length > 1 && <> — this student’s codes so far: {codes.map((e) => <code key={e.period}>{short(e.nym!, 3)} </code>)}</>}.</p>
                <p><b>4 · Bridge to Cardano.</b> {v.threshold} of {v.attesters.length} independent attesters ({DEMO_ATTESTER_NAMES.join(', ')}) receive the private code from the student, read the vault’s tag from Cardano, find the hash on Midnight and sign. The Cardano contract checks their signatures before releasing money.</p>
                <p className="muted">Practice mode simulates the Midnight network. The real circuit is in contracts/midnight and is tested with the Compact runtime.</p>
              </Details>
            )}
          </Card>
        );
      })}
    </div>
  );
}
