'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { act, endOfDayIst } from '@/lib/client';

const STAGES = ['prospecting', 'contacted', 'proposal_sent', 'negotiating', 'partner_confirmed', 'lost', 'withdrawn'];
const QUAL = ['unreviewed', 'engaged', 'qualified', 'unqualified', 'dormant'];

// Never show raw SQL text: say what happened and what to do.
export function friendlyHistoryError(m: string) {
  const later = m.match(/before the latest version \(([0-9-]+)/);
  if (later) return `This deal already has a later change on ${later[1]}. Move the as-of date to that day or later to edit it; earlier snapshots stay as they are.`;
  return m.replace(/^[a-z_]+: /, '');
}

export function StageChanger({ opportunityId, stage, asOf }: { opportunityId: string; stage: string; asOf: string }) {
  const router = useRouter();
  const [value, setValue] = useState(stage);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const closing = value === 'lost' || value === 'withdrawn';
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1">
        <select value={value} onChange={(e) => setValue(e.target.value)} aria-label={`Stage for ${opportunityId}`}>
          {STAGES.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
        </select>
        <button disabled={busy || value === stage || (closing && reason.trim() === '')}
          className="rounded-md bg-accent-strong px-2 py-1 text-xs font-semibold text-white"
          onClick={async () => {
            setBusy(true); setMsg(null);
            try {
              // lost / withdrawn need a reason: close_deal inserts the history row and keeps the reason (sql/06_deals.sql)
              if (closing) await act('close_deal', { opportunity_id: opportunityId, outcome: value, reason, effective_at: endOfDayIst(asOf) });
              else await act('change_stage', { opportunity_id: opportunityId, stage: value, effective_at: endOfDayIst(asOf) });
              setMsg('Saved as a new history row');
              router.refresh();
            } catch (e) {
              setMsg(friendlyHistoryError(e instanceof Error ? e.message : String(e)));
            } finally { setBusy(false); }
          }}>{busy ? '…' : 'Save'}</button>
      </div>
      {closing && value !== stage && (
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={`Reason for ${value} (required)`} aria-label={`Reason for ${opportunityId}`} className="w-56 text-xs" />
      )}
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

// Opens a deal (proposal sent) for an idle qualified brand: inserts a new deal and its first history row,
// effective at the end of the as-of day. Reset demo data removes it.
export function OpenOpportunityButton({ brandId, ownerId, ownerName, asOf }: { brandId: string; ownerId?: string | null; ownerName?: string | null; asOf: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-1">
      <button disabled={busy} className="rounded-md border border-line px-2 py-1 text-xs font-semibold" title={`Opens a deal at proposal sent, owned by ${ownerName ?? 'the brand owner'}`}
        onClick={async () => {
          if (!window.confirm(`Open a deal (proposal sent) for this brand, owned by ${ownerName ?? 'the brand owner'}? It is saved as a new deal and history row dated ${asOf}.`)) return;
          setBusy(true); setMsg(null);
          try {
            await act('open_opportunity', { brand_id: brandId, owner_id: ownerId ?? undefined, stage: 'proposal_sent', effective_at: endOfDayIst(asOf) });
            router.refresh();
          } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
        }}>{busy ? '…' : 'Proposal sent'}</button>
      {msg && <span className="max-w-[14rem] text-[11px] text-bad">{msg}</span>}
    </div>
  );
}

const TIERS = ['', 'Associate', 'Partner', 'Gold', 'Title'];

// 2026 tier on a deal. Gold/Title are refused when another sponsor from the same industry holds one (category exclusivity).
export function TierPicker({ opportunityId, tier, addon, asOf }: { opportunityId: string; tier?: string | null; addon?: boolean; asOf: string }) {
  const router = useRouter();
  const [value, setValue] = useState(tier ?? '');
  const [ad, setAd] = useState(!!addon);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const dirty = value !== (tier ?? '') || ad !== !!addon;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1">
        <select value={value} onChange={(e) => setValue(e.target.value)} aria-label={`2026 tier for ${opportunityId}`}>
          {TIERS.map((t) => <option key={t} value={t}>{t || '– tier –'}</option>)}
        </select>
        <label className="flex items-center gap-0.5 text-[11px]" title="Outcome add-on (+₹50,000 tied to a sponsor goal)">
          <input type="checkbox" checked={ad} onChange={(e) => setAd(e.target.checked)} disabled={!value} />add-on
        </label>
        {dirty && <button disabled={busy} className="rounded-md border border-line px-2 py-0.5 text-[11px] font-semibold"
          onClick={async () => {
            setBusy(true); setMsg(null);
            try {
              await act('assign_tier', { opportunity_id: opportunityId, tier: value || null, addon: ad, as_of: asOf });
              router.refresh();
            } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); setValue(tier ?? ''); } finally { setBusy(false); }
          }}>{busy ? '…' : 'Set'}</button>}
      </div>
      {msg && <span className="max-w-[16rem] text-[11px] text-bad">{msg}</span>}
    </div>
  );
}
