'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { DATA_LABEL, DEFAULT_AS_OF, isReviewMode, lakh, parseAsOf, withAsOf } from '@/lib/format';
import { addDays } from '@/lib/dates';
import GuidedDemo from '@/components/GuidedDemo';

type Item = { href: string; label: string; asOf?: string; note?: string };
const GROUPS: { key: string; label: string; items: Item[] }[] = [
  { key: 'pre', label: 'Pre-launch', items: [
    { href: '/plan', label: 'Plan' },
    { href: '/replay', label: '2025 Review and Replay' },
    { href: '/data', label: 'Data checks' },
  ] },
  { key: 'during', label: 'During', items: [
    { href: '/', label: 'Command center' },
    { href: '/brief', label: 'Monday brief' },
    { href: '/pipeline', label: 'Pipeline' },
    { href: '/deadlines', label: 'Deadlines' },
    { href: '/tasks', label: 'Tasks' },
    { href: '/initiatives', label: 'Initiatives' },
    { href: '/campaigns', label: 'Campaigns' },
    { href: '/owners', label: 'Team' },
  ] },
  { key: 'post', label: 'Post-launch', items: [
    { href: '/results', label: 'Results', asOf: '2025-04-20' },
    { href: '/renewals', label: 'Renewal list' },
    { href: '/report', label: 'Sponsor results report', asOf: '2025-04-20' },
    { href: '/log', label: 'Edit log' },
  ] },
  { key: 'more', label: 'More', items: [
    { href: '/payments', label: 'Payments', note: 'simulated' },
    { href: '/budgets', label: 'Budgets (cost table)' },
    { href: '/changes', label: 'What changed' },
    { href: '/deliverables', label: 'Deliverables proof log', note: 'simulated' },
  ] },
];

// The weekly loop. Each step opens the page where that step happens.
const STEPS = [
  { key: 'Measure', href: '/', hint: 'Command center: north star, KPIs, pace' },
  { key: 'Diagnose', href: '/campaigns', hint: 'Where deals stall, by campaign and stage' },
  { key: 'Decide', href: '/initiatives', hint: 'Slide-3 flags: scale, change or stop each bet' },
  { key: 'Execute', href: '/tasks', hint: 'Tasks and owners for the week' },
  { key: 'Verify', href: '/changes', hint: 'What changed since last week' },
];
const DATA_END = '2025-04-20';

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

function stepFor(pathname: string) {
  if (pathname === '/' || pathname.startsWith('/brief')) return 'Measure';
  if (['/campaigns', '/pipeline', '/deadlines'].some((p) => pathname.startsWith(p))) return 'Diagnose';
  if (['/initiatives', '/plan'].some((p) => pathname.startsWith(p))) return 'Decide';
  if (['/tasks', '/owners'].some((p) => pathname.startsWith(p))) return 'Execute';
  if (pathname.startsWith('/changes')) return 'Verify';
  return null;
}

function WeeklyLoop({ asOf, pathname, go }: { asOf: string; pathname: string; go: (path: string, date: string) => void }) {
  const current = stepFor(pathname);
  const next = addDays(asOf, 7) > DATA_END ? DATA_END : addDays(asOf, 7);
  return (
    <div className="border-b border-line bg-surface-2/60">
      <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-2 px-4 py-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">Weekly loop</span>
        <ol className="flex flex-wrap items-center gap-1">
          {STEPS.map((s, i) => (
            <li key={s.key} className="flex items-center gap-1">
              <Link href={withAsOf(s.href, asOf)} title={s.hint} aria-current={current === s.key ? 'step' : undefined}
                className={`rounded-full px-2.5 py-0.5 text-xs ${current === s.key ? 'bg-accent-strong font-semibold text-white' : 'border border-line bg-surface hover:border-accent'}`}>
                {i + 1}. {s.key}
              </Link>
              {i < STEPS.length - 1 && <span aria-hidden className="text-muted">→</span>}
            </li>
          ))}
        </ol>
        <button disabled={asOf >= DATA_END} onClick={() => go('/', next)}
          title={`Move the as-of date forward 7 days to ${next} and start again at Measure`}
          className="ml-auto rounded-md border border-line bg-surface px-2.5 py-1 text-xs font-semibold hover:border-accent disabled:opacity-40">
          Next week → {next.slice(8)}/{next.slice(5, 7)}
        </button>
      </div>
    </div>
  );
}

