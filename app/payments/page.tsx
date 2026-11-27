import { rpc, rpcOne } from '@/lib/server/db';
import { parseAsOf, inr, istDate, pct } from '@/lib/format';
import { Card, ErrorBox, Note, PageHeader, SimulatedBadge, Stat, TableWrap } from '@/components/ui';
import { PaymentRow } from '@/components/editors';

export const dynamic = 'force-dynamic';
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export default async function Payments({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const asOf = parseAsOf((await searchParams).asof);
  let d;
  try {
    const [payments, cash] = await Promise.all([
      rpc<R>('list_payments', { as_of: asOf }),
      rpcOne<R>('get_cash_position', { as_of: asOf }),
    ]);
    d = { payments, cash };
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  const { payments, cash: c } = d;
  return (
    <div className="space-y-5">
      <PageHeader title="Payments" subtitle={<>Invoices and receipts for confirmed cash deals. Status is judged as of {istDate(asOf)}.</>}>
        <SimulatedBadge />
      </PageHeader>
      <Note tone="warn">
        <b>Simulated, not source data.</b> The dataset has no payments. Seed rule: one invoice per confirmed cash opportunity;
        amount = confirmed_value_inr; invoice date = first confirmation date; due = invoice date + 21 days; marked received on the due date
        only if the deal was confirmed 30+ days before the event start (12 Apr 2025, 10:00 IST), otherwise unpaid. In-kind deals get no invoice.
        Deals confirmed in the app get an unpaid invoice automatically. Edit rows below to record receipts.
      </Note>
      {c && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Invoiced" value={inr(c.invoiced_inr)} sub={`${c.invoices} invoices`} />
          <Stat label="Received before event" value={inr(c.received_before_event_inr)} sub={`${c.paid_before_event_invoices} invoices · ${pct(c.collected_vs_plan)} of plan`} />
          <Stat label="Invoiced, unpaid" value={inr(c.invoiced_unpaid_inr)} tone="warn" />
          <Stat label="Overdue" value={inr(c.overdue_unpaid_inr)} tone="bad" />
        </div>
      )}
      <Card title={`Invoices (${payments.length})`} right={<SimulatedBadge />}>
        <TableWrap>
          <table className="data">
            <thead><tr><th>Sponsor</th><th className="r">Invoice</th><th>Invoiced</th><th>Due</th><th className="r">Received</th><th>Received on</th><th>Status</th><th>Note</th><th></th></tr></thead>
            <tbody>{payments.map((p) => <PaymentRow key={p.id} p={p as never} />)}</tbody>
          </table>
        </TableWrap>
      </Card>
    </div>
  );
}
