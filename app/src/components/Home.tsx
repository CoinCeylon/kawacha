import { claimable, nextReleaseMs } from '@kawacha/core';
import { useApp } from '../lib/context';
import { fmt } from '../lib/i18n';
import { money, date } from '../lib/format';
import { schedule, nowMs, type VaultState } from '../lib/sim';
import { BigButton, Icon, MonthStrip } from './ui';
import { LIVE_CONFIRMED, MIDNIGHT } from '../lib/live';

const monthsOf = (v: VaultState) => (v.tranche > 0n ? Number((v.total + v.tranche - 1n) / v.tranche) : 1);

export function Home() {
  const { t, go } = useApp();
  return (
    <div className="home">
      <Passbook />
      <div className="home-actions">
        <h2 className="hello">{t.hello}</h2>
        <BigButton tone="primary" icon="gift" title={t.homeSave} sub={t.homeSaveSub} onClick={() => go({ name: 'create' })} />
        <nav className="menu" aria-label={t.menuMore}>
          <BigButton tone="row" icon="book" title={t.homeBoxes} sub={t.homeBoxesSub} onClick={() => go({ name: 'boxes' })} />
          <BigButton tone="row" icon="cap" title={t.homeReceive} sub={t.homeReceiveSub} onClick={() => go({ name: 'receive' })} />
          <BigButton tone="row" icon="school" title={t.homeSchool} sub={t.homeSchoolSub} onClick={() => go({ name: 'school' })} />
        </nav>
        <nav className="menu" aria-label="Cardano">
          <BigButton tone="row" icon="chain" title={t.homeLive} sub={t.homeLiveSub} onClick={() => go({ name: 'live' })} />
          <BigButton tone="row" icon="search" title={t.homeExplore} sub={t.homeExploreSub} onClick={() => go({ name: 'explore' })} />
        </nav>
      </div>
    </div>
  );
}

/** The family passbook: the example story when empty, the newest vault once there is one. */
function Passbook() {
  const { t, lang, ledger, price, go } = useApp();
  const now = nowMs(ledger);
  const open = ledger.vaults.filter((v) => !v.closed);
  const v = open[open.length - 1] ?? ledger.vaults[ledger.vaults.length - 1];

  let body;
  if (!v) {
    body = (
      <>
        <h1>{t.heroTitle}</h1>
        <p>{t.heroSub}</p>
        <MonthStrip months={12} given={4} ready={1} animate caption={[t.heroExample, fmt(t.stripLeft, { n: 7 })]} />
      </>
    );
  } else {
    const s = schedule(v);
    const months = monthsOf(v);
    const given = v.tranche > 0n ? Number(v.released / v.tranche) : 0;
    const ready = v.tranche > 0n ? Number(claimable(s, v.released, now) / v.tranche) : 0;
    const left = money(v.total - v.released, price, t, v.asset);
    const next = nextReleaseMs(s, now);
    body = (
      <>
        <div className="pb-owner">{fmt(t.heroFor, { name: v.name })}</div>
        <div className="pb-figure">{left.main}</div>
        <div className="pb-figure-sub">{t.heroStillLocked}{left.sub ? ` (${left.sub})` : ''}</div>
        <MonthStrip months={months} given={given} ready={ready} animate
          caption={[fmt(t.stripGiven, { n: given }), fmt(t.stripLeft, { n: Math.max(0, months - given - ready) })]} />
        {!v.closed && next && <p className="pb-next">{fmt(t.nextGift, { date: date(next, lang) })}</p>}
        {open.length > 1 && (
          <button className="link" style={{ color: '#fff' }} onClick={() => go({ name: 'boxes' })}>{fmt(t.heroMore, { n: open.length - 1 })}</button>
        )}
      </>
    );
  }

  return (
    <section className="passbook" aria-label={t.appName}>
      <img className="pb-seal" src="/shield.svg" alt="" width={46} height={46} />
      {body}
      {(LIVE_CONFIRMED > 0 || MIDNIGHT) && (
        <div className="pb-foot">
          {LIVE_CONFIRMED > 0 && (
            <button className="pb-proof" onClick={() => go({ name: 'explore' })}>
              <Icon name="check" /> {LIVE_CONFIRMED} {t.liveBadge}
            </button>
          )}
          {MIDNIGHT && (
            <button className="pb-proof" onClick={() => go({ name: 'explore' })}>
              <Icon name="moon" /> {t.midnightProof}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
