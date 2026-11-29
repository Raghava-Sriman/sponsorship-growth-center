'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { act } from '@/lib/client';
import { inr, istDate } from '@/lib/format';
import { Card, Pill, Sim, TableWrap } from '@/components/ui';

type Receipt = {
  id: number; payment_id: number; opportunity_id: string; kind: string; amount_inr: number; tds_inr: number; received_at: string;
  reference: string; verification: string; provenance: string; counts_toward_north_star: boolean;
};
type Invoice = { id: number; name: string; amount: number };

// Payment ledger: record a payment (partial payments leave the balance open), record a refund (its own flow), verify a pending receipt.
// Only verified receipts dated up to the event start count toward the north star. It is gross: receipts + TDS withheld - refunds.
export function LedgerPanel({ invoices, receipts, asOf, tds, unverified, afterFest }: {
  invoices: Invoice[]; receipts: Receipt[]; asOf: string; tds: number; unverified: number; afterFest: number;
}) {
  const router = useRouter();
  const [f, setF] = useState({ payment_id: invoices[0]?.id ? String(invoices[0].id) : '', amount: '', tds: '', received_at: asOf, reference: '', verification: 'verified', kind: 'payment' });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!f.reference.trim()) return setErr('Enter the bank reference (for example the UTR). The same reference is never counted twice.');
    if (!(Number(f.amount) > 0)) return setErr('Enter an amount above zero. To return money, choose "Refund".');
    setBusy(true);
    try {
      const at = `${f.received_at}T12:00:00+05:30`;
      if (f.kind === 'refund') await act('record_refund', { payment_id: f.payment_id, amount: f.amount, received_at: at, reference: f.reference });
      else await act('record_payment', { payment_id: f.payment_id, amount: f.amount, tds: f.tds, received_at: at, reference: f.reference, verification: f.verification });
      setF({ ...f, amount: '', tds: '', reference: '' });
      router.refresh();
    } catch (x) { setErr(x instanceof Error ? x.message : String(x)); } finally { setBusy(false); }
  };
  const verify = async (id: number) => { try { await act('verify_payment', { receipt_id: id }); router.refresh(); } catch (x) { setErr(x instanceof Error ? x.message : String(x)); } };
  return (
    <Card tour="ledger" title="Payment ledger" subtitle="Only verified receipts dated up to the event start count toward the north star. A payment after the fest stays on record but is excluded. The north star is gross: received in the bank + TDS withheld - refunds, with TDS shown as its own line.">
      <div className="mb-3 grid grid-cols-3 gap-2 text-center text-xs">
        <div className="rounded-lg bg-surface-2 p-2"><div className="num text-base font-semibold">{inr(tds)}<Sim /></div>TDS withheld (counted in the gross north star, shown separately)</div>
        <div className="rounded-lg bg-surface-2 p-2"><div className="num text-base font-semibold">{inr(unverified)}</div>pending verification (not counted)</div>
        <div className="rounded-lg bg-surface-2 p-2"><div className="num text-base font-semibold">{inr(afterFest)}</div>received after the fest (kept, not counted)</div>
      </div>
      <form onSubmit={submit} className="mb-3 flex flex-wrap items-end gap-2 text-xs" aria-label="Record a payment or refund">
        <label className="flex flex-col gap-0.5">Invoice
          <select value={f.payment_id} onChange={(e) => setF({ ...f, payment_id: e.target.value })} className="max-w-[16rem]">
            {invoices.map((i) => <option key={i.id} value={i.id}>{i.name} · {inr(i.amount)}</option>)}
          </select></label>
        <label className="flex flex-col gap-0.5">Type
          <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="payment">Payment received</option><option value="refund">Refund</option></select></label>
        <label className="flex flex-col gap-0.5">Net amount (₹)<input inputMode="numeric" className="w-24" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></label>
        {f.kind === 'payment' && <label className="flex flex-col gap-0.5">TDS withheld (₹)<input inputMode="numeric" className="w-20" value={f.tds} onChange={(e) => setF({ ...f, tds: e.target.value })} /></label>}
        <label className="flex flex-col gap-0.5">Date<input type="date" value={f.received_at} onChange={(e) => setF({ ...f, received_at: e.target.value })} /></label>
        <label className="flex flex-col gap-0.5">Reference<input className="w-32" placeholder="UTR or ref" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></label>
        {f.kind === 'payment' && <label className="flex flex-col gap-0.5">Status
          <select value={f.verification} onChange={(e) => setF({ ...f, verification: e.target.value })}><option value="verified">Verified</option><option value="pending">Pending</option></select></label>}
        <button className="rounded-md bg-accent-strong px-3 py-1.5 text-xs font-semibold text-white" disabled={busy || !f.payment_id}>{busy ? 'Saving…' : f.kind === 'refund' ? 'Record refund' : 'Record payment'}</button>
      </form>
      {err && <p role="alert" className="mb-2 text-xs text-bad">{err}</p>}
      <TableWrap maxH="16rem">
        <table className="data">
          <thead><tr><th>Date</th><th>Invoice</th><th>Type</th><th className="r">Received (₹)</th><th className="r">TDS withheld (₹)</th><th className="r">Gross (₹)</th><th>Reference</th><th>Status</th><th>Source</th><th>Counts toward north star</th><th></th></tr></thead>
          <tbody>
            {receipts.length === 0 && <tr><td colSpan={11} className="text-muted">No receipts yet. Record a payment above.</td></tr>}
            {receipts.map((r) => (
              <tr key={r.id}>
                <td>{istDate(r.received_at)}</td><td>{r.opportunity_id}</td><td>{r.kind}</td>
                <td className="r">{inr(r.amount_inr)}</td><td className="r">{Number(r.tds_inr) ? inr(r.tds_inr) : '–'}</td><td className="r">{inr(r.kind === 'refund' ? -Number(r.amount_inr) : Number(r.amount_inr) + Number(r.tds_inr))}</td>
                <td className="font-mono text-[11px]">{r.reference}</td>
                <td><Pill tone={r.verification === 'verified' ? 'good' : 'warn'}>{r.verification}</Pill></td>
                <td title="[D] dataset, [S] simulated, user = entered here">{r.provenance === 'user' ? 'user-entered' : r.provenance}</td>
                <td>{r.counts_toward_north_star ? 'yes' : r.verification !== 'verified' ? 'no: not verified' : 'no: after the event'}</td>
                <td>{r.verification === 'pending' && <button className="text-xs font-semibold text-accent" onClick={() => verify(r.id)}>Verify</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Card>
  );
}
