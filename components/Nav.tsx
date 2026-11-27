'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { DATA_LABEL, DEFAULT_AS_OF, isReviewMode, lakh, parseAsOf, withAsOf } from '@/lib/format';

const PRIMARY = [
  { href: '/', label: 'Overview' },
  { href: '/campaigns', label: 'Campaigns' },
  { href: '/pipeline', label: 'Pipeline' },
  { href: '/tasks', label: 'Tasks' },
  { href: '/initiatives', label: 'Initiatives' },
  { href: '/plan', label: 'Plan 2026' },
];
const MORE = [
  { href: '/brief', label: 'Monday brief' },
  { href: '/changes', label: 'What changed' },
  { href: '/replay', label: 'Replay / backtest' },
  { href: '/owners', label: 'Owners & campaigns' },
  { href: '/payments', label: 'Payments (simulated)' },
  { href: '/budgets', label: 'Budgets' },
  { href: '/data', label: 'Data checks' },
  { href: '/log', label: 'Edit log' },
];

export function useAsOf() {
  const sp = useSearchParams();
  return parseAsOf(sp.get('asof') ?? undefined);
}

type Review = { confirmed: number; target: number; never_closed_inr: number; never_closed_deals: number; received_before_event_inr: number };

function ReviewBanner({ asOf }: { asOf: string }) {
  const [r, setR] = useState<Review | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(`/api/review?asof=${asOf}`).then((x) => x.json()).then((j) => alive && setR(j.review ?? null)).catch(() => {});
    return () => { alive = false; };
  }, [asOf]);
  return (
    <div className="border-b border-warn/40 bg-warn-bg px-4 py-2 text-sm text-warn" role="status">
      <div className="mx-auto max-w-[1400px]">
        <b>Review mode:</b> the event ended on 13 Apr 2025, so this date shows results only and no recommendations.
        {r && <> Final: <b>{r.confirmed} of {r.target}</b> partnerships; <b>{lakh(r.never_closed_inr)}</b> of open pipeline ({r.never_closed_deals} deals) never closed;
          {' '}{lakh(r.received_before_event_inr)} cash received before the event (simulated).</>}
      </div>
    </div>
  );
}

export default function Nav() {
  const pathname = usePathname();
  const router = useRouter();
  const asOf = useAsOf();
  const isPlan = pathname.startsWith('/plan');
  const [moreOpen, setMoreOpen] = useState(false);
  const moreActive = MORE.some((l) => pathname.startsWith(l.href));
  useEffect(() => setMoreOpen(false), [pathname]);
  return (
    <>
      <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5">
          <Link href={withAsOf('/', asOf)} className="flex items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-md bg-accent-strong text-sm font-bold text-white">S</span>
            <span className="text-sm font-semibold leading-tight">Sponsorship Growth Center</span>
          </Link>
          <nav className="flex flex-wrap items-center gap-1">
            {PRIMARY.map((l) => {
              const active = l.href === '/' ? pathname === '/' : pathname.startsWith(l.href);
              return (
                <Link key={l.href} href={withAsOf(l.href, asOf)}
                  className={`rounded-md px-2.5 py-1.5 text-sm ${active ? 'bg-info-bg font-semibold text-info' : 'text-muted hover:bg-surface-2 hover:text-ink'}`}>
                  {l.label}
                </Link>
              );
            })}
            <div className="relative">
              <button onClick={() => setMoreOpen(!moreOpen)} aria-expanded={moreOpen}
                className={`rounded-md px-2.5 py-1.5 text-sm ${moreActive ? 'bg-info-bg font-semibold text-info' : 'text-muted hover:bg-surface-2 hover:text-ink'}`}>
                More ▾
              </button>
              {moreOpen && (
                <div className="absolute left-0 z-40 mt-1 w-56 rounded-lg border border-line bg-surface p-1 shadow-lg">
                  {MORE.map((l) => (
                    <Link key={l.href} href={withAsOf(l.href, asOf)}
                      className={`block rounded-md px-3 py-1.5 text-sm ${pathname.startsWith(l.href) ? 'bg-info-bg font-semibold text-info' : 'hover:bg-surface-2'}`}>
                      {l.label}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden rounded bg-neutral-bg px-2 py-1 text-xs font-medium text-muted sm:inline">
              {isPlan ? '2026 plan model' : DATA_LABEL}
            </span>
            {!isPlan && (
              <label className="flex items-center gap-2 text-xs text-muted">
                As of
                <input type="date" value={asOf} min="2025-01-15" max="2025-04-20" aria-label="As-of date"
                  onChange={(e) => {
                    const v = e.target.value || DEFAULT_AS_OF;
                    const params = new URLSearchParams(window.location.search);
                    if (v === DEFAULT_AS_OF) params.delete('asof'); else params.set('asof', v);
                    const qs = params.toString();
                    router.push(pathname + (qs ? '?' + qs : ''));
                  }} />
                <span className="hidden text-[11px] md:inline">(end of day IST)</span>
              </label>
            )}
          </div>
        </div>
      </header>
      {!isPlan && isReviewMode(asOf) && <ReviewBanner asOf={asOf} />}
    </>
  );
}
