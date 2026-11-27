'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

// Guided demo: walks the full weekly workflow at 15 Mar 2025 (the default date). Each step opens a page and,
// where there is a question, sends it to the AI analyst (via the 'sgc-ask' event the chat panel listens for).
type Step = { title: string; body: string; href?: string; ask?: string };
const D = '2025-03-15';
export const DEMO_STEPS: Step[] = [
  { title: 'Measure', href: '/', body: 'Command center at 15 Mar 2025: the north star (cash received before the fest, simulated), forecast, open pipeline and 28 days left. 17 of 28 partnerships confirmed; pace is OK.' },
  { title: 'Diagnose with the analyst', href: '/', ask: 'Why are we behind on partnerships?', body: 'Expect: 17 vs 28; cold campaigns 0 confirmed; 11 idle warm qualified brands. Every number is tagged [D], [A] or [S].' },
  { title: 'Decide', href: '/initiatives', ask: 'What should we do this week?', body: 'The five bets with their slide-3 flags. The analyst proposes actions with owners.' },
  { title: 'Execute: tasks', href: '/tasks', ask: 'Create tasks for them', body: 'The analyst drafts tasks. Click Confirm in the chat; only Confirm writes to the Tasks page.' },
  { title: 'Execute: deadlines', href: '/deadlines', body: 'Every open deal has passed T-30 (MoU lock, 13 Mar), so all 30 are red; 16 also missed T-40. Use Create task on an alert (it asks you to confirm first).' },
  { title: 'Move a deal', href: '/pipeline', body: 'Open "Cedar Learning festival partnership" (O032), set the stage to partner confirmed and save. The command center then shows 18 of 28, and the edit log records the change.' },
  { title: 'Cash in hand', href: '/', ask: 'How much of that is cash in hand?', body: 'Expect ₹3,15,000 received by 15 Mar, flagged as simulated [S].' },
  { title: 'Plan check', href: '/plan', ask: 'What if the warm close rate is 60%?', body: 'Plan v4: base ₹16.1L, stretch ₹28.3L; 818 h against 1,200 h (8 weeks = over capacity). At 60%: base ₹10.8L, stretch ₹21.1L [A].' },
  { title: 'What the data cannot answer', href: '/', ask: 'Which sponsor has the biggest marketing budget?', body: 'The dataset has no sponsor budgets; the analyst says so and names the data that would answer it.' },
  { title: 'Copilot: draft outreach', href: '/renewals', ask: 'Draft an outreach email and proposal outline for Cedar Learning', body: 'Uses the brand segment, a suggested tier, the last interaction and renewal status. Guesses are tagged [A]. Nothing is sent.' },
  { title: 'Verify', href: '/changes', body: 'What changed since last week: new confirmations, stage moves and qualification changes, with the edit log behind them. "Next week →" moves the date forward 7 days.' },
  { title: 'Post-launch', href: '/results', body: 'Results at 20 Apr (review mode): 24 of 28, ₹14.4L of pipeline never closed, renewal list and deliverables proof log. Reset demo data from the Edit log when done.' },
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
