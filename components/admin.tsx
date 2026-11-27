'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { act } from '@/lib/client';

type Owner = { owner_id: string; owner_name: string };

export function OwnerSelect({ value, owners, onChange, label = 'Owner' }: { value: string | null; owners: Owner[]; onChange: (v: string) => void; label?: string }) {
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} aria-label={label}>
      <option value="">Unassigned</option>
      {owners.map((o) => <option key={o.owner_id} value={o.owner_id}>{o.owner_name}</option>)}
    </select>
  );
}

// Initiative owner / hours budget editor.
export function InitiativeEditor({ id, ownerId, hours, owners }: { id: string; ownerId: string | null; hours: number; owners: Owner[] }) {
  const router = useRouter();
  const [h, setH] = useState(String(hours));
  const [err, setErr] = useState<string | null>(null);
  const save = async (patch: Record<string, unknown>) => {
    setErr(null);
    try { await act('update_initiative', { id, patch }); router.refresh(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <OwnerSelect value={ownerId} owners={owners} onChange={(v) => save({ owner_id: v })} />
      <span className="inline-flex items-center gap-1">
        <input className="w-16 text-right" value={h} onChange={(e) => setH(e.target.value)} aria-label="Hours budget" /> h
        {Number(h) !== hours && <button className="font-semibold text-accent" onClick={() => save({ hours_budget: Number(h) })}>Save</button>}
      </span>
      {err && <span className="text-bad">{err}</span>}
    </div>
  );
}

type Campaign = {
  sponsor_campaign_id: string; campaign_name: string; channel: string; objective: string | null; audience: string | null;
  owner_id: string | null; planned_start: string | null; planned_end: string | null; created_in_app: boolean;
};

export function CampaignRow({ c, owners }: { c: Campaign; owners: Owner[] }) {
  const router = useRouter();
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState({ campaign_name: c.campaign_name, channel: c.channel, owner_id: c.owner_id ?? '', planned_start: c.planned_start ?? '', planned_end: c.planned_end ?? '' });
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setErr(null);
    try { await act('upsert_campaign', { campaign: { sponsor_campaign_id: c.sponsor_campaign_id, ...f } }); setEdit(false); router.refresh(); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  if (!edit) {
    return (
      <tr>
        <td><div className="font-medium">{c.campaign_name}</div><div className="text-xs text-muted">{c.sponsor_campaign_id}{c.created_in_app ? ' · added in app' : ''}</div></td>
        <td>{c.channel}</td>
        <td><OwnerSelect value={c.owner_id} owners={owners} onChange={async (v) => {
          try { await act('upsert_campaign', { campaign: { sponsor_campaign_id: c.sponsor_campaign_id, owner_id: v } }); router.refresh(); }
          catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
        }} /></td>
        <td>{c.planned_start ?? '–'}</td><td>{c.planned_end ?? '–'}</td>
        <td><button className="text-xs font-semibold text-accent" onClick={() => setEdit(true)}>Edit</button>{err && <div className="text-xs text-bad">{err}</div>}</td>
      </tr>
    );
  }
  return (
    <tr>
      <td><input className="w-full" value={f.campaign_name} onChange={(e) => setF({ ...f, campaign_name: e.target.value })} aria-label="Campaign name" /></td>
      <td>
        <select value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })} aria-label="Channel">
          {['email', 'linkedin', 'introduction', 'web_inbound'].map((x) => <option key={x}>{x}</option>)}
        </select>
      </td>
      <td><OwnerSelect value={f.owner_id} owners={owners} onChange={(v) => setF({ ...f, owner_id: v })} /></td>
      <td><input type="date" value={f.planned_start} onChange={(e) => setF({ ...f, planned_start: e.target.value })} aria-label="Start" /></td>
      <td><input type="date" value={f.planned_end} onChange={(e) => setF({ ...f, planned_end: e.target.value })} aria-label="End" /></td>
      <td className="whitespace-nowrap">
        <button className="mr-2 text-xs font-semibold text-accent" onClick={save}>Save</button>
        <button className="text-xs text-muted" onClick={() => setEdit(false)}>Cancel</button>
        {err && <div className="text-xs text-bad">{err}</div>}
      </td>
    </tr>
  );
}

export function NewCampaign({ owners }: { owners: Owner[] }) {
  const router = useRouter();
  const [f, setF] = useState({ campaign_name: '', channel: 'introduction', owner_id: '', planned_start: '', planned_end: '', objective: '' });
  const [err, setErr] = useState<string | null>(null);
  return (
    <form className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto]" onSubmit={async (e) => {
      e.preventDefault();
      if (!f.campaign_name.trim()) return;
      setErr(null);
      try { await act('upsert_campaign', { campaign: f }); setF({ ...f, campaign_name: '', objective: '' }); router.refresh(); }
      catch (x) { setErr(x instanceof Error ? x.message : String(x)); }
    }}>
      <input placeholder="New campaign name" value={f.campaign_name} onChange={(e) => setF({ ...f, campaign_name: e.target.value })} aria-label="New campaign name" />
      <select value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })} aria-label="Channel">
        {['email', 'linkedin', 'introduction', 'web_inbound'].map((x) => <option key={x}>{x}</option>)}
      </select>
      <OwnerSelect value={f.owner_id} owners={owners} onChange={(v) => setF({ ...f, owner_id: v })} />
      <input type="date" value={f.planned_start} onChange={(e) => setF({ ...f, planned_start: e.target.value })} aria-label="Planned start" />
      <input type="date" value={f.planned_end} onChange={(e) => setF({ ...f, planned_end: e.target.value })} aria-label="Planned end" />
      <button className="rounded-md bg-accent-strong px-3 py-1.5 text-xs font-semibold text-white">Create</button>
      <input className="sm:col-span-6" placeholder="Objective (optional)" value={f.objective} onChange={(e) => setF({ ...f, objective: e.target.value })} />
      {err && <div className="text-xs text-bad sm:col-span-6">{err}</div>}
    </form>
  );
}

// Reset demo data, behind a confirm dialog that requires typing RESET.
export function ResetDemo() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <>
      <button className="rounded-md border border-bad/50 px-3 py-1.5 text-xs font-semibold text-bad hover:bg-bad-bg" onClick={() => { setOpen(true); setTyped(''); setMsg(null); }}>
        Reset demo data…
      </button>
      {msg && <span className="ml-2 text-xs text-good">{msg}</span>}
      {open && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Reset demo data">
          <div className="w-full max-w-md rounded-xl border border-line bg-surface p-5 shadow-2xl">
            <h3 className="text-base font-semibold">Reset demo data?</h3>
            <p className="mt-2 text-sm text-muted">This removes every task, every stage or qualification change made in the app, new and edited campaigns, and edited budgets.
              It re-seeds settings, assumptions, flag thresholds, initiatives and simulated payments. The source dataset and the edit log are kept.</p>
            <label className="mt-3 block text-xs text-muted">Type RESET to confirm
              <input className="mt-1 w-full" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus /></label>
            <div className="mt-4 flex justify-end gap-2">
              <button className="rounded-md border border-line px-3 py-1.5 text-xs" onClick={() => setOpen(false)}>Cancel</button>
              <button disabled={typed !== 'RESET' || busy} className="rounded-md bg-bad px-3 py-1.5 text-xs font-semibold text-white"
                onClick={async () => {
                  setBusy(true);
                  try { await act('reset_demo', { confirm: 'RESET' }); setOpen(false); setMsg('Demo data reset'); router.refresh(); }
                  catch (e) { setMsg(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
                }}>{busy ? 'Resetting…' : 'Reset'}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
