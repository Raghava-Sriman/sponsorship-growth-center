'use client';
import { useEffect, useState } from 'react';
import { TaskDraftButton } from '@/components/pipeline';

type Options = { review: boolean; flags: { key: string; name: string; flag: string }[]; brands: { id: string; name: string; why: string }[] };
type Answer = {
  title: string; lines: string[]; records: { id: string; name: string; note: string }[]; source: string[]; message?: string;
  tasks?: { title: string; description: string; owner_id?: string; owner_name?: string; due_date: string; related_brand_id?: string }[];
};

const select = 'min-w-0 flex-1 text-xs';
const button = 'rounded-md bg-accent-strong px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50';

export default function CopilotActions({ asOf, onAskAi }: { asOf: string; onAskAi: (q: string) => void }) {
  const [opts, setOpts] = useState<Options | null>(null);
  const [flag, setFlag] = useState('');
  const [brand, setBrand] = useState('');
  const [send, setSend] = useState('all');
  const [delay, setDelay] = useState('0');
  const [rate, setRate] = useState('');
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setOpts(null); setAnswer(null); setErr(null);
    fetch(`/api/copilot?asof=${asOf}`).then((r) => r.json()).then((j: Options & { error?: string }) => {
      if (!alive) return;
      if (j.error) throw new Error(j.error);
      setOpts(j); setFlag(j.flags[0]?.key ?? ''); setBrand(j.brands[0]?.id ?? '');
    }).catch((e) => alive && setErr(`Could not load the choices: ${e.message}`));
    return () => { alive = false; };
  }, [asOf]);

  const run = async (body: Record<string, unknown>) => {
    setBusy(true); setErr(null);
    try {
      const j = await (await fetch('/api/copilot', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, asOf }) })).json();
      if (j.error) throw new Error(j.error);
      setAnswer(j);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };

  if (!opts) return <p className="text-xs text-muted" role="status">{err ?? 'Loading…'}</p>;
  if (opts.review) return <p className="text-xs text-muted">The fest is over on this date, so there is nothing left to act on. You can still ask the AI about the results.</p>;
  const brandName = opts.brands.find((b) => b.id === brand)?.name;
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted">Instant answers, written by rules from the app&apos;s data (no AI).</p>
      <div className="space-y-1">
        <label className="block text-xs font-semibold" htmlFor="cp-flag">Explain a warning</label>
        {opts.flags.length ? (
          <div className="flex gap-2"><select id="cp-flag" className={select} value={flag} onChange={(e) => setFlag(e.target.value)}>{opts.flags.map((f) => <option key={f.key} value={f.key}>{f.name} ({f.flag})</option>)}</select>
            <button type="button" className={button} disabled={busy} onClick={() => run({ action: 'explain_flag', key: flag })}>Explain</button></div>
        ) : <p className="text-xs text-muted">No warnings on this date.</p>}
      </div>
      <div className="space-y-1">
        <label className="block text-xs font-semibold" htmlFor="cp-brand">Draft a follow-up</label>
        {opts.brands.length ? (
          <div className="flex gap-2"><select id="cp-brand" className={select} value={brand} onChange={(e) => setBrand(e.target.value)}>{opts.brands.map((b) => <option key={b.id + b.why} value={b.id}>{b.name} ({b.why})</option>)}</select>
            <button type="button" className={button} disabled={busy} onClick={() => run({ action: 'follow_up', brand })}>Draft</button></div>
        ) : <p className="text-xs text-muted">No brand is waiting on this date.</p>}
      </div>
      <fieldset className="space-y-1">
        <legend className="text-xs font-semibold">What if we send the waiting proposals</legend>
        <div className="flex gap-2">
          <select aria-label="How many" className={select} value={send} onChange={(e) => setSend(e.target.value)}><option value="all">all of them</option><option value="6">the best 6</option><option value="3">the best 3</option></select>
          <select aria-label="When" className={select} value={delay} onChange={(e) => setDelay(e.target.value)}><option value="0">today</option><option value="7">in a week</option><option value="14">in two weeks</option></select>
          <select aria-label="Share that close" className={select} value={rate} onChange={(e) => setRate(e.target.value)}><option value="">usual close rate</option><option value="0.3">30% close</option><option value="0.4">40% close</option><option value="0.6">60% close</option></select>
          <button type="button" className={button} disabled={busy} onClick={() => run({ action: 'what_if', brands: send === 'all' ? null : Number(send), delay: Number(delay), closeRate: rate === '' ? null : Number(rate) })}>Work it out</button>
        </div>
      </fieldset>
      {err && <p role="alert" className="text-xs text-bad">{err}</p>}
      {answer && (
        <section className="space-y-2 rounded-lg border border-line p-3" aria-live="polite" data-testid="rule-answer">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-muted">Written by rules, not AI</div>
          <h3 className="text-sm font-semibold">{answer.title}</h3>
          {answer.lines.map((l) => <p key={l} className="text-xs">{l}</p>)}
          {answer.message && (
            <>
              <textarea aria-label="Draft message" className="h-44 w-full text-xs" defaultValue={answer.message} key={answer.message} id="cp-message" />
              <button type="button" className="rounded border border-line px-2 py-0.5 text-[11px] font-semibold" onClick={() => { void navigator.clipboard?.writeText((document.getElementById('cp-message') as HTMLTextAreaElement).value); }}>Copy message</button>
              <button type="button" className="ml-2 rounded border border-line px-2 py-0.5 text-[11px] font-semibold" onClick={() => onAskAi(`Draft a follow-up email for ${brandName}`)}>Ask the AI to write one</button>
            </>
          )}
          {answer.tasks && <div><TaskDraftButton small label="Create follow-up task" tasks={answer.tasks} /></div>}
          <details className="text-[11px] text-muted">
            <summary className="cursor-pointer font-semibold">Records used ({answer.records.length})</summary>
            {answer.records.length === 0 ? <p>Built from totals; no individual records.</p> : <ul className="mt-1 max-h-40 overflow-auto">{answer.records.map((r) => <li key={r.id + r.name}>{r.id} {r.name}: {r.note}</li>)}</ul>}
            <p className="mt-1">From: {answer.source.join(', ')}</p>
          </details>
        </section>
      )}
    </div>
  );
}
