import type { ReactNode } from 'react';
import { friendlyStatus } from '@kawacha/core';
import { useApp } from '../lib/context';

export function BigButton(props: { icon: string; title: string; sub?: string; onClick: () => void; tone?: 'primary' | 'plain' }) {
  return (
    <button className={`big-button ${props.tone ?? 'plain'}`} onClick={props.onClick}>
      <span className="big-icon" aria-hidden="true">{props.icon}</span>
      <span className="big-text">
        <span className="big-title">{props.title}</span>
        {props.sub && <span className="big-sub">{props.sub}</span>}
      </span>
    </button>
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
      <summary>🔍 {props.summary}</summary>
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
