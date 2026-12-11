import { useApp } from '../lib/context';
import { BigButton } from './ui';
import { LIVE_CONFIRMED } from '../lib/live';

export function Home() {
  const { t, go } = useApp();
  return (
    <div className="stack">
      <h1 className="hello">{t.hello}</h1>
      <BigButton tone="primary" icon="🎁" title={t.homeSave} sub={t.homeSaveSub} onClick={() => go({ name: 'create' })} />
      <BigButton icon="📦" title={t.homeBoxes} sub={t.homeBoxesSub} onClick={() => go({ name: 'boxes' })} />
      <BigButton icon="🎓" title={t.homeReceive} sub={t.homeReceiveSub} onClick={() => go({ name: 'receive' })} />
      <BigButton icon="🏫" title={t.homeSchool} sub={t.homeSchoolSub} onClick={() => go({ name: 'school' })} />
      <BigButton icon="🔍" title={t.homeExplore} sub={t.homeExploreSub} onClick={() => go({ name: 'explore' })} />
      <BigButton icon="🔗" title={t.homeLive} sub={t.homeLiveSub} onClick={() => go({ name: 'live' })} />
      {LIVE_CONFIRMED > 0 && (
        <button className="live-badge" onClick={() => go({ name: 'explore' })}>
          ✅ {LIVE_CONFIRMED} {t.liveBadge}
        </button>
      )}
    </div>
  );
}
