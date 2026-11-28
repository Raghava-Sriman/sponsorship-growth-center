'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

// Guided demo: walks the full weekly workflow at 15 Mar 2025 (the default date). Each step opens a page and,
// where there is a question, sends it to the AI analyst (via the 'sgc-ask' event the chat panel listens for).
type Step = { title: string; body: string; href?: string; ask?: string };
const D = '2025-03-15';
export const DEMO_STEPS: Step[] = [
  { title: '1. Detect', href: '/', ask: 'Why are we behind on partnerships?', body: 'Command center at 15 Mar 2025: 17 of 28 partnerships, 28 days left. The analyst finds 11 idle warm qualified brands (Kabir 5, Nisha 5, Riya 1) and cold campaigns with 0 confirmed. Every number is tagged [D], [A] or [S].' },
  { title: '2. Diagnose: owner load', href: '/owners', ask: 'Which owners should take those brands?', body: 'Team page: Brands stall at the handoff: Kabir owns 126 of 180 brands and no opportunities. Riya and Nisha carry 11 open deals each, Meera Iyer 8. The 7-day rule (bet 2) assigns each idle brand to the account owner with the lowest load (open opportunities + open tasks).' },
  { title: '3. Decide: rebalance', href: '/pipeline#idle', body: 'Pipeline > Idle qualified brands: the "Assign to" column shows the rebalance (Meera 6, Nisha 3, Riya 2; Kabir 0, he owns no opportunities). Brands waiting 7+ days are marked escalate. The 7-day flag is red (1 of 48 within 7 days).' },
  { title: '4. Execute: 11 tasks after Confirm', href: '/tasks', ask: 'Create tasks for them', body: 'The analyst drafts one proposal task per idle warm brand with the rebalanced owner. Nothing is saved until you click Confirm; then the 11 tasks appear on the Tasks page (or use "Rebalance: draft 11 warm tasks" on Pipeline).' },
  { title: '5. Measure', href: '/initiatives', body: 'On Pipeline, click "Proposal sent" for a few idle brands. Idle qualified falls (bet 2, KPI 2), open pipeline rises and the edit log records it. Creating tasks never moves the forecast; only opportunities and stage changes do. The 7-day rate does not improve for brands that already waited: honest, not flattering.' },
  { title: 'Move a deal', href: '/pipeline', body: 'Set "Cedar Learning festival partnership" (O032) to partner confirmed. The command center shows 18 of 28 and a simulated invoice is created [S].' },
  { title: 'Cash in hand', href: '/', ask: 'How much of that is cash in hand?', body: 'Contracted vs scheduled vs collected; ₹3,15,000 received by 15 Mar, flagged as simulated [S].' },
  { title: 'Plan check', href: '/plan', ask: 'What if the Base close rate is 40%?', body: 'Plan v5: 2025 ₹14.0L (modelled), Low ₹6.2L, Base ₹16.4L, Stretch ₹28.3L; ceiling ₹31.9L (inventory binds). At a 40% Base close rate the model gives ₹11.0L [A].' },
  { title: 'What the data cannot answer', href: '/', ask: 'Which sponsor has the biggest marketing budget?', body: 'The dataset has no sponsor budgets; the analyst says so and names the field that would answer it.' },
  { title: 'Verify', href: '/changes', body: 'What changed since last week: stage moves with ₹, new qualified brands, withdrawals. "Next week →" moves the date forward 7 days.' },
  { title: 'Post-launch', href: '/report', body: 'Results at 20 Apr (review mode, no recommendations): 24 of 28. The sponsor results report creates a renewal task at T+14 for each sponsor. Reset demo data from the Edit log when done.' },
];

export function askAnalyst(q: string) {
  window.dispatchEvent(new CustomEvent('sgc-ask', { detail: q }));
}

export default function GuidedDemo() {
  const router = useRouter();
  const [on, setOn] = useState(false);
  const [i, setI] = useState(0);
  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem('sgc-guided') ?? 'null');
      if (s) { setOn(!!s.on); setI(Math.min(Number(s.i) || 0, DEMO_STEPS.length - 1)); }
    } catch { /* storage unavailable */ }
  }, []);
  useEffect(() => {
    try { localStorage.setItem('sgc-guided', JSON.stringify({ on, i })); } catch { /* ignore */ }
  }, [on, i]);
  const step = DEMO_STEPS[i];
  const open = (s: Step) => {
    if (!s.href) return;
    const date = s.href === '/results' ? '2025-04-20' : D;
    router.push(`${s.href}?asof=${date}`);
  };
  return (
    <>
      <button onClick={() => { const v = !on; setOn(v); if (v) open(DEMO_STEPS[i]); }} aria-pressed={on}
        className={`rounded-md px-2.5 py-1 text-xs font-semibold ${on ? 'bg-accent-strong text-white' : 'border border-line hover:border-accent'}`}>
        Guided demo {on ? 'on' : 'off'}
      </button>
      {on && (
        <div role="dialog" aria-label="Guided demo"
          className="fixed bottom-5 left-5 z-40 w-[min(92vw,24rem)] rounded-xl border-2 border-accent bg-surface p-4 shadow-2xl">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-accent">
            <span>Guided demo · 15 Mar 2025 · step {i + 1} of {DEMO_STEPS.length}</span>
            <button onClick={() => setOn(false)} aria-label="Close guided demo" className="text-muted">✕</button>
          </div>
          <div className="mt-1 text-sm font-semibold">{step.title}</div>
          <p className="mt-1 text-xs leading-relaxed text-muted">{step.body}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {step.href && <button onClick={() => open(step)} className="rounded-md border border-line px-2.5 py-1 text-xs font-semibold">Open page</button>}
            {step.ask && <button onClick={() => askAnalyst(step.ask!)} className="rounded-md bg-accent-strong px-2.5 py-1 text-xs font-semibold text-white">Ask: “{step.ask}”</button>}
          </div>
          <div className="mt-3 flex items-center justify-between">
            <button disabled={i === 0} onClick={() => { setI(i - 1); open(DEMO_STEPS[i - 1]); }} className="rounded-md border border-line px-2.5 py-1 text-xs disabled:opacity-40">← Back</button>
            <div className="flex gap-1" aria-hidden>{DEMO_STEPS.map((_, k) => <span key={k} className={`h-1.5 w-1.5 rounded-full ${k === i ? 'bg-accent' : 'bg-line'}`} />)}</div>
            {i < DEMO_STEPS.length - 1
              ? <button onClick={() => { setI(i + 1); open(DEMO_STEPS[i + 1]); }} className="rounded-md bg-accent-strong px-2.5 py-1 text-xs font-semibold text-white">Next →</button>
              : <button onClick={() => { setI(0); setOn(false); }} className="rounded-md border border-line px-2.5 py-1 text-xs">Finish</button>}
          </div>
        </div>
      )}
    </>
  );
}
