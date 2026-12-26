'use client';
import ThemeToggle from '@/components/ThemeToggle';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { DATA_LABEL, DEFAULT_AS_OF, isReviewMode, lakh, parseAsOf, withAsOf } from '@/lib/format';
import { addDays } from '@/lib/dates';
import Tour from '@/components/Tour';
import { LogoMark, Wordmark } from '@/components/Logo';
import { HEAD_LABEL } from '@/lib/names';

type Item = { href: string; label: string; asOf?: string; note?: string };
const PRIMARY: Item[] = [
  { href: '/dashboard', label: 'This week' },
  { href: '/pipeline', label: 'Deals' },
  { href: '/tasks', label: 'Tasks' },
  { href: '/brief', label: 'Brief' },
];
const MORE: { label: string; items: Item[] }[] = [
  { label: 'This season', items: [
    { href: '/details', label: 'The full picture' },
    { href: '/forecast', label: 'How the forecast works' },
    { href: '/deadlines', label: 'Deadlines' },
    { href: '/campaigns', label: 'Where sponsors come from' },
    { href: '/payments', label: 'Payments', note: 'simulated' },
    { href: '/owners', label: 'Team' },
    { href: '/initiatives', label: 'Experiments' },
    { href: '/changes', label: 'What changed' },
    { href: '/budgets', label: 'Budgets' },
    { href: '/deliverables', label: 'Promises to sponsors', note: 'simulated' },
    { href: '/populations', label: 'Brand lists behind the numbers' },
  ] },
  { label: 'Before and after', items: [
    { href: '/plan', label: 'Plan for 2026' },
    { href: '/replay', label: 'Last year, replayed week by week' },
    { href: '/results', label: 'Results', asOf: '2025-04-20' },
    { href: '/report', label: 'Sponsor results report', asOf: '2025-04-20' },
    { href: '/renewals', label: 'Renewal list' },
  ] },
  { label: 'About this demo', items: [
    { href: '/', label: 'Front page' },
    { href: '/about', label: 'About and limits' },
    { href: '/proof', label: 'Copilot proof' },
    { href: '/data', label: 'Data checks' },
    { href: '/log', label: 'Edit log' },
  ] },
];

// The weekly loop. Each step opens the page where that step happens.
const STEPS = [
  { key: 'Measure', href: '/dashboard', hint: 'This week: deals, cash and days left' },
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
  if (pathname === '/dashboard' || pathname.startsWith('/details') || pathname.startsWith('/brief')) return 'Measure';
  if (['/campaigns', '/pipeline', '/deadlines'].some((p) => pathname.startsWith(p))) return 'Diagnose';
  if (['/initiatives', '/plan'].some((p) => pathname.startsWith(p))) return 'Decide';
  if (['/tasks', '/owners'].some((p) => pathname.startsWith(p))) return 'Execute';
  if (pathname.startsWith('/changes')) return 'Verify';
  return null;
}

type LoopItem = { item: string; label: string; done: boolean };
type LoopStep = { step: string; ord: number; done: boolean; items: LoopItem[] };

// Records a weekly-loop event for the selected week (sql/09_ops.sql loop_progress), then tells the strip to refresh.
function loopMark(asOf: string, step: string, item: string) {
  fetch('/api/loop', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ asof: asOf, step, item }) })
    .then(() => window.dispatchEvent(new Event('sgc-loop'))).catch(() => {});
}

