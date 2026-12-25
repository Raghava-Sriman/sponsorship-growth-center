'use client';
import { Sim } from '@/components/ui';
import { useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { act } from '@/lib/client';
import { initiativeName } from '@/lib/names';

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
      <td className="text-xs">{c.scope} {c.scope === 'initiative' ? initiativeName(c.scope_id) : c.scope_id}</td>
      <td><select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category">{CATS.map((x) => <option key={x}>{x}</option>)}</select></td>
      <td className="r"><input className="w-28 text-right" value={amt} onChange={(e) => setAmt(e.target.value)} aria-label="Amount" /></td>
      <td className="text-xs">{c.simulated ? <Sim /> : 'entered'}</td>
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
        {scopes.map((s) => <option key={s.scope + s.scope_id} value={`${s.scope}|${s.scope_id}`}>{s.scope === 'initiative' ? initiativeName(s.scope_id, s.name) : `${s.scope_id} ${s.name}`}</option>)}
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
