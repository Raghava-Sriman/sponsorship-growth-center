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
  let tasks: R[] = [];
  try {
    rows = await rpc<R>('explain_change', { date_a: a, date_b: b });
    tasks = (await rpc<R>('list_tasks', { as_of: b })).filter((t) => t.due_date && String(t.due_date) > a && String(t.due_date) <= b);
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

      <Card tour="verify-tasks" title={`Verify: tasks due ${istDate(a)} to ${istDate(b)} vs what moved (${tasks.length})`}
        subtitle="The weekly loop's last step: did last week's tasks happen, and did the numbers move? Tasks never move the forecast on their own; opportunities and stage changes do.">
        {tasks.length === 0 ? <p className="text-sm text-muted">No tasks were due in this window. Create this week&apos;s tasks from the Monday brief or the Pipeline page.</p> : (
          <TableWrap><table className="data"><thead><tr><th>Task</th><th>Owner</th><th>Due</th><th>Status</th></tr></thead>
            <tbody>{tasks.map((t) => <tr key={t.id}><td>{t.title}</td><td>{t.owner_name ?? '–'}</td><td>{istDate(t.due_date)}</td><td className={t.status === 'done' ? 'text-good' : t.is_overdue ? 'font-semibold text-bad' : ''}>{t.status}{t.is_overdue ? ' (overdue)' : ''}</td></tr>)}</tbody></table></TableWrap>
        )}
        <p className="mt-2 text-xs text-muted">What moved over the same window: {summary.filter((r) => r.entity !== 'Target (partnerships)').map((r) => `${r.entity} ${Number(r.value_inr) >= 0 ? '+' : ''}${r.entity === 'Confirmed value' ? inr(r.value_inr) : r.value_inr}`).join(' · ') || 'nothing'}.</p>
      </Card>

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
