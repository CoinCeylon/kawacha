import { useState } from 'react';
import { parseAda, monthsOfRunway, formatAda } from '@kawacha/core';
import { KEM_SIZES, ML_DSA_87_SIZES } from '@kawacha/pq';
import { useApp } from '../lib/context';
import { fmt } from '../lib/i18n';
import { money } from '../lib/format';
import { donate, enroll, runDrips, sendLetter, setPoolRate, save, RuleError, DEMO_INSTITUTION } from '../lib/sim';
import { Card, Money, Details } from './ui';

export function School() {
  const { t, ledger, setLedger, price, go } = useApp();
  const [donor, setDonor] = useState('Alumni Association');
  const [amount, setAmount] = useState('100');
  const [rate, setRate] = useState(() => (ledger.pool.perPeriod > 0n ? formatAda(ledger.pool.perPeriod, 0).replace(/,/g, '') : '25'));
  const [msg, setMsg] = useState('');
  const pool = ledger.pool;
  const students = ledger.vaults.filter((v) => !v.closed && v.threshold > 0);
  const m = (x: bigint) => money(x, price, t, pool.asset);
  const commit = (l: typeof ledger, note = '') => {
    setLedger(l);
    save(l);
    setMsg(note);
  };

  return (
    <div className="stack">
      <h1>🏫 {t.schoolTitle}</h1>

      <Card>
        <h2>💧 {pool.name}</h2>
        <p className="hint">{t.poolIn}</p>
        <div className="stat-row">
          <div><span className="muted">{t.poolBalance}</span><Money {...m(pool.balance)} large /></div>
          <div><span className="muted">{t.perStudent}</span><Money {...m(pool.perPeriod)} large /></div>
        </div>
        {pool.perPeriod > 0n && pool.members.length > 0 && <p className="hint">{fmt(t.runway, { n: monthsOfRunway(pool.balance, pool.perPeriod, pool.members.length).toString() })}</p>}
        <div className="inline-form">
          <label className="field"><span>{t.perStudent} (US $)</span><input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} /></label>
          <button className="secondary" onClick={() => commit(setPoolRate(ledger, parseAda(rate)))}>{t.setRate}</button>
        </div>
        <div className="inline-form">
          <label className="field"><span>{t.donorName}</span><input value={donor} onChange={(e) => setDonor(e.target.value)} /></label>
          <label className="field"><span>US $</span><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
          <button className="primary" onClick={() => commit(donate(ledger, donor, parseAda(amount)))}>💝 {t.donateBtn}</button>
        </div>
        <button className="primary wide mt" disabled={pool.members.length === 0 || pool.perPeriod === 0n} onClick={() => {
          const r = runDrips(ledger);
          commit(r.ledger, r.count === 0 ? t.nothingToSend : fmt(t.ranMonth, { amount: m(r.paid).main, n: r.count }));
        }}>📤 {t.runMonth}</button>
        {msg && <p className="note">{msg}</p>}
        <Details summary={t.howItWorks}>
          <p>Donations go into one shared pool (<code>validators/fund.ak</code>). Each enrolled student vault can receive at most one share per month — never all at once, and a student who joins later gets no back-pay, so nobody can join just before a big donation and grab it. Anyone can send the monthly support, but the money can only go <b>into</b> the enrolled vault, where the student still needs the private monthly proof to collect it.</p>
          {pool.donations.length > 0 && <ul className="history">{pool.donations.map((d, i) => <li key={i}>{d.from}: {m(d.amount).main}</li>)}</ul>}
        </Details>
      </Card>

      <Card>
        <h2>👩‍🎓 {t.studentsTitle}</h2>
        {students.length === 0 && (
          <p className="hint">{t.noStudents} <button className="link" onClick={() => go({ name: 'create' })}>{t.homeSave} →</button></p>
        )}
        {students.map((v) => {
          const member = pool.members.some((x) => x.vaultId === v.id);
          return (
            <div key={v.id} className="student-row">
              <b>{v.name}</b>
              <div className="action-row">
                {member ? <span className="pill pill-safe">{t.enrolled}</span> : (
                  <button className="secondary" onClick={() => { try { commit(enroll(ledger, v.id)); } catch (e) { setMsg(e instanceof RuleError ? (e.message === 'assetMismatch' ? t.assetMismatch : e.message) : String(e)); } }}>➕ {t.enrollBtn}</button>
                )}
                {v.letter ? <span className="pill pill-safe">{t.letterSent}</span> : (
                  <button className="secondary" onClick={() => commit(sendLetter(ledger, v), t.letterSent)}>✉️ {t.sendLetterBtn}</button>
                )}
              </div>
            </div>
          );
        })}
        <Details summary={t.howItWorks}>
          <p>{DEMO_INSTITUTION} signs each student’s credential with <b>ML-DSA-87</b> ({ML_DSA_87_SIZES.signature.toLocaleString()}-byte signature) and seals it with <b>ML-KEM-1024</b> ({KEM_SIZES.cipherText.toLocaleString()}-byte capsule) + AES-256-GCM to the student’s own key. It can travel by email or WhatsApp: only the student can open it, and a quantum computer recording it today still can’t read it later.</p>
          <p>Before any staff member opens a student’s private file, the Midnight contract’s <code>logAccess</code> writes a permanent public record — transparency replaces trust.</p>
        </Details>
      </Card>

      <button className="secondary" onClick={() => go({ name: 'explore' })}>🎲 Fair scholarship draw →</button>
    </div>
  );
}
