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
import { Icon } from './components/ui';

const MONTH = 30 * 86_400_000;

export function App() {
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem('kawacha-lang') as Lang) || 'si');
  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const [ledger, setLedgerState] = useState<Ledger>(() => load());
  const [price, setPrice] = useState<PriceInfo | null>(null);
  const [ttOpen, setTtOpen] = useState(false);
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
        <div className="top-inner">
          <button className="brand" onClick={() => go({ name: 'home' })} aria-label="Home">
            <img className="brand-mark" src="/shield.svg" alt="" width={40} height={40} />
            <span>
              <b>{t.appName}</b>
              <small>{t.tagline}</small>
            </span>
          </button>
          <div className="langs" role="group" aria-label="Language">
            {(['si', 'ta', 'en'] as Lang[]).map((l) => (
              <button key={l} className={l === lang ? 'on' : ''} aria-pressed={l === lang} onClick={() => setLang(l)} lang={l}>
                {l === 'si' ? 'සිං' : l === 'ta' ? 'த' : 'EN'}
              </button>
            ))}
          </div>
        </div>
      </header>
      <div className={screen.name === 'live' ? 'mode-banner live-banner' : 'mode-banner'} role="status">
        <span className="dotmark" aria-hidden="true" />
        {screen.name === 'live' ? t.liveBanner : t.practice}
      </div>
      <main className={screen.name === 'home' || screen.name === 'explore' ? '' : 'narrow'}>
        <div className="page">
          {screen.name !== 'home' && screen.name !== 'create' && (
            <button className="back-link" onClick={() => go({ name: 'home' })}><Icon name="back" /> {t.back}</button>
          )}
          {screen.name === 'home' && <Home />}
          {screen.name === 'create' && <Create />}
          {screen.name === 'boxes' && <Boxes />}
          {screen.name === 'receive' && <Receive />}
          {screen.name === 'explore' && <Explore />}
          {screen.name === 'school' && <School />}
          {screen.name === 'live' && <LiveMode />}
        </div>
      </main>
      {screen.name !== 'live' && screen.name !== 'explore' && (
        <footer className={ttOpen ? 'time-travel open' : 'time-travel'}>
          <button className="tt-toggle" aria-expanded={ttOpen} onClick={() => setTtOpen(!ttOpen)}>
            <Icon name="clock" /> <b className="tt-count">{months}</b> {t.months}
          </button>
          <Icon name="clock" />
          <label>
            <span className="tt-text">{t.timeTravel}</span>
            <b className="tt-count">{months}</b>
            <input
              type="range"
              min={0}
              max={24}
              value={months}
              aria-label={t.months}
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
