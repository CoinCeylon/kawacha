import type { ReactNode } from 'react';
import { friendlyStatus } from '@kawacha/core';
import { useApp } from '../lib/context';

/** One consistent line-icon set (24px grid, 1.8 stroke) instead of emoji. */
const PATHS = {
  gift: 'M4 11h16v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-9ZM3 7h18v4H3zM12 7v14M12 7c-1.5-3-5-3.5-5.5-1.5S9 7 12 7Zm0 0c1.5-3 5-3.5 5.5-1.5S15 7 12 7Z',
  book: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3V4Zm0 13a3 3 0 0 1 3-3h11M9 8h6',
  cap: 'M2 9l10-5 10 5-10 5L2 9Zm4 2v5c0 1.5 3 3 6 3s6-1.5 6-3v-5M22 9v6',
  school: 'M3 21h18M5 21V10l7-5 7 5v11M10 21v-5h4v5M12 10.5h.01',
  search: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14Zm9 16-4-4',
  chain: 'M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1',
  check: 'M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6l8-3Zm-3.5 9 2.5 2.5 4.5-5',
  back: 'M15 5l-7 7 7 7',
  chevron: 'M9 5l7 7-7 7',
  clock: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18Zm0 4v5l3 2',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z',
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

const isIcon = (x: string): x is IconName => x in PATHS;

export function BigButton(props: { icon: string; title: string; sub?: string; onClick: () => void; tone?: 'primary' | 'plain' | 'row' }) {
  const cls = props.tone === 'row' ? 'row-btn' : `big-button ${props.tone ?? 'plain'}`;
  return (
    <button className={cls} onClick={props.onClick}>
      <span className="big-icon" aria-hidden="true">{isIcon(props.icon) ? <Icon name={props.icon} /> : props.icon}</span>
      <span className="big-text">
        <span className="big-title">{props.title}</span>
        {props.sub && <span className="big-sub">{props.sub}</span>}
      </span>
      <Icon name="chevron" className="chev" />
    </button>
  );
}

/**
 * The month strip: one square per month of support. Filled squares were
 * given, outlined-gold ones are ready to collect, dashed ones are still locked.
 */
export function MonthStrip(props: { months: number; given: number; ready?: number; animate?: boolean; caption?: [string, string] }) {
  const n = Math.max(1, Math.min(24, props.months));
  const given = Math.min(n, props.given);
  const ready = Math.min(n - given, props.ready ?? 0);
  return (
    <div className={props.animate ? 'months animate' : 'months'}>
      <ol className="month-grid" style={n > 12 ? { gridTemplateColumns: `repeat(${Math.ceil(n / 2)}, minmax(0, 1fr))` } : undefined}
        aria-label={`${given} / ${n}`}>
        {Array.from({ length: n }, (_, i) => (
          <li key={i} className={i < given ? 'given' : i < given + ready ? 'ready' : ''} style={{ ['--i' as string]: i }} />
        ))}
      </ol>
      {props.caption && (
        <div className="months-caption">
          <span>{props.caption[0]}</span>
          <span>{props.caption[1]}</span>
        </div>
      )}
    </div>
  );
}

export function Card(props: { children: ReactNode; className?: string }) {
  return <section className={`card ${props.className ?? ''}`}>{props.children}</section>;
}

export function Money(props: { main: string; sub: string; large?: boolean }) {
  return (
    <span className={props.large ? 'money large' : 'money'}>
      <span className="money-main">{props.main}</span>
      {props.sub && <span className="money-sub">{props.sub}</span>}
    </span>
  );
}

export function StatusPill(props: { confirmations: number | null; failed?: boolean }) {
  const { t } = useApp();
  const s = friendlyStatus(props.confirmations, props.failed);
  return <span className={`pill pill-${s}`}>{t.status[s]}</span>;
}

export function Details(props: { summary: string; children: ReactNode }) {
  return (
    <details className="explore">
      <summary>{props.summary}</summary>
      <div className="explore-body">{props.children}</div>
    </details>
  );
}

export function Progress(props: { value: bigint; max: bigint }) {
  const pct = props.max > 0n ? Number((props.value * 1000n) / props.max) / 10 : 0;
  return (
    <div className="progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div className="progress-bar" style={{ width: `${Math.min(100, pct)}%` }} />
    </div>
  );
}