function RoleSwitcher({ owners }: { owners: { owner_id: string; owner_name: string }[] }) {
  const router = useRouter();
  const [role, setRole] = useState('head');
  useEffect(() => {
    const m = document.cookie.match(/(?:^|; )sgc_role=([^;]+)/);
    if (m) setRole(decodeURIComponent(m[1]));
  }, []);
  return (
    <label className="flex items-center gap-1.5 text-xs text-muted" title="Demo only: no login. Changes what the home, deadlines, pipeline and tasks pages show.">
      <span className="rounded bg-warn-bg px-1.5 py-0.5 font-semibold text-warn">Demo: switch role</span>
      <select value={role} aria-label="Demo: switch role" className="max-w-[11rem] text-xs"
        onChange={(e) => {
          const v = e.target.value;
          setRole(v);
          document.cookie = `sgc_role=${encodeURIComponent(v)}; path=/; max-age=${60 * 60 * 24 * 30}; samesite=lax`;
          router.refresh();
        }}>
        <option value="head">Sponsorship head</option>
        {owners.map((o) => <option key={o.owner_id} value={o.owner_id}>Owner: {o.owner_name}</option>)}
      </select>
    </label>
  );
}

export default function Nav({ owners = [] }: { owners?: { owner_id: string; owner_name: string }[] }) {
  const pathname = usePathname();
  const router = useRouter();
  const asOf = useAsOf();
  const isPlan = pathname.startsWith('/plan');
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  useEffect(() => setOpenGroup(null), [pathname]);
  const go = (path: string, date: string) => {
    const params = new URLSearchParams(path === pathname ? window.location.search : '');
    if (date === DEFAULT_AS_OF) params.delete('asof'); else params.set('asof', date);
    const qs = params.toString();
    router.push(path + (qs ? '?' + qs : ''));
  };
  const active = (href: string) => (href === '/' ? pathname === '/' : pathname.startsWith(href));
  return (
    <>
      <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
          <Link href={withAsOf('/', asOf)} className="flex items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-md bg-accent-strong text-sm font-bold text-white">S</span>
            <span className="text-sm font-semibold leading-tight">Sponsorship Growth Center</span>
          </Link>
          <nav className="flex flex-wrap items-center gap-1" aria-label="Main">
            {GROUPS.map((g) => {
              const groupActive = g.items.some((i) => active(i.href));
              return (
                <div key={g.key} className="relative">
                  <button onClick={() => setOpenGroup(openGroup === g.key ? null : g.key)} aria-expanded={openGroup === g.key}
                    className={`rounded-md px-2.5 py-1.5 text-sm ${groupActive ? 'bg-info-bg font-semibold text-info' : 'text-muted hover:bg-surface-2 hover:text-ink'}`}>
                    {g.label} ▾
                  </button>
                  {openGroup === g.key && (
                    <div className="absolute left-0 z-40 mt-1 w-60 rounded-lg border border-line bg-surface p-1 shadow-lg">
                      {g.items.map((l) => (
                        <Link key={l.href} href={withAsOf(l.href, l.asOf && !isReviewMode(asOf) ? l.asOf : asOf)}
                          className={`flex items-center justify-between rounded-md px-3 py-1.5 text-sm ${active(l.href) ? 'bg-info-bg font-semibold text-info' : 'hover:bg-surface-2'}`}>
                          {l.label}
                          {l.note && <span className="rounded bg-warn-bg px-1 text-[10px] font-semibold text-warn">{l.note}</span>}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
          <div className="ml-auto flex flex-wrap items-center gap-3">
            <RoleSwitcher owners={owners} />
            <GuidedDemo />
            <span className="hidden rounded bg-neutral-bg px-2 py-1 text-xs font-medium text-muted xl:inline">
              {isPlan ? '2026 plan model' : DATA_LABEL}
            </span>
            {!isPlan && (
              <label className="flex items-center gap-2 text-xs text-muted">
                As of
                <input type="date" value={asOf} min="2025-01-15" max={DATA_END} aria-label="As-of date"
                  onChange={(e) => go(pathname, e.target.value || DEFAULT_AS_OF)} />
              </label>
            )}
          </div>
        </div>
      </header>
      {!isPlan && <WeeklyLoop asOf={asOf} pathname={pathname} go={go} />}
      {!isPlan && isReviewMode(asOf) && <ReviewBanner asOf={asOf} />}
    </>
  );
}
