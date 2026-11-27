'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { act } from '@/lib/client';

const RENEWAL = ['not contacted', 'contacted', 'in talks', 'renewed', 'declined'];
const DELIVERABLE = ['pending', 'delivered', 'proof logged'];

export function RenewalEditor({ brandId, status, note }: { brandId: string; status: string; note: string | null }) {
  const router = useRouter();
  const [s, setS] = useState(status);
  const [n, setN] = useState(note ?? '');
  const [msg, setMsg] = useState<string | null>(null);
  const save = async (patch: Record<string, unknown>) => {
    setMsg('…');
    try { await act('update_renewal', { brand_id: brandId, patch }); setMsg('saved'); router.refresh(); }
    catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
  };
  return (
    <div className="flex flex-wrap items-center gap-1">
      <select aria-label="2026 status" value={s} className="text-xs" onChange={(e) => { setS(e.target.value); void save({ status: e.target.value }); }}>
        {RENEWAL.map((x) => <option key={x}>{x}</option>)}
      </select>
      <input aria-label="Note" className="w-40 text-xs" placeholder="note" value={n} onChange={(e) => setN(e.target.value)}
        onBlur={() => { if (n !== (note ?? '')) void save({ note: n }); }} />
      {msg && <span className="text-[10px] text-muted">{msg}</span>}
    </div>
  );
}

export function DeliverableEditor({ id, status, proof }: { id: number; status: string; proof: string | null }) {
  const router = useRouter();
  const [s, setS] = useState(status);
  const [p, setP] = useState(proof ?? '');
  const [msg, setMsg] = useState<string | null>(null);
  const save = async (patch: Record<string, unknown>) => {
    setMsg('…');
    try { await act('update_deliverable', { id, patch }); setMsg('saved'); router.refresh(); }
    catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
  };
  return (
    <div className="flex flex-wrap items-center gap-1">
      <select aria-label="Status" value={s} className="text-xs" onChange={(e) => { setS(e.target.value); void save({ status: e.target.value }); }}>
        {DELIVERABLE.map((x) => <option key={x}>{x}</option>)}
      </select>
      <input aria-label="Proof" className="w-48 text-xs" placeholder="proof (link or note)" value={p} onChange={(e) => setP(e.target.value)}
        onBlur={() => { if (p !== (proof ?? '')) void save({ proof_note: p }); }} />
      {msg && <span className="text-[10px] text-muted">{msg}</span>}
    </div>
  );
}

// Renewal task at T+14 for one sponsor, or for every sponsor without one (opportunityId omitted). Asks before writing.
export function RenewalTaskButton({ opportunityId, label, asOf, count }: { opportunityId?: string; label: string; asOf: string; count?: number }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const ask = opportunityId ? 'Create a renewal task due T+14 (27 Apr 2025) for this sponsor?' : `Create renewal tasks due T+14 (27 Apr 2025) for ${count ?? 'all'} sponsors without one?`;
  return (
    <span className="inline-flex items-center gap-2">
      <button className={opportunityId ? 'rounded-md border border-line px-2 py-1 text-xs font-semibold' : 'rounded-md bg-accent-strong px-3 py-1.5 text-xs font-semibold text-white'}
        onClick={async () => {
          if (!window.confirm(ask)) return;
          setMsg('…');
          try {
            const rows = await act('create_renewal_task', { opportunity_id: opportunityId ?? null, as_of: asOf });
            setMsg(`${rows.length} task(s) created`); router.refresh();
          } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
        }}>{label}</button>
      {msg && <span className="text-[11px] text-muted">{msg}</span>}
    </span>
  );
}
