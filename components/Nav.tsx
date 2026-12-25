'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { DATA_LABEL, DEFAULT_AS_OF, isReviewMode, lakh, parseAsOf, withAsOf } from '@/lib/format';
import { addDays } from '@/lib/dates';
import Tour, { TourLauncher } from '@/components/Tour';
import { LogoMark, Wordmark } from '@/components/Logo';
import { HEAD_LABEL } from '@/lib/names';

type Item = { href: string; label: string; asOf?: string; note?: string };
const GROUPS: { key: string; label: string; items: Item[] }[] = [
  { key: 'pre', label: 'Pre-launch', items: [
    { href: '/plan', label: 'Plan' },
    { href: '/replay', label: 'Last year, replayed week by week' },
    { href: '/data', label: 'Data checks' },
  ] },
  { key: 'during', label: 'During', items: [
    { href: '/', label: 'This week' },
    { href: '/details', label: 'The full picture' },
    { href: '/forecast', label: 'How the forecast works' },
    { href: '/brief', label: 'Monday brief' },
    { href: '/pipeline', label: 'Pipeline' },
    { href: '/deadlines', label: 'Deadlines' },
    { href: '/tasks', label: 'Tasks' },
    { href: '/initiatives', label: 'Experiments' },
    { href: '/campaigns', label: 'Analytics (campaigns)' },
    { href: '/populations', label: 'Brand lists behind the numbers' },
    { href: '/owners', label: 'Team' },
  ] },
  { key: 'post', label: 'Post-launch', items: [
    { href: '/results', label: 'Results', asOf: '2025-04-20' },
    { href: '/renewals', label: 'Renewal list' },
    { href: '/report', label: 'Sponsor results report', asOf: '2025-04-20' },
    { href: '/log', label: 'Edit log' },
  ] },
  { key: 'more', label: 'More', items: [
    { href: '/payments', label: 'Collections (payments)', note: 'simulated' },
    { href: '/budgets', label: 'Budgets (cost table)' },
    { href: '/changes', label: 'What changed' },
    { href: '/proof', label: 'Copilot proof' },
    { href: '/about', label: 'About and future scope' },
    { href: '/deliverables', label: 'Deliverables proof log', note: 'simulated' },
  ] },
];

