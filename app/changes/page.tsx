import { rpc } from '@/lib/server/db';
import { parseAsOf, inr, istDate, label } from '@/lib/format';
import { Card, ErrorBox, PageHeader, Pill, TableWrap } from '@/components/ui';

export const dynamic = 'force-dynamic';
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function Changes({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const b = parseAsOf(one(sp.b) ?? one(sp.asof));
  const a = parseAsOf(one(sp.a) ?? '2025-03-01');
  let rows: R[];
  try {
    rows = await rpc<R>('explain_change', { date_a: a, date_b: b });
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  const summary = rows.filter((r) => r.change_type === 'summary');
  const deals = rows.filter((r) => ['stage move', 'new opportunity', 'withdrawal'].includes(r.change_type));
  const qual = rows.filter((r) => ['new qualified', 'no longer qualified'].includes(r.change_type));
  const camps = rows.filter((r) => r.change_type === 'campaign');
  const isMoney = (e: string) => e === 'Confirmed value';
  return (
    <div className="space-y-5">
      <PageHeader title="What changed" subtitle={<>Everything that moved between the end of {istDate(a)} and the end of {istDate(b)} (IST). The chatbot uses the same SQL (explain_change).</>}>
        <form className="flex flex-wrap items-end gap-2 text-xs" method="get">
          <label className="flex flex-col">From<input type="date" name="a" defaultValue={a} min="2025-01-15" max="2025-04-20" /></label>
          <label className="flex flex-col">To<input type="date" name="b" defaultValue={b} min="2025-01-15" max="2025-04-20" /></label>
          <button className="rounded-md bg-accent-strong px-3 py-1.5 font-semibold text-white">Compare</button>
        </form>
      </PageHeader>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {summary.map((s) => (
          <div key={s.entity} className="rounded-xl border border-line bg-surface p-3">
            <div className="text-xs text-muted">{s.entity}</div>
            <div className="num mt-1 text-lg font-semibold">{isMoney(s.entity) ? `${inr(s.from_value)} → ${inr(s.to_value)}` : `${s.from_value} → ${s.to_value}`}</div>
            <div className={`text-xs font-semibold ${Number(s.value_inr) > 0 ? 'text-good' : Number(s.value_inr) < 0 ? 'text-bad' : 'text-muted'}`}>
              {Number(s.value_inr) > 0 ? '+' : ''}{isMoney(s.entity) ? inr(s.value_inr) : s.value_inr}
            </div>
          </div>
        ))}
      </div>

      <Card title={`Deals that moved (${deals.length})`} subtitle="Stage changes, new opportunities and withdrawals, with ₹ (confirmed value for confirmations and withdrawals; proposed value otherwise).">
        {deals.length === 0 ? <div className="text-sm text-muted">No deal moved.</div> : (
          <TableWrap maxH="28rem">
            <table className="data">
              <thead><tr><th>Type</th><th>Opportunity</th><th>Campaign</th><th>From</th><th>To</th><th className="r">₹</th></tr></thead>
              <tbody>
                {deals.map((r, i) => (
                  <tr key={i}>
                    <td><Pill tone={r.change_type === 'withdrawal' || r.to_value === 'lost' ? 'bad' : r.to_value === 'partner_confirmed' ? 'good' : 'info'}>{r.change_type}</Pill></td>
                    <td>{r.entity}</td><td className="text-muted">{r.campaign}</td><td>{label(r.from_value)}</td><td className="font-medium">{label(r.to_value)}</td>
                    <td className="r">{inr(r.value_inr)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={`Qualification changes (${qual.length})`}>
          {qual.length === 0 ? <div className="text-sm text-muted">None.</div> : (
            <TableWrap maxH="22rem">
              <table className="data">
                <thead><tr><th>Brand</th><th>Source</th><th>Change</th></tr></thead>
                <tbody>{qual.map((r, i) => <tr key={i}><td>{r.entity}</td><td className="text-muted">{r.campaign} ({r.detail})</td><td>{r.change_type}: {label(r.from_value)} → {label(r.to_value)}</td></tr>)}</tbody>
              </table>
            </TableWrap>
          )}
        </Card>
        <Card title={`Campaign changes (${camps.length})`}>
          {camps.length === 0 ? <div className="text-sm text-muted">None.</div> : (
            <TableWrap maxH="22rem">
              <table className="data">
                <thead><tr><th>Campaign</th><th>Counts (from → to)</th><th className="r">Confirmed value change</th></tr></thead>
                <tbody>{camps.map((r, i) => <tr key={i}><td>{r.entity}</td><td className="text-xs">{r.detail}</td><td className="r">{inr(r.value_inr)}</td></tr>)}</tbody>
              </table>
            </TableWrap>
          )}
        </Card>
      </div>
    </div>
  );
}
