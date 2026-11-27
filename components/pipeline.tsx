'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { act, endOfDayIst } from '@/lib/client';

const STAGES = ['prospecting', 'contacted', 'proposal_sent', 'negotiating', 'partner_confirmed', 'lost', 'withdrawn'];
const QUAL = ['unreviewed', 'engaged', 'qualified', 'unqualified', 'dormant'];

export function StageChanger({ opportunityId, stage, asOf }: { opportunityId: string; stage: string; asOf: string }) {
  const router = useRouter();
  const [value, setValue] = useState(stage);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1">
        <select value={value} onChange={(e) => setValue(e.target.value)} aria-label={`Stage for ${opportunityId}`}>
          {STAGES.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
        </select>
        <button disabled={busy || value === stage}
          className="rounded-md bg-accent-strong px-2 py-1 text-xs font-semibold text-white"
          onClick={async () => {
            setBusy(true); setMsg(null);
            try {
              await act('change_stage', { opportunity_id: opportunityId, stage: value, effective_at: endOfDayIst(asOf) });
              setMsg('Saved as a new history row');
              router.refresh();
            } catch (e) {
              setMsg(e instanceof Error ? e.message : String(e));
            } finally { setBusy(false); }
          }}>{busy ? '…' : 'Save'}</button>
      </div>
      {msg && <span className="max-w-[16rem] text-[11px] text-muted">{msg}</span>}
    </div>
  );
}

export function QualificationChanger({ brandId, asOf }: { brandId: string; asOf: string }) {
  const router = useRouter();
  const [value, setValue] = useState('qualified');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-1">
      <select value={value} onChange={(e) => setValue(e.target.value)} aria-label={`Qualification for ${brandId}`}>
        {QUAL.map((s) => <option key={s} value={s}>{s}</option>)}
      </select>
      <button disabled={busy || value === 'qualified'} className="rounded-md border border-line px-2 py-1 text-xs font-semibold"
        onClick={async () => {
          setBusy(true); setMsg(null);
          try {
            await act('change_qualification', { brand_id: brandId, status: value, effective_at: endOfDayIst(asOf), reason: 'Updated in app' });
            router.refresh();
          } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
        }}>Save</button>
      {msg && <span className="text-[11px] text-bad">{msg}</span>}
    </div>
  );
}

export type DraftTask = {
  title: string; description?: string; owner_id?: string | null; owner_name?: string | null;
  related_opportunity_id?: string | null; related_brand_id?: string | null; related_campaign_id?: string | null; initiative_id?: string | null; due_date?: string | null;
};

// Shows a draft list; nothing is written until Confirm.
export function TaskDraftButton({ label, tasks, createdBy = 'user', small }: { label: string; tasks: DraftTask[]; createdBy?: 'user' | 'chatbot'; small?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  if (tasks.length === 0) return null;
  return (
    <div className="relative inline-block">
      <button className={small ? 'rounded-md border border-line px-2 py-1 text-xs font-semibold' : 'rounded-md bg-accent-strong px-3 py-1.5 text-xs font-semibold text-white'}
        onClick={() => { setOpen(!open); setDone(null); }}>{label}</button>
      {open && (
        <div className="absolute right-0 z-20 mt-1 w-[min(90vw,34rem)] rounded-lg border border-line bg-surface p-3 text-left shadow-lg">
          <div className="mb-2 text-xs font-semibold">Draft: {tasks.length} task{tasks.length > 1 ? 's' : ''} (not saved yet)</div>
          <ul className="max-h-64 space-y-1 overflow-y-auto text-xs">
            {tasks.map((t, i) => (
              <li key={i} className="rounded bg-surface-2 px-2 py-1">
                <b>{t.title}</b> · {t.owner_name ?? t.owner_id ?? 'unassigned'} · due {t.due_date ?? '–'}
              </li>
            ))}
          </ul>
          <div className="mt-3 flex items-center gap-2">
            <button disabled={busy} className="rounded-md bg-accent-strong px-3 py-1.5 text-xs font-semibold text-white"
              onClick={async () => {
                setBusy(true);
                try {
                  await act('create_tasks', { tasks, created_by: createdBy });
                  setDone(`Created ${tasks.length} task${tasks.length > 1 ? 's' : ''}`);
                  setOpen(false);
                  router.refresh();
                } catch (e) { setDone(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
              }}>Confirm</button>
            <button className="rounded-md border border-line px-3 py-1.5 text-xs" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </div>
      )}
      {done && <span className="ml-2 text-[11px] text-good">{done}</span>}
    </div>
  );
}