// The weekly loop. Each step opens the page where that step happens.
const STEPS = [
  { key: 'Measure', href: '/', hint: 'This week: deals, cash and days left' },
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
  if (pathname === '/' || pathname.startsWith('/details') || pathname.startsWith('/brief')) return 'Measure';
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
    if (pathname === '/') loopMark(asOf, 'Measure', 'viewed');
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
    // Kept off the home page so it shows only the status, the actions and the forecast; it still records the visit there.
    <div className={`relative border-b border-line bg-surface-2/60 ${pathname === '/' ? 'hidden' : ''}`} data-tour="weekly-loop">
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

// One line per view: which phase it belongs to and the decision it supports (owner's brief: past / present / future views).
const VIEWS: { prefix: string; phase: string; decision: string; purpose?: string; first?: string }[] = [
  { prefix: '/plan', phase: 'Pre-launch (future)', decision: 'How many partnerships and how much cash to commit to for 2026, and which bets to fund.' },
  { prefix: '/replay', phase: 'Pre-launch (past)', decision: 'Would our flags have told us earlier in 2025? Which signals to trust in 2026.' },
  { prefix: '/data', phase: 'Pre-launch (past)', decision: 'Can we trust the numbers? Every dataset trap and whether the app handles it.' },
  { prefix: '/brief', phase: 'During (now)', decision: 'What are the three things the team does this week, and who owns each.' },
  { prefix: '/pipeline', phase: 'During (now)', decision: 'Which deals to move, which idle qualified brands to hand to whom, and which stale deals to close or drop.' },
  { prefix: '/deadlines', phase: 'During (now)', decision: 'Which deals are behind T-40, T-35, T-30 or T-7 and need action today, or a change of strategy.' },
  { prefix: '/tasks', phase: 'During (now)', decision: 'Who does what by when; what is overdue.' },
  { prefix: '/initiatives', phase: 'During (now)', decision: 'Scale, change or stop each of the five bets.' },
  { prefix: '/campaigns', phase: 'During (now)', decision: 'Which sponsor sources to scale, change or stop.' },
  { prefix: '/owners', phase: 'During (now)', decision: 'Is work balanced across owners, and who is at risk of missing T-30.' },
  { prefix: '/results', phase: 'Post-launch (past)', decision: 'How did we finish against target, and what never closed.' },
  { prefix: '/report', phase: 'Post-launch (past)', decision: 'What to show each sponsor, and when to start the renewal conversation (T+14).' },
  { prefix: '/renewals', phase: 'Post-launch (future)', decision: 'Which 2025 sponsors to approach first for 2026, and with what offer.' },
  { prefix: '/log', phase: 'Post-launch (past)', decision: 'Who changed what, and when.' },
  { prefix: '/payments', phase: 'During (now)', decision: 'Which simulated invoices to chase so cash lands before the event.' },
  { prefix: '/budgets', phase: 'During (now)', decision: 'Is each campaign and bet worth its cost per rupee raised.' },
  { prefix: '/changes', phase: 'During (now)', decision: 'Did the actions from the week before move the numbers (the Verify step).' },
  { prefix: '/deliverables', phase: 'Post-launch (past)', decision: 'Which promised sponsor deliverables have proof, and which are still owed.' },
  { prefix: '/details', phase: 'During (now)', decision: 'Where the team stands in detail: flags, funnel, cash, team and sourcing.' },
  { prefix: '/forecast', phase: 'About the numbers', decision: 'Whether to trust the forecast: its inputs, its formula and where it has been wrong.' },
  { prefix: '/about', phase: 'About', decision: 'What this tool does, how it is built, and what is deliberately not built yet.' },
];

function ViewStrip({ pathname }: { pathname: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);
  const v = VIEWS.find((x) => (x.prefix === '/' ? pathname === '/' : pathname.startsWith(x.prefix)));
  if (!v) return null;
  const help = HELP[v.prefix];
  return (
    <div className="relative border-b border-line bg-surface px-4 py-1 text-xs text-muted">
      <div className="mx-auto flex max-w-[1400px] items-center gap-2">
        <span><b className="text-ink">{v.phase}</b> · Decision this view supports: {v.decision}</span>
        {help && (
          <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label="What is this page for?" title="What is this page for?"
            className="ml-auto grid h-5 w-5 shrink-0 place-items-center rounded-full border border-line font-bold text-ink hover:border-accent">?</button>
        )}
      </div>
      {open && help && (
        <div role="dialog" aria-label="About this page" className="absolute right-4 z-40 mt-1 w-[min(92vw,24rem)] rounded-lg border border-line bg-surface p-3 text-xs text-ink shadow-lg">
          <div className="font-semibold">What this page is for</div><p className="mt-0.5 text-muted">{help.purpose}</p>
          <div className="mt-2 font-semibold">Decision it supports</div><p className="mt-0.5 text-muted">{v.decision}</p>
          <div className="mt-2 font-semibold">First thing to do</div><p className="mt-0.5 text-muted">{help.first}</p>
          <button onClick={() => setOpen(false)} className="mt-2 rounded border border-line px-2 py-0.5">Close</button>
        </div>
      )}
    </div>
  );
}

// "?" popover text per page: what it is for and the first thing to do.
const HELP: Record<string, { purpose: string; first: string }> = {
  '/details': { purpose: 'Where you are against the 28-partnership target and the north star: cash received before the fest (money received before the fest starts; excludes in-kind and unpaid; gross, with TDS tracked separately).', first: 'Read the four cards, then the decision flags.' },
  '/forecast': { purpose: 'The inputs, formula, assumptions and past accuracy of the forecast.', first: 'Read where it is likely to be wrong.' },
  '/plan': { purpose: 'The 2026 model: the funnel, scenarios, bets and capacity behind the deck, recalculated from editable assumptions.', first: 'Check the Base and Stretch cash before the fest, then try the weeks input (8 weeks = over capacity).' },
  '/replay': { purpose: 'Replays 2025 week by week to test whether the flags would have warned in time.', first: 'Slide to 10 Feb and see which flags fired.' },
  '/data': { purpose: 'Every trap in the dataset and a live pass / fail against the expected values.', first: 'Confirm every row passes; upload a changed workbook to see what moves.' },
  '/brief': { purpose: 'The Monday review on one page: pace, red and amber flags, overdue tasks and three actions with owners.', first: 'Turn one action into a task (it asks you to confirm).' },
  '/pipeline': { purpose: 'Every deal with stage, value and owner; idle qualified brands; stale deals.', first: 'Hand the idle warm brands to the suggested owners, or move a deal to its next stage.' },
  '/deadlines': { purpose: 'One bar per open deal against T-40, T-35, T-30 and T-7; red rows are behind.', first: 'Open the alerts list and create a task for the most urgent red deal.' },
  '/tasks': { purpose: 'Who does what by when; overdue tasks are highlighted against the as-of date.', first: 'Filter by owner and close anything done.' },
  '/initiatives': { purpose: 'The five bets with their KPI, owner, budget and scale / change / stop flag.', first: 'Find any bet flagged change or stop and read its action.' },
  '/campaigns': { purpose: 'Every sponsor campaign with stage counts, conversion, reply rate by touch and cost per rupee raised.', first: 'Compare warm and cold campaigns: which source closes?' },
  '/owners': { purpose: 'The team view: each owner\'s brands, open deals, tasks, overdue items and deals at risk.', first: 'Look for an owner with many brands and no open deals: that is where brands stall.' },
  '/results': { purpose: 'How 2025 finished against the target, after the event (review mode, results only).', first: 'Read what never closed.' },
  '/report': { purpose: 'A results report per sponsor with deliverable proof status (simulated).', first: 'Create the T+14 renewal task for a sponsor.' },
  '/renewals': { purpose: 'The 2025 sponsors and their 2026 renewal status.', first: 'Draft outreach for the largest 2025 sponsor (nothing is sent).' },
  '/log': { purpose: 'Every edit with who, what, old and new value; reset the demo data here.', first: 'Check the last change, or reset the demo before a walkthrough.' },
  '/payments': { purpose: 'Simulated invoices and receipts: what is due before the event and what has been received.', first: 'Mark a matured invoice received and watch the cash numbers move.' },
  '/budgets': { purpose: 'Costs per campaign and bet, and cost per rupee raised.', first: 'Find the campaign with the lowest cost per rupee raised.' },
  '/changes': { purpose: 'What changed between two dates: stage moves, new qualified brands, withdrawals.', first: 'Compare last week with this week (the Verify step).' },
  '/deliverables': { purpose: 'What each sponsor was promised and whether proof was logged (simulated).', first: 'Find deliverables still pending proof.' },
  '/about': { purpose: 'What the tool does, how it is built and what is deliberately not built.', first: 'Read the future scope.' },
};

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
      <select value={role} aria-label="Viewing as" className="max-w-[9rem] text-xs"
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
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  useEffect(() => setOpenGroup(null), [pathname]);
  const go = (target: string, date: string) => {
    const [path, query] = target.split('?');
    const params = new URLSearchParams(query ?? (path === pathname ? window.location.search : ''));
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
            <LogoMark />
            <span className="leading-tight"><Wordmark className="text-base" /><span className="block text-[10px] text-muted">From prospect to payment.</span></span>
          </Link>
          <div role="group" aria-label="Workspace" className="flex rounded-md border border-line text-xs" data-tour="workspace">
            <Link href={withAsOf('/', asOf)} title="All date-based views of CampusFest 2025 (2025 targets: 28 partnerships)"
              className={`rounded-l-md px-2 py-1 ${!isPlan ? 'bg-accent-strong font-semibold text-white' : 'hover:bg-surface-2'}`}>2025 season</Link>
            <Link href="/plan" title="The 2026 plan: model, initiative definitions, budget, team and 2026 cash targets"
              className={`rounded-r-md px-2 py-1 ${isPlan ? 'bg-accent-strong font-semibold text-white' : 'hover:bg-surface-2'}`}>2026 plan</Link>
          </div>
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
            <TourLauncher />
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
      <ViewStrip pathname={pathname} />
      <Tour />
      {!isPlan && isReviewMode(asOf) && <ReviewBanner asOf={asOf} />}
    </>
  );
}
