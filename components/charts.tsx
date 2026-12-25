'use client';
import { useState } from 'react';

// Funnel: one series, ordinal blue steps, values direct-labelled, hover tooltip per bar.
export function FunnelBars({ steps }: { steps: { label: string; value: number; detail?: string }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...steps.map((s) => s.value));
  return (
    <div className="space-y-2" role="list">
      {steps.map((s, i) => (
        <div key={s.label} role="listitem" className="grid grid-cols-[9.5rem_1fr] items-center gap-3"
          onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
          <div className="text-xs font-medium text-muted">{s.label}</div>
          <div className="relative mr-14 h-7">
            <div className="h-full rounded-r-[4px] transition-opacity"
              style={{ width: `${Math.max(1.5, (s.value / max) * 100)}%`, background: `var(--funnel-${Math.min(i + 1, 5)})`,
                       opacity: hover === null || hover === i ? 1 : 0.55 }} />
            <span className="num absolute top-1/2 -translate-y-1/2 pl-2 text-sm font-semibold"
              style={{ left: `${Math.max(1.5, (s.value / max) * 100)}%` }}>{s.value.toLocaleString('en-IN')}</span>
            {hover === i && s.detail && (
              <div className="absolute left-0 top-8 z-10 max-w-sm rounded-md border border-line bg-surface px-2 py-1 text-xs shadow-md">{s.detail}</div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

type TrendPoint = { date: string; actual: number; target: number };

// Line chart: actual (series-1) vs target (dashed gray step). One axis. Crosshair + tooltip on hover.
export function TrendChart({ title, points, unit = '' }: { title: string; points: TrendPoint[]; unit?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 520, H = 180, L = 36, R = 12, T = 12, B = 26;
  const max = Math.max(1, ...points.map((p) => Math.max(p.actual, p.target))) * 1.1;
  const x = (i: number) => L + (i * (W - L - R)) / Math.max(1, points.length - 1);
  const y = (v: number) => T + (H - T - B) * (1 - v / max);
  const ticks = [0, Math.round(max / 2), Math.round(max)];
  const line = (k: 'actual' | 'target') => points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p[k])}`).join(' ');
  const fmtDate = (d: string) => new Date(d + 'T00:00:00+05:30').toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
  return (
    <figure>
      <div className="mb-1 flex items-center justify-between">
        <figcaption className="text-xs font-semibold">{title}</figcaption>
        <div className="flex gap-3 text-[11px] text-muted">
          <span className="flex items-center gap-1"><svg width="16" height="4"><line x1="0" y1="2" x2="16" y2="2" stroke="var(--series-1)" strokeWidth="2" /></svg>Actual</span>
          <span className="flex items-center gap-1"><svg width="16" height="4"><line x1="0" y1="2" x2="16" y2="2" stroke="var(--target)" strokeWidth="2" strokeDasharray="4 3" /></svg>Target</span>
        </div>
      </div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={title}
          onMouseLeave={() => setHover(null)}
          onMouseMove={(e) => {
            const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
            const px = ((e.clientX - r.left) / r.width) * W;
            const i = Math.round(((px - L) / (W - L - R)) * (points.length - 1));
            setHover(Math.max(0, Math.min(points.length - 1, i)));
          }}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="var(--grid)" />
              <text x={L - 6} y={y(t) + 3} textAnchor="end" fontSize="10" fill="var(--muted)">{t}</text>
            </g>
          ))}
          {points.map((p, i) => (i % Math.ceil(points.length / 6) === 0 || i === points.length - 1) && (
            <text key={p.date} x={x(i)} y={H - 8} textAnchor="middle" fontSize="10" fill="var(--muted)">{fmtDate(p.date)}</text>
          ))}
          <path d={line('target')} fill="none" stroke="var(--target)" strokeWidth="2" strokeDasharray="4 3" />
          <path d={line('actual')} fill="none" stroke="var(--series-1)" strokeWidth="2" />
          {hover !== null && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="var(--muted)" strokeWidth="1" />
              <circle cx={x(hover)} cy={y(points[hover].actual)} r="4" fill="var(--series-1)" stroke="var(--surface)" strokeWidth="2" />
              <circle cx={x(hover)} cy={y(points[hover].target)} r="4" fill="var(--target)" stroke="var(--surface)" strokeWidth="2" />
            </g>
          )}
          {points.length > 0 && hover === null && (
            <text x={x(points.length - 1) - 4} y={y(points[points.length - 1].actual) - 6} textAnchor="end" fontSize="11" fontWeight="600" fill="var(--text)">
              {points[points.length - 1].actual}{unit}
            </text>
          )}
        </svg>
        {hover !== null && (
          <div className="pointer-events-none absolute top-0 rounded-md border border-line bg-surface px-2 py-1 text-xs shadow-md"
            style={{ left: `${(x(hover) / W) * 100}%`, transform: hover > points.length / 2 ? 'translateX(-105%)' : 'translateX(5%)' }}>
            <div className="font-semibold">As of {fmtDate(points[hover].date)}</div>
            <div>Actual: <span className="num font-semibold">{points[hover].actual}{unit}</span></div>
            <div>Target: <span className="num">{points[hover].target}{unit}</span></div>
          </div>
        )}
      </div>
    </figure>
  );
}

// Horizontal bars for plan scenarios (single series), values labelled.
export function ScenarioBars({ rows }: { rows: { label: string; value: number; highlight?: boolean; detail?: string }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="space-y-1.5">
      {rows.map((r, i) => (
        <div key={r.label} className="grid grid-cols-[13rem_1fr] items-center gap-3"
          onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
          <div className={`text-xs ${r.highlight ? 'font-semibold' : 'text-muted'}`}>{r.label}</div>
          <div className="relative h-6">
            <div className="h-full rounded-r-[4px]"
              style={{ width: `${(r.value / max) * 75}%`, background: r.highlight ? 'var(--series-1)' : 'var(--funnel-5)',
                       opacity: hover === null || hover === i ? 1 : 0.6 }} />
            <span className="num absolute top-1/2 -translate-y-1/2 whitespace-nowrap pl-2 text-sm font-semibold" style={{ left: `${(r.value / max) * 75}%` }}>
              ₹{r.value.toFixed(1)}L
            </span>
            {hover === i && r.detail && (
              <div className="absolute left-0 top-7 z-10 max-w-md rounded-md border border-line bg-surface px-2 py-1 text-xs shadow-md">{r.detail}</div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
