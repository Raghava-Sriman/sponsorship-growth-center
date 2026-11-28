'use client';
import { Sim } from '@/components/ui';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { act } from '@/lib/client';
import { inr, istDate } from '@/lib/format';

type Payment = {
  id: number; opportunity_id: string; opportunity_name: string; brand_name: string; owner_name: string | null;
  invoice_amount_inr: number; invoice_date: string; due_date: string; received_amount_inr: number | null;
  received_at: string | null; status: string; note: string | null;
};

const STATUS_CLS: Record<string, string> = {
  received: 'bg-good-bg text-good', 'part paid': 'bg-warn-bg text-warn', overdue: 'bg-bad-bg text-bad',
  due: 'bg-info-bg text-info', 'not yet invoiced': 'bg-neutral-bg text-muted',
};

function toIstDateInput(ts: string | null) {
  if (!ts) return '';
  return new Date(ts).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

export function PaymentRow({ p }: { p: Payment }) {
  const router = useRouter();
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState({ received_amount_inr: p.received_amount_inr?.toString() ?? '', received_on: toIstDateInput(p.received_at), due_date: p.due_date, note: p.note ?? '' });
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setErr(null);
    try {
      await act('update_payment', {
        id: p.id,
        patch: {
          received_amount_inr: f.received_amount_inr,
          received_at: f.received_on ? `${f.received_on}T12:00:00+05:30` : '',
          due_date: f.due_date, note: f.note,
        },
      });
      setEdit(false);
      router.refresh();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  return (
    <tr>
      <td><div className="font-medium">{p.brand_name}</div><div className="text-xs text-muted">{p.opportunity_id} · {p.owner_name}</div></td>
      <td className="r">{inr(p.invoice_amount_inr)}</td>
      <td>{istDate(p.invoice_date)}</td>
      <td>{edit ? <input type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} /> : istDate(p.due_date)}</td>
      <td className="r">{edit ? <input className="w-28" inputMode="numeric" value={f.received_amount_inr} onChange={(e) => setF({ ...f, received_amount_inr: e.target.value })} /> : <>{inr(p.received_amount_inr)}{p.received_amount_inr !== null && <Sim />}</>}</td>
      <td>{edit ? <input type="date" value={f.received_on} onChange={(e) => setF({ ...f, received_on: e.target.value })} /> : istDate(p.received_at)}</td>
      <td><span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${STATUS_CLS[p.status] ?? ''}`}>{p.status}</span></td>
      <td className="max-w-[18rem] text-xs text-muted">{edit ? <input className="w-full" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /> : p.note}</td>
      <td className="whitespace-nowrap">
        {edit ? (
          <>
            <button className="mr-2 text-xs font-semibold text-accent" onClick={save}>Save</button>
            <button className="text-xs text-muted" onClick={() => setEdit(false)}>Cancel</button>
          </>
        ) : <button className="text-xs font-semibold text-accent" onClick={() => setEdit(true)}>Edit</button>}
        {err && <div className="text-xs text-bad">{err}</div>}
      </td>
    </tr>
  );
}

type Assumption = { key: string; label: string; value: number; display: string | null; unit: string; source: string; note: string | null };

export function AssumptionRow({ a }: { a: Assumption }) {
  const router = useRouter();
  const [v, setV] = useState(String(Number(a.value.toFixed(6))));
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const dirty = Number(v) !== Number(a.value.toFixed(6));
  const srcCls = a.source === 'dataset' ? 'bg-info-bg text-info' : a.source === 'GHC experience' ? 'bg-warn-bg text-warn' : 'bg-neutral-bg text-muted';
  return (
    <tr>
      <td><div className="font-medium">{a.label}</div><div className="text-[11px] text-muted">{a.key}</div></td>
      <td>
        <div className="flex items-center gap-1">
          <input className="w-28 text-right" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} aria-label={a.label} />
          <button disabled={!dirty || busy} className="rounded-md bg-accent-strong px-2 py-1 text-xs font-semibold text-white"
            onClick={async () => {
              setBusy(true); setErr(null);
              try { await act('update_assumption', { key: a.key, value: Number(v) }); router.refresh(); }
              catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
            }}>Apply</button>
        </div>
        {err && <div className="text-xs text-bad">{err}</div>}
      </td>
      <td className="text-xs text-muted">{a.display}</td>
      <td><span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${srcCls}`} title={a.source === 'GHC experience' ? 'GHC 2025: the author’s own sponsorship team records at IIT Madras' : undefined}>{a.source === 'dataset' ? '[D] dataset' : a.source === 'GHC experience' ? '[G] GHC experience' : '[A] assumption'}</span></td>
      <td className="text-xs text-muted">{a.note}</td>
    </tr>
  );
}

// Generic numeric editor for settings and flag thresholds (writes are logged in the edit log).
export function NumberEdit({ action, keyName, value, width = 'w-24', suffix }: { action: 'update_setting' | 'update_threshold'; keyName: string; value: number; width?: string; suffix?: string }) {
  const router = useRouter();
  const [v, setV] = useState(String(Number(Number(value).toFixed(4))));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const dirty = Number(v) !== Number(Number(value).toFixed(4));
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <input className={`${width} text-right`} inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} aria-label={keyName} />
      {suffix && <span className="text-xs text-muted">{suffix}</span>}
      <button disabled={!dirty || busy} className="rounded-md bg-accent-strong px-2 py-1 text-xs font-semibold text-white"
        onClick={async () => {
          setBusy(true); setErr(null);
          try { await act(action, { key: keyName, value: Number(v) }); router.refresh(); }
          catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
        }}>Apply</button>
      {err && <span className="text-xs text-bad">{err}</span>}
    </span>
  );
}