// The weekly loop as a real workflow: each step has a checklist for the selected week; steps tick when their condition is met
// (Measure: viewed pace and cash; Diagnose: every red flag opened; Decide: actions chosen or tasks drafted; Execute: this week's
// tasks exist; Verify: last week's tasks compared with what moved). The current step (first not done) is highlighted.
function WeeklyLoop({ asOf, pathname, go }: { asOf: string; pathname: string; go: (path: string, date: string) => void }) {
  const sp = useSearchParams();
  const [steps, setSteps] = useState<LoopStep[]>([]);
  const [openStep, setOpenStep] = useState<string | null>(null);
  const next = addDays(asOf, 7) > DATA_END ? DATA_END : addDays(asOf, 7);
  const load = useCallback(() => {
    fetch(`/api/loop?asof=${asOf}`, { cache: 'no-store' }).then((r) => r.json()).then((j) => setSteps(Array.isArray(j.steps) ? j.steps : [])).catch(() => {});
  }, [asOf]);
  useEffect(() => { load(); }, [load, pathname]);
  // automatic ticks from what the user does
  useEffect(() => {
    if (pathname === '/dashboard') loopMark(asOf, 'Measure', 'viewed');
    if (pathname.startsWith('/changes')) loopMark(asOf, 'Verify', 'viewed');
    const flag = sp.get('flag');
    if (flag && /^[a-z0-9_]+$/.test(flag)) loopMark(asOf, 'Diagnose', `flag:${flag}`);
  }, [pathname, asOf, sp]);
  useEffect(() => {
    const onAction = (e: Event) => {
      const a = String((e as CustomEvent).detail?.action ?? '');
      if (['create_tasks', 'todo_accept', 'open_opportunity', 'change_stage', 'update_initiative'].includes(a)) loopMark(asOf, 'Decide', 'decided');
      setTimeout(load, 800);
    };
    const onChat = (e: Event) => { if (Number((e as CustomEvent).detail?.drafts ?? 0) > 0) loopMark(asOf, 'Decide', 'decided'); };
    window.addEventListener('sgc-action', onAction); window.addEventListener('sgc-chat-answered', onChat); window.addEventListener('sgc-loop', load);
    return () => { window.removeEventListener('sgc-action', onAction); window.removeEventListener('sgc-chat-answered', onChat); window.removeEventListener('sgc-loop', load); };
  }, [asOf, load]);
  const current = steps.find((x) => !x.done)?.step ?? null;
  const here = stepFor(pathname);
  const status = (k: string) => steps.find((x) => x.step === k);
  return (
    // Shown on the full picture page only; it records visits and ticks everywhere.
    <div className={`relative border-b border-line bg-surface-2 ${pathname === '/details' ? '' : 'hidden'}`} data-tour="weekly-loop">
      <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-2 px-4 py-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">Weekly loop · {asOf.slice(8)}/{asOf.slice(5, 7)}</span>
        <ol className="flex flex-wrap items-center gap-1">
          {STEPS.map((s, i) => {
            const st = status(s.key);
            const isCurrent = current === s.key;
            return (
              <li key={s.key} className="relative flex items-center gap-1">
                <button onClick={() => setOpenStep(openStep === s.key ? null : s.key)} title={s.hint} aria-current={isCurrent ? 'step' : undefined} aria-expanded={openStep === s.key}
                  data-loop-step={s.key} data-done={st?.done ? 'yes' : 'no'}
                  className={`rounded-full px-2.5 py-0.5 text-xs ${isCurrent ? 'bg-accent-strong font-semibold text-white' : st?.done ? 'border border-good/50 bg-good-bg text-good' : 'border border-line bg-surface hover:border-accent'} ${here === s.key ? 'underline underline-offset-2' : ''}`}>
                  {st?.done ? '✓' : `${i + 1}.`} {s.key}
                </button>
                {i < STEPS.length - 1 && <span aria-hidden className="text-muted">→</span>}
                {openStep === s.key && (
                  <div role="dialog" aria-label={`${s.key} checklist`} className="absolute left-0 top-7 z-40 w-[min(90vw,22rem)] rounded-lg border border-line bg-surface p-3 text-xs shadow-lg">
                    <div className="mb-1 font-semibold">{s.key}: checklist for the week of {asOf}</div>
                    <ul className="space-y-1">
                      {(st?.items ?? []).map((it) => <li key={it.item} className={it.done ? 'text-good' : 'text-muted'}>{it.done ? '✓' : '○'} {it.label}</li>)}
                    </ul>
                    <Link href={withAsOf(s.href, asOf)} onClick={() => setOpenStep(null)} className="mt-2 inline-block font-semibold text-accent">Open {s.key} →</Link>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        <button disabled={asOf >= DATA_END} onClick={() => go(`/changes?a=${asOf}`, next)}
          title={`Move the as-of date forward 7 days to ${next} and open Verify: last week's tasks vs what moved`}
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
    const read = () => { const m = document.cookie.match(/(?:^|; )sgc_role=([^;]+)/); setRole(m ? decodeURIComponent(m[1]) : 'head'); };
    read();
    window.addEventListener('sgc-role', read);
    return () => window.removeEventListener('sgc-role', read);
  }, []);
  return (
    <label className="flex items-center gap-1.5 text-xs text-muted" title="No login in this demo. Choose whose work the pages show.">
      Viewing as
      <select value={role} aria-label="Viewing as" className="max-w-[12rem] text-xs"
        onChange={(e) => {
          const v = e.target.value;
          setRole(v);
          document.cookie = `sgc_role=${encodeURIComponent(v)}; path=/; max-age=${60 * 60 * 24 * 30}; samesite=lax`;
          window.dispatchEvent(new CustomEvent('sgc-role', { detail: v }));
          router.refresh();
        }}>
        <option value="head">{HEAD_LABEL}</option>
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
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [pathname]);
  useEffect(() => {
    if (!more) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setMore(false); document.getElementById('more-button')?.focus(); } };
    const click = (e: MouseEvent) => { if (!(e.target as Element).closest('[data-more]')) setMore(false); };
    window.addEventListener('keydown', key); window.addEventListener('mousedown', click);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('mousedown', click); };
  }, [more]);
  const go = (target: string, date: string) => {
    const [path, query] = target.split('?');
    const params = new URLSearchParams(query ?? (path === pathname ? window.location.search : ''));
    if (date === DEFAULT_AS_OF) params.delete('asof'); else params.set('asof', date);
    const qs = params.toString();
    router.push(path + (qs ? '?' + qs : ''));
  };
  const active = (href: string) => href !== '/' && pathname.startsWith(href);
  const inMore = MORE.some((g) => g.items.some((i) => active(i.href)));
  const tab = (on: boolean) => `border-b-2 px-2 py-2 text-sm font-semibold sm:px-3 ${on ? 'border-accent text-ink' : 'border-transparent text-muted hover:text-ink'}`;
  return (
    <>
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-[72rem] flex-wrap items-center gap-x-6 gap-y-1 px-4 pt-2">
          <Link href={withAsOf('/', asOf)} className="flex items-center gap-2 pb-2">
            <LogoMark />
            <Wordmark className="text-base" />
          </Link>
          <nav className="order-last flex w-full items-center justify-between sm:order-none sm:w-auto sm:justify-start" aria-label="Main">
            {PRIMARY.map((l) => <Link key={l.href} href={withAsOf(l.href, asOf)} aria-current={active(l.href) ? 'page' : undefined} className={tab(active(l.href))}>{l.label}</Link>)}
            <div className="relative" data-more>
              <button id="more-button" type="button" onClick={() => setMore(!more)} aria-expanded={more} aria-haspopup="true" className={`flex items-center gap-1 ${tab(inMore || more)}`}>
                More
                <svg width="10" height="6" viewBox="0 0 10 6" aria-hidden><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
              </button>
              {more && (
                <div className="absolute right-0 z-40 max-h-[70vh] w-72 overflow-y-auto rounded-md border border-line bg-surface p-2 shadow-lg sm:left-0 sm:right-auto">
                  {MORE.map((g) => (
                    <div key={g.label} className="border-b border-line py-1 last:border-b-0">
                      <p className="px-2 py-1 text-xs font-semibold text-muted">{g.label}</p>
                      {g.items.map((l) => (
                        <Link key={l.href} href={withAsOf(l.href, l.asOf && !isReviewMode(asOf) ? l.asOf : asOf)}
                          className={`flex items-center justify-between rounded px-2 py-1.5 text-sm ${active(l.href) ? 'bg-info-bg font-semibold text-info' : 'hover:bg-surface-2'}`}>
                          {l.label}
                          {l.note && <span className="rounded bg-warn-bg px-1 text-xs font-semibold text-warn">{l.note}</span>}
                        </Link>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </nav>
          <div className="ml-auto flex w-full flex-wrap items-center gap-3 pb-2 sm:w-auto">
            <RoleSwitcher owners={owners} />
            {isPlan ? <span className="text-xs font-semibold text-muted">2026 plan</span> : (
              <label className="flex items-center gap-1.5 text-xs text-muted" title={DATA_LABEL}>
                As of
                <input type="date" value={asOf} min="2025-01-15" max={DATA_END} aria-label="As-of date"
                  onChange={(e) => go(pathname, e.target.value || DEFAULT_AS_OF)} />
              </label>
            )}
            <ThemeToggle />
          </div>
        </div>
      </header>
      {!isPlan && <WeeklyLoop asOf={asOf} pathname={pathname} go={go} />}
      <Tour />
      {!isPlan && isReviewMode(asOf) && <ReviewBanner asOf={asOf} />}
    </>
  );
}
