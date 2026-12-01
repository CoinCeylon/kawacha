import { useState } from 'react';
import { lkrToLovelace, parseAda, periodsTotal, MONTH_MS } from '@kawacha/core';
import { useApp } from '../lib/context';
import { createVault, newRecoveryPhrase, save } from '../lib/sim';
import { fmt } from '../lib/i18n';
import { money, date } from '../lib/format';
import { Card, Money } from './ui';

const STEPS = 6;

export function Create() {
  const { t, lang, ledger, setLedger, price, go } = useApp();
  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [relation, setRelation] = useState(0);
  const [total, setTotal] = useState('360000');
  const [monthly, setMonthly] = useState('30000');
  const [start, setStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [study, setStudy] = useState(true);
  const [phrase] = useState(() => newRecoveryPhrase());
  const [wrote, setWrote] = useState(false);
  const [noGuardian, setNoGuardian] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const toLovelace = (rupees: string): bigint => {
    const s = rupees.replace(/[,\s]/g, '');
    if (!/^\d+$/.test(s) || s === '0') throw new Error('amount');
    return price && price.price > 0n ? lkrToLovelace(BigInt(s), price.price) : parseAda(s);
  };

  let totalL = 0n;
  let monthlyL = 0n;
  let months = 0n;
  try {
    totalL = toLovelace(total);
    monthlyL = toLovelace(monthly);
    months = monthlyL > 0n ? periodsTotal({ total: totalL, tranche: monthlyL, startMs: 0n, periodMs: 1n, mode: 0 }) : 0n;
  } catch {
    /* validated on Next */
  }

  const canNext = (): boolean => {
    if (step === 1) return name.trim().length > 0;
    if (step === 2) return totalL > 0n;
    if (step === 3) return monthlyL > 0n && monthlyL <= totalL;
    if (step === 4) return !!start;
    if (step === 5) return wrote || noGuardian;
    return true;
  };

  const lock = () => {
    setBusy(true);
    setError('');
    // Let the spinner paint before the ~2 s quantum-safe key generation.
    setTimeout(() => {
      try {
        const startMs = BigInt(new Date(`${start}T00:00:00`).getTime());
        const r = createVault(ledger, {
          name: name.trim(),
          relation: t.rel[relation] ?? '',
          total: totalL,
          tranche: monthlyL,
          startMs,
          periodMs: MONTH_MS,
          mode: 0,
          studyGate: study,
          phrase: noGuardian ? null : phrase,
        });
        setLedger(r.ledger);
        save(r.ledger);
        go({ name: 'boxes' });
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setBusy(false);
      }
    }, 50);
  };

  const m = (l: bigint) => money(l, price, t);

  return (
    <Card className="wizard">
      <div className="steps" aria-label={`${t.step} ${step} ${t.of} ${STEPS}`}>
        {Array.from({ length: STEPS }, (_, i) => (
          <span key={i} className={i + 1 <= step ? 'dot on' : 'dot'} />
        ))}
      </div>

      {step === 1 && (
        <>
          <h2>{t.qWho}</h2>
          <label className="field">
            <span>{t.qWhoName}</span>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Nethmi" />
          </label>
          <span className="field-label">{t.qWhoRelation}</span>
          <div className="choice-row">
            {t.rel.map((r, i) => (
              <button key={r} className={i === relation ? 'choice on' : 'choice'} onClick={() => setRelation(i)}>{r}</button>
            ))}
          </div>
        </>
      )}

      {step === 2 && (
        <>
          <h2>{t.qTotal}</h2>
          <label className="field money-input">
            <span>{t.rupees}</span>
            <input inputMode="numeric" value={total} onChange={(e) => setTotal(e.target.value)} />
          </label>
          {totalL > 0n && <p className="hint">≈ {m(totalL).sub}</p>}
        </>
      )}

      {step === 3 && (
        <>
          <h2>{t.qMonthly}</h2>
          <label className="field money-input">
            <span>{t.rupees}</span>
            <input inputMode="numeric" value={monthly} onChange={(e) => setMonthly(e.target.value)} />
          </label>
          {months > 0n && <p className="hint">{fmt(t.monthsHint, { n: months.toString() })}</p>}
        </>
      )}

      {step === 4 && (
        <>
          <h2>{t.qStart}</h2>
          <label className="field">
            <input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          </label>
          <h2 className="mt">{t.qStudy}</h2>
          <p className="hint">{t.qStudySub}</p>
          <div className="choice-row">
            <button className={study ? 'choice on' : 'choice'} onClick={() => setStudy(true)}>{t.yes}</button>
            <button className={!study ? 'choice on' : 'choice'} onClick={() => setStudy(false)}>{t.no}</button>
          </div>
        </>
      )}

      {step === 5 && (
        <>
          <h2>{t.qWords}</h2>
          <p className="hint">{t.qWordsSub}</p>
          {!noGuardian && (
            <ol className="words">
              {phrase.split(' ').map((w, i) => (
                <li key={i}><span className="n">{i + 1}</span>{w}</li>
              ))}
            </ol>
          )}
          <label className="check"><input type="checkbox" checked={wrote} disabled={noGuardian} onChange={(e) => setWrote(e.target.checked)} /> {t.wroteDown}</label>
          <label className="check"><input type="checkbox" checked={noGuardian} onChange={(e) => setNoGuardian(e.target.checked)} /> {t.noGuardian}</label>
        </>
      )}

      {step === 6 && (
        <>
          <h2>{t.review}</h2>
          <p className="review">
            {fmt(t.reviewLine, { total: m(totalL).main, name: name || '—', monthly: m(monthlyL).main, start: date(new Date(`${start}T00:00:00`).getTime(), lang) })}
          </p>
          {study && <p className="review">✔ {t.reviewStudy}</p>}
          <p className="review">{noGuardian ? `🔒 ${t.reviewNoGuardian}` : `🛡️ ${t.reviewGuardian}`}</p>
          <div className="summary-money"><Money {...m(totalL)} large /></div>
          {busy && <p className="busy">⏳ {t.making}</p>}
          {error && <p className="error">{error}</p>}
        </>
      )}

      <div className="nav-row">
        <button className="secondary" onClick={() => (step === 1 ? go({ name: 'home' }) : setStep(step - 1))} disabled={busy}>← {t.back}</button>
        {step < STEPS ? (
          <button className="primary" disabled={!canNext()} onClick={() => setStep(step + 1)}>{t.next} →</button>
        ) : (
          <button className="primary" disabled={busy} onClick={lock}>🔐 {t.lock}</button>
        )}
      </div>
    </Card>
  );
}
