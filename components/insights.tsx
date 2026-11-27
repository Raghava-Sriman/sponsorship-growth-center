'use client';
import { useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { act } from '@/lib/client';

type Result = {
  ok: boolean; source: string; error?: string; restored?: boolean;
  changes: { metric: string; before: string | number; after: string | number }[];
  checks: { check: string; before: boolean | null; after: boolean; actual: string }[];
};

// Upload a workbook (or restore the original): confirm dialog, then shows what changed and the re-run data checks.
export function DatasetUpload() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<'upload' | 'restore' | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const run = async () => {
    setBusy(true); setErr(null); setResult(null);
    try {
      const fd = new FormData();
      fd.set('confirm', 'REPLACE');
      if (mode === 'restore') fd.set('restore', '1'); else if (file) fd.set('file', file);
      const res = await fetch('/api/dataset', { method: 'POST', body: fd });
      const j = await res.json();
      if (j.error && !j.source) throw new Error(j.error);
      setResult(j);
      router.refresh();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); setMode(null); setTyped(''); }
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <a href="/api/dataset" className="rounded-md border border-line px-3 py-1.5 text-xs font-semibold">⬇ Download original dataset (.xlsx)</a>
        <label className="flex items-center gap-2 text-xs">
          <input type="file" accept=".xlsx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="Dataset file" />
        </label>
        <button disabled={!file || busy} onClick={() => setMode('upload')} className="rounded-md bg-accent-strong px-3 py-1.5 text-xs font-semibold text-white">⬆ Upload and re-seed</button>
        <button disabled={busy} onClick={() => setMode('restore')} className="rounded-md border border-line px-3 py-1.5 text-xs">Restore original</button>
        {busy && <span className="text-xs text-muted">Re-seeding… this takes up to a minute</span>}
      </div>
      {err && <div className="text-sm text-bad">{err}</div>}
      {mode && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-xl border border-line bg-surface p-5 shadow-2xl">
            <h3 className="text-base font-semibold">{mode === 'restore' ? 'Restore the original dataset?' : `Replace all data with ${file?.name}?`}</h3>
            <p className="mt-2 text-sm text-muted">Every source table is emptied and reloaded with the same cleaning rules (blank rows dropped, duplicate IDs removed).
              Tasks, app edits and budgets are cleared; settings, assumptions, thresholds and simulated payments are re-seeded. If the load fails, the original dataset is restored.</p>
            <label className="mt-3 block text-xs text-muted">Type REPLACE to confirm
              <input className="mt-1 w-full" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus /></label>
            <div className="mt-4 flex justify-end gap-2">
              <button className="rounded-md border border-line px-3 py-1.5 text-xs" onClick={() => setMode(null)}>Cancel</button>
              <button disabled={typed !== 'REPLACE'} className="rounded-md bg-bad px-3 py-1.5 text-xs font-semibold text-white" onClick={run}>Replace data</button>
            </div>
          </div>
        </div>
      )}
      {result && (
        <div className={`rounded-lg border p-3 text-sm ${result.ok ? 'border-line' : 'border-bad/40 bg-bad-bg text-bad'}`}>
          <div className="font-semibold">{result.ok ? `Loaded ${result.source}` : `Load failed: ${result.error}${result.restored ? ' (original dataset restored)' : ''}`}</div>
          {result.ok && (
            <>
              <div className="mt-2 text-xs font-semibold text-muted">What changed ({result.changes.length})</div>
              {result.changes.length === 0 ? <div className="text-xs text-muted">No metric changed.</div> : (
                <table className="data mt-1"><thead><tr><th>Metric</th><th className="r">Before</th><th className="r">After</th></tr></thead>
                  <tbody>{result.changes.map((c) => <tr key={c.metric}><td>{c.metric}</td><td className="r">{String(c.before)}</td><td className="r font-semibold">{String(c.after)}</td></tr>)}</tbody></table>
              )}
              <div className="mt-2 text-xs font-semibold text-muted">Data checks after the load: {result.checks.filter((c) => c.after).length} of {result.checks.length} pass</div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// Weekly date slider for the replay page.
export function WeekSlider({ weeks, current }: { weeks: string[]; current: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const idx = Math.max(0, weeks.indexOf(current));
  const go = (i: number) => {
    const p = new URLSearchParams(sp.toString());
    p.set('week', weeks[i]);
    router.push(`${pathname}?${p.toString()}`);
  };
  const fmt = (d: string) => new Date(d + 'T00:00:00+05:30').toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
  return (
    <div>
      <div className="flex items-center gap-3">
        <button className="rounded-md border border-line px-2 py-1 text-xs" disabled={idx === 0} onClick={() => go(idx - 1)}>◀</button>
        <input type="range" min={0} max={weeks.length - 1} value={idx} onChange={(e) => go(Number(e.target.value))} className="flex-1 accent-[var(--series-1)]" aria-label="Week" />
        <button className="rounded-md border border-line px-2 py-1 text-xs" disabled={idx === weeks.length - 1} onClick={() => go(idx + 1)}>▶</button>
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-muted">{weeks.map((w, i) => <span key={w} className={i === idx ? 'font-semibold text-ink' : ''}>{fmt(w)}</span>)}</div>
    </div>
  );
}

type Cost = { id: number; scope: string; scope_id: string; category: string; amount_inr: number; simulated: boolean; note: string | null };
const CATS = ['collateral', 'activation delivery', 'stall', 'travel'];

export function CostRow({ c }: { c: Cost }) {
  const router = useRouter();
  const [amt, setAmt] = useState(String(c.amount_inr));
  const [cat, setCat] = useState(c.category);
  const [err, setErr] = useState<string | null>(null);
  const dirty = Number(amt) !== Number(c.amount_inr) || cat !== c.category;
  return (
    <tr>
      <td className="text-xs">{c.scope} {c.scope_id}</td>
      <td><select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category">{CATS.map((x) => <option key={x}>{x}</option>)}</select></td>
      <td className="r"><input className="w-28 text-right" value={amt} onChange={(e) => setAmt(e.target.value)} aria-label="Amount" /></td>
      <td className="text-xs">{c.simulated ? <span className="font-semibold text-warn">simulated</span> : 'entered'}</td>
      <td className="text-xs text-muted">{c.note}</td>
      <td className="whitespace-nowrap">
        {dirty && <button className="mr-2 text-xs font-semibold text-accent" onClick={async () => {
          try { await act('upsert_cost', { cost: { id: c.id, category: cat, amount_inr: Number(amt) } }); router.refresh(); } catch (e) { setErr(String(e)); }
        }}>Save</button>}
        <button className="text-xs text-bad" onClick={async () => {
          try { await act('delete_cost', { id: c.id }); router.refresh(); } catch (e) { setErr(String(e)); }
        }}>Delete</button>
        {err && <div className="text-xs text-bad">{err}</div>}
      </td>
    </tr>
  );
}

export function NewCost({ scopes }: { scopes: { scope: string; scope_id: string; name: string }[] }) {
  const router = useRouter();
  const [f, setF] = useState({ key: scopes[0] ? `${scopes[0].scope}|${scopes[0].scope_id}` : '', category: 'collateral', amount_inr: '', note: '' });
  const [err, setErr] = useState<string | null>(null);
  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={async (e) => {
      e.preventDefault();
      const [scope, scope_id] = f.key.split('|');
      if (!Number(f.amount_inr)) return;
      try { await act('upsert_cost', { cost: { scope, scope_id, category: f.category, amount_inr: Number(f.amount_inr), note: f.note || 'Entered in app' } }); setF({ ...f, amount_inr: '', note: '' }); router.refresh(); }
      catch (x) { setErr(String(x)); }
    }}>
      <select value={f.key} onChange={(e) => setF({ ...f, key: e.target.value })} aria-label="Campaign or initiative">
        {scopes.map((s) => <option key={s.scope + s.scope_id} value={`${s.scope}|${s.scope_id}`}>{s.scope_id} {s.name}</option>)}
      </select>
      <select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} aria-label="Category">{CATS.map((x) => <option key={x}>{x}</option>)}</select>
      <input className="w-28 text-right" placeholder="₹ amount" value={f.amount_inr} onChange={(e) => setF({ ...f, amount_inr: e.target.value })} aria-label="Amount" />
      <input placeholder="Note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
      <button className="rounded-md bg-accent-strong px-3 py-1.5 text-xs font-semibold text-white">Add cost</button>
      {err && <span className="text-xs text-bad">{err}</span>}
    </form>
  );
}

export function BudgetEdit({ scope, scopeId, value }: { scope: string; scopeId: string; value: number | null }) {
  const router = useRouter();
  const [v, setV] = useState(value === null ? '' : String(value));
  const dirty = v !== (value === null ? '' : String(value));
  return (
    <span className="inline-flex items-center gap-1">
      <input className="w-24 text-right" value={v} onChange={(e) => setV(e.target.value)} aria-label={`Budget ${scopeId}`} />
      {dirty && Number.isFinite(Number(v)) && v !== '' && (
        <button className="text-xs font-semibold text-accent" onClick={async () => { await act('upsert_budget', { scope, scope_id: scopeId, budget_inr: Number(v) }); router.refresh(); }}>Save</button>
      )}
    </span>
  );
}
