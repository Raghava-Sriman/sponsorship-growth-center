'use client';
import { useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { act, addDays } from '@/lib/client';
import { istDate } from '@/lib/format';
import { initiativeName } from '@/lib/names';

type Owner = { owner_id: string; owner_name: string };
type Initiative = { id: string; name: string };
type Task = {
  id: number; title: string; description: string | null; owner_id: string | null; owner_name: string | null;
  related_opportunity_id: string | null; related_brand_id: string | null; related_campaign_id: string | null; initiative_id: string | null;
  due_date: string | null; status: string; created_by: string; created_at: string; is_overdue: boolean; source?: string;
};

export function TaskFilters({ owners, initiatives = [] }: { owners: Owner[]; initiatives?: Initiative[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const set = (k: string, v: string) => {
    const p = new URLSearchParams(sp.toString());
    if (v) p.set(k, v); else p.delete(k);
    router.push(pathname + (p.toString() ? '?' + p.toString() : ''));
  };
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <select value={sp.get('owner') ?? ''} onChange={(e) => set('owner', e.target.value)} aria-label="Owner filter">
        <option value="">All owners</option>
        {owners.map((o) => <option key={o.owner_id} value={o.owner_id}>{o.owner_name}</option>)}
      </select>
      <select value={sp.get('status') ?? ''} onChange={(e) => set('status', e.target.value)} aria-label="Status filter">
        <option value="">Any status</option>
        <option value="todo">To do</option><option value="doing">Doing</option><option value="done">Done</option>
      </select>
      <select value={sp.get('initiative') ?? ''} onChange={(e) => set('initiative', e.target.value)} aria-label="Initiative filter">
        <option value="">Any initiative</option>
        {initiatives.map((i) => <option key={i.id} value={i.id}>{initiativeName(i.id, i.name)}</option>)}
      </select>
      <label className="flex items-center gap-1 text-muted">Due by
        <input type="date" value={sp.get('due') ?? ''} onChange={(e) => set('due', e.target.value)} />
      </label>
      {(sp.get('owner') || sp.get('status') || sp.get('due') || sp.get('initiative')) && (
        <button className="text-accent" onClick={() => { const p = new URLSearchParams(); if (sp.get('asof')) p.set('asof', sp.get('asof')!); router.push(pathname + (p.toString() ? '?' + p : '')); }}>Clear</button>
      )}
    </div>
  );
}

export function NewTask({ owners, asOf, initiatives = [] }: { owners: Owner[]; asOf: string; initiatives?: Initiative[] }) {
  const router = useRouter();
  const [f, setF] = useState({ title: '', description: '', owner_id: '', due_date: addDays(asOf, 7), related_brand_id: '', related_opportunity_id: '', initiative_id: '' });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!f.title.trim()) return;
        setBusy(true); setMsg(null);
        try {
          await act('create_tasks', { tasks: [{ ...f, owner_id: f.owner_id || null }], created_by: 'user' });
          setF({ ...f, title: '', description: '', related_brand_id: '', related_opportunity_id: '' });
          router.refresh();
        } catch (err) { setMsg(err instanceof Error ? err.message : String(err)); } finally { setBusy(false); }
      }}>
      <input placeholder="New task title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} aria-label="Title" />
      <select value={f.owner_id} onChange={(e) => setF({ ...f, owner_id: e.target.value })} aria-label="Owner">
        <option value="">Unassigned</option>
        {owners.map((o) => <option key={o.owner_id} value={o.owner_id}>{o.owner_name}</option>)}
      </select>
      <input type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} aria-label="Due date" />
      <button disabled={busy} className="rounded-md bg-accent-strong px-3 py-1.5 text-xs font-semibold text-white">Add task</button>
      <input className="sm:col-span-2" placeholder="Description (optional)" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      <input placeholder="Brand ID (optional)" value={f.related_brand_id} onChange={(e) => setF({ ...f, related_brand_id: e.target.value })} />
      <input placeholder="Deal ID (optional)" value={f.related_opportunity_id} onChange={(e) => setF({ ...f, related_opportunity_id: e.target.value })} />
      <select value={f.initiative_id} onChange={(e) => setF({ ...f, initiative_id: e.target.value })} aria-label="Initiative">
        <option value="">No initiative</option>
        {initiatives.map((i) => <option key={i.id} value={i.id}>{initiativeName(i.id, i.name)}</option>)}
      </select>
      {msg && <div className="text-xs text-bad sm:col-span-4">{msg}</div>}
    </form>
  );
}

export function TaskRow({ t, owners, initiatives = [] }: { t: Task; owners: Owner[]; initiatives?: Initiative[] }) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(t.title);
  const patch = async (p: Record<string, unknown>) => {
    setErr(null);
    try { await act('update_task', { id: t.id, patch: p }); router.refresh(); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  const overdue = t.is_overdue;
  return (
    <tr className={overdue ? 'bg-bad-bg/60' : t.status === 'done' ? 'opacity-60' : ''}>
      <td className="w-10">
        <input type="checkbox" checked={t.status === 'done'} aria-label="Done" onChange={(e) => patch({ status: e.target.checked ? 'done' : 'todo' })} />
      </td>
      <td>
        {editing ? (
          <div className="flex gap-1">
            <input className="w-full" value={title} onChange={(e) => setTitle(e.target.value)} />
            <button className="text-xs font-semibold text-accent" onClick={() => { setEditing(false); patch({ title }); }}>Save</button>
          </div>
        ) : (
          <button className={`text-left font-medium ${t.status === 'done' ? 'line-through' : ''}`} onClick={() => setEditing(true)} title="Click to edit">{t.title}</button>
        )}
        {t.description && <div className="text-xs text-muted">{t.description}</div>}
        <div className="mt-0.5 flex flex-wrap gap-1 text-[11px] text-muted">
          {t.related_brand_id && <span>brand {t.related_brand_id}</span>}
          {t.related_opportunity_id && <span>· opp {t.related_opportunity_id}</span>}
          {t.related_campaign_id && <span>· {t.related_campaign_id}</span>}
          <select className="!py-0 text-[11px]" value={t.initiative_id ?? ''} onChange={(e) => patch({ initiative_id: e.target.value })} aria-label="Initiative">
            <option value="">no initiative</option>
            {initiatives.map((i) => <option key={i.id} value={i.id}>{initiativeName(i.id, i.name)}</option>)}
          </select>
          <span>· source: {t.source ?? t.created_by}</span>
        </div>
        {err && <div className="text-xs text-bad">{err}</div>}
      </td>
      <td>
        <select value={t.owner_id ?? ''} onChange={(e) => patch({ owner_id: e.target.value })} aria-label="Owner">
          <option value="">Unassigned</option>
          {owners.map((o) => <option key={o.owner_id} value={o.owner_id}>{o.owner_name}</option>)}
        </select>
      </td>
      <td>
        <input type="date" value={t.due_date ?? ''} onChange={(e) => patch({ due_date: e.target.value })} aria-label="Due date" />
        {overdue && <div className="text-[11px] font-semibold text-bad">⚠ overdue</div>}
      </td>
      <td>
        <select value={t.status} onChange={(e) => patch({ status: e.target.value })} aria-label="Status">
          <option value="todo">to do</option><option value="doing">doing</option><option value="done">done</option>
        </select>
      </td>
      <td className="whitespace-nowrap text-xs text-muted">{istDate(t.created_at)}</td>
    </tr>
  );
}
