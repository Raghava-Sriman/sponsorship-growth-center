'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { act } from '@/lib/client';
import { lakh } from '@/lib/format';

// One short tour: behind target -> warm brands idle -> the tool drafts tasks -> the team owns them -> the effect on the forecast.
// It opens only when the visitor asks for it. Every number comes from /api/tour; nothing about particular records is written here.
type Facts = {
  signed: number; goal: number; days_left: number; forecast_deals: number; forecast_cash: number;
  idle: { brand_id: string; owner_id: string }[]; idle_value: number | null;
};
type State = { open: boolean; idx: number; before: number | null };
const D = '2025-03-15';
const KEY = 'sgc-tour-v2';
const CLOSED: State = { open: false, idx: 0, before: null };
const read = (): State => { try { return { ...CLOSED, ...JSON.parse(sessionStorage.getItem(KEY) ?? '{}') }; } catch { return CLOSED; } };
const write = (s: State) => { try { sessionStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage unavailable */ } };

type Step = { title: string; route: string; target: string; text: (f: Facts, s: State) => string };
const STEPS: Step[] = [
  { title: 'The team is behind', route: '/', target: 'status',
    text: (f) => `It is 15 March. ${f.signed} of ${f.goal} sponsor deals are signed, ${f.days_left} days remain, and the forecast ends near ${Math.round(f.forecast_deals)}.` },
  { title: 'Interested brands are waiting', route: '/', target: 'top-actions',
    text: (f) => f.idle.length
      ? `The first action: ${f.idle.length} brands that already showed interest have no proposal. Sending them is worth about ${lakh(f.idle_value)} to the forecast.`
      : 'Every interested brand already has a proposal in your copy. Use "Reset demo" above to start again.' },
  { title: 'The tool drafts the tasks', route: '/', target: 'top-actions',
    text: () => 'Press "Create task" on the first action. You see a draft, one task per owner. Nothing is saved until you press Confirm.' },
  { title: 'Each task has an owner', route: '/tasks', target: 'task-list',
    text: () => 'The confirmed tasks are here with owners and due dates. They are saved in your own copy of the demo; other visitors do not see them.' },
  { title: 'Send the proposals, see the forecast move', route: '/', target: 'forecast',
    text: (f, s) => s.before !== null && !f.idle.length
      ? `Forecast cash before the fest: ${lakh(f.forecast_cash)}, up from ${lakh(s.before)}. A task does not move the forecast; a proposal does.`
      : `Forecast cash before the fest is ${lakh(f.forecast_cash)}. Tasks do not change it. Record the proposals as sent to see what does.` },
];

export function TourButton({ label = 'Show me how it works (5 steps)' }: { label?: string }) {
  return (
    <button type="button" data-tour="tour-launcher" onClick={() => window.dispatchEvent(new Event('sgc-tour'))}
      className="rounded-md border border-line px-3 py-1.5 text-sm font-semibold hover:border-accent">{label}</button>
  );
}

function Spotlight({ target }: { target: string }) {
  const [box, setBox] = useState<DOMRect | null>(null);
  const scrolled = useRef<string | null>(null);
  useEffect(() => {
    scrolled.current = null;
    const tick = () => {
      const el = document.querySelector(`[data-tour="${target}"]`);
      if (!el) { setBox(null); return; }
      if (scrolled.current !== target) { el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -90); scrolled.current = target; }
      setBox(el.getBoundingClientRect());
    };
    tick();
    const id = window.setInterval(tick, 400);
    window.addEventListener('scroll', tick, true); window.addEventListener('resize', tick);
    return () => { window.clearInterval(id); window.removeEventListener('scroll', tick, true); window.removeEventListener('resize', tick); };
  }, [target]);
  if (!box) return null;
  return <div aria-hidden className="pointer-events-none fixed z-[45] rounded-xl ring-2 ring-accent"
    style={{ top: box.top - 6, left: box.left - 6, width: box.width + 12, height: box.height + 12 }} />;
}

export default function Tour() {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [s, setS] = useState<State>(CLOSED);
  const [facts, setFacts] = useState<Facts | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const update = useCallback((patch: Partial<State>) => setS((prev) => { const n = { ...prev, ...patch }; write(n); return n; }), []);

  const load = useCallback(async () => {
    setErr(null);
    try {
      const j = await (await fetch(`/api/tour?asof=${D}`, { cache: 'no-store' })).json();
      if (j.error) throw new Error(j.error);
      setFacts(j);
    } catch (e) { setErr(`Could not load the figures: ${e instanceof Error ? e.message : String(e)}`); }
  }, []);

  useEffect(() => {
    setS(read());
    const start = () => update({ open: true, idx: 0, before: null });
    const changed = () => { if (read().open) void load(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') update({ open: false }); };
    window.addEventListener('sgc-tour', start); window.addEventListener('sgc-action', changed); window.addEventListener('keydown', key);
    return () => { window.removeEventListener('sgc-tour', start); window.removeEventListener('sgc-action', changed); window.removeEventListener('keydown', key); };
  }, [update, load]);

  const step = STEPS[s.idx];
  useEffect(() => {
    if (!s.open) return;
    void load();
    if (pathname !== step.route || sp.get('asof') !== D) router.push(`${step.route}?asof=${D}`);
  }, [s.open, s.idx]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!s.open) return null;
  const send = async () => {
    if (!facts) return;
    setBusy(true); setErr(null);
    try {
      update({ before: facts.forecast_cash });
      for (const b of facts.idle) await act('open_opportunity', { brand_id: b.brand_id, owner_id: b.owner_id, effective_at: `${D}T23:00:00+05:30` }, D);
      await load();
      router.refresh();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const last = s.idx === STEPS.length - 1;
  return (
    <>
      <Spotlight target={step.target} />
      <div role="dialog" aria-label="Guided tour" data-testid="tour-panel"
        className="fixed inset-x-2 bottom-2 z-[55] rounded-xl border border-accent bg-surface p-4 text-sm shadow-2xl sm:inset-x-auto sm:bottom-20 sm:right-5 sm:w-96">
        <div className="flex items-center justify-between text-xs text-muted">
          <span>Step {s.idx + 1} of {STEPS.length}</span>
          <button type="button" onClick={() => update({ open: false })} className="rounded px-1 underline">Skip the tour</button>
        </div>
        <h2 className="mt-1 text-base font-semibold" data-testid="tour-title">{step.title}</h2>
        <p className="mt-1" data-testid="tour-text" aria-live="polite">{facts ? step.text(facts, s) : 'Loading the figures…'}</p>
        {err && <p role="alert" className="mt-2 text-bad">{err}</p>}
        {last && facts && facts.idle.length > 0 && (
          <button type="button" data-testid="tour-action" disabled={busy} onClick={send} className="mt-2 rounded-md bg-accent-strong px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60">
            {busy ? 'Recording…' : `Record ${facts.idle.length} proposals as sent (demo only)`}
          </button>
        )}
        <div className="mt-3 flex justify-between">
          <button type="button" disabled={s.idx === 0} onClick={() => update({ idx: s.idx - 1 })} className="rounded-md border border-line px-3 py-1 text-xs disabled:opacity-40">Back</button>
          {last
            ? <button type="button" onClick={() => update({ open: false })} className="rounded-md bg-accent-strong px-3 py-1 text-xs font-semibold text-white">Finish</button>
            : <button type="button" data-testid="tour-next" onClick={() => update({ idx: s.idx + 1 })} className="rounded-md bg-accent-strong px-3 py-1 text-xs font-semibold text-white">Next</button>}
        </div>
      </div>
    </>
  );
}
