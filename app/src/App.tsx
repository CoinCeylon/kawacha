import { useEffect, useState } from 'react';
import { dictionaries, type Lang } from './lib/i18n';
import { Ctx, type Screen } from './lib/context';
import { load, save, emptyLedger, type Ledger } from './lib/sim';
import { fetchPrice, type PriceInfo } from './lib/price';
import { Home } from './components/Home';
import { Create } from './components/Create';
import { Boxes } from './components/VaultCard';
import { Receive } from './components/Receive';
import { Explore } from './components/Explore';
import { School } from './components/School';
import { LiveMode } from './components/LiveMode';

const MONTH = 30 * 86_400_000;

export function App() {
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem('kawacha-lang') as Lang) || 'si');
  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const [ledger, setLedgerState] = useState<Ledger>(() => load());
  const [price, setPrice] = useState<PriceInfo | null>(null);
  const t = dictionaries[lang];

  useEffect(() => {
    fetchPrice().then(setPrice).catch(() => setPrice(null));
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      localStorage.setItem('kawacha-lang', lang);
    } catch {
      /* ignore */
    }
  }, [lang]);

  const setLedger = (l: Ledger) => setLedgerState(l);
  const go = (s: Screen) => {
    setScreen(s);
    window.scrollTo({ top: 0 });
  };
  const months = Math.round(ledger.offsetMs / MONTH);

  return (
    <Ctx.Provider value={{ t, lang, ledger, setLedger, price, go }}>
      <header className="top">
        <button className="brand" onClick={() => go({ name: 'home' })} aria-label="Home">
          <img src="/shield.svg" alt="" width={36} height={36} />
          <span>
            <b>{t.appName}</b>
            <small>{t.tagline}</small>
          </span>
        </button>
        <div className="langs" role="group" aria-label="Language">
          {(['si', 'ta', 'en'] as Lang[]).map((l) => (
            <button key={l} className={l === lang ? 'on' : ''} onClick={() => setLang(l)}>
              {l === 'si' ? 'සිංහල' : l === 'ta' ? 'தமிழ்' : 'English'}
            </button>
          ))}
        </div>
      </header>
      {screen.name === 'live' ? <div className="mode-banner live-banner">🔗 {t.liveBanner}</div> : <div className="mode-banner">🧪 {t.practice}</div>}
      <main>
        {screen.name !== 'home' && (
          <button className="back-link" onClick={() => go({ name: 'home' })}>← {t.back}</button>
        )}
        {screen.name === 'home' && <Home />}
        {screen.name === 'create' && <Create />}
        {screen.name === 'boxes' && <Boxes />}
        {screen.name === 'receive' && <Receive />}
        {screen.name === 'explore' && <Explore />}
        {screen.name === 'school' && <School />}
        {screen.name === 'live' && <LiveMode />}
      </main>
      {screen.name !== 'live' && (
      <footer className="time-travel">
        <label>
          ⏩ {t.timeTravel}: <b>{months}</b> {t.months}
          <input
            type="range"
            min={0}
            max={24}
            value={months}
            onChange={(e) => {
              const l = { ...ledger, offsetMs: Number(e.target.value) * MONTH };
              setLedger(l);
              save(l);
            }}
          />
        </label>
        <button className="link" onClick={() => { const l = emptyLedger(); setLedger(l); save(l); go({ name: 'home' }); }}>{t.reset}</button>
      </footer>
      )}
    </Ctx.Provider>
  );
}
