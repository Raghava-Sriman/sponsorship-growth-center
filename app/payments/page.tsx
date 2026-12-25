import { rpc, rpcOne } from '@/lib/server/db';
import { parseAsOf, inr, istDate, pct, isReviewMode, CASH_DEFINITION, lakh } from '@/lib/format';
import { Sim, Card, ErrorBox, Note, PageHeader, SimulatedBadge, Stat, TableWrap } from '@/components/ui';
import { NumberEdit, PaymentRow } from '@/components/editors';
import { LedgerPanel } from '@/components/ledger';
import PayScenario from '@/components/PayScenario';

import { Metric } from '@/components/Metric';

export const dynamic = 'force-dynamic';
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export default async function Payments({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const asOf = parseAsOf((await searchParams).asof);
  let d;
  try {
    const [payments, cash, receipts, fc, settings, ct] = await Promise.all([
      rpc<R>('list_payments', { as_of: asOf }),
      rpcOne<R>('get_cash_position', { as_of: asOf }),
      rpc<R>('list_receipts', { as_of: asOf }),
      rpcOne<R>('get_forecast', { as_of: asOf }),
      rpc<R>('get_settings'),
      rpcOne<R>('get_cash_target', { as_of: asOf }),
    ]);
    d = { payments, cash, receipts, fc, settings, ct };
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  const { payments, cash: c, receipts, fc, settings, ct } = d;
  const sv = (k: string, def: number) => { const x = settings.find((s) => s.key === k); return x && x.value !== null ? Number(x.value) : def; };
  return (
    <div className="space-y-5">
      <PageHeader title="SponsorOS Collections" subtitle={<>Invoices and receipts for confirmed cash deals. Status is judged as of {istDate(asOf)}.</>}>
        <SimulatedBadge />
      </PageHeader>
      <Note tone="warn">
        <b>Simulated, not source data.</b> The dataset has no payments. Rule: one invoice per confirmed cash deal, issued on the
        confirmation date for the confirmed value; due after the payment terms below; assumed <b>received in full on the due date</b> (12:00 IST).
        Cash counts as &ldquo;before the event&rdquo; only if received by 12 Apr 2025, 10:00 IST. In-kind deals get no invoice. Deals confirmed in the app get
        an invoice under the same rule. Changing the terms re-derives every simulated invoice; edit rows below to record a different receipt.
      </Note>
      {c && (
        <Card title="Payment terms">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span>Days from invoice to due date:</span>
            <NumberEdit action="update_setting" keyName="payment_terms_days" value={Number(c.payment_terms_days)} width="w-16" suffix="days" />
            <span className="text-xs text-muted" data-testid="cash-def">{CASH_DEFINITION} With {c.payment_terms_days} days: {inr(c.received_before_event_inr)} of {inr(c.signed_cash_inr)} signed cash is received before the event.</span>
          </div>
        </Card>
      )}
      {c && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Invoiced" value={<>{inr(c.invoiced_inr)}<Sim /></>} sub={`${c.invoices} invoices`} />
          <Stat label="Cash received before the fest (gross) [S]" value={<><Metric id="cash_received" asOf={asOf}>{lakh(c.received_before_event_inr)}</Metric><Sim /></>} sub={`${inr(c.received_before_event_inr)} · ${c.paid_before_event_invoices} invoices · ${pct(c.collected_vs_plan)} of 70% of signed cash · due before event ${inr(c.due_before_event_inr)}`} />
          <Stat label="of which TDS withheld [S]" value={<>{inr(c.tds_withheld_inr)}<Sim /></>} sub="counted in the gross figure, tracked as its own line" />
          <Stat label="Invoiced, unpaid" value={<>{inr(c.invoiced_unpaid_inr)}<Sim /></>} tone="warn" />
          <Stat label="Overdue" value={<>{inr(c.overdue_unpaid_inr)}<Sim /></>} tone="bad" />
        </div>
      )}
      {ct && (
        <Card title="Cash target before the fest [A]" subtitle="Edit the target and attainment and the gap recalculate. The Copilot can test a what-if target (for example Rs 25L) without saving it.">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span>Target (₹):</span>
            <NumberEdit action="update_setting" keyName="cash_target_inr" value={Number(ct.target_inr)} width="w-32" />
            <span className="text-xs text-muted">{ct.target_source}</span>
          </div>
          <p className="mt-2 text-sm">Cash received <b>{inr(ct.received_before_event_inr)}</b> [S] is <b>{pct(ct.attainment_received)}</b> of the target; forecast cash <b>{inr(ct.forecast_cash_inr)}</b> [A] is <b>{pct(ct.attainment_forecast)}</b>; gap to the target <b>{inr(ct.gap_to_target_inr)}</b>.</p>
        </Card>
      )}
      {fc && !isReviewMode(asOf) && (
        <PayScenario saved={{ on_time: sv('pay_on_time_prob', 1), late: sv('pay_late_share', 0), delay: sv('pay_late_delay_days', 7), partial: sv('pay_partial_share', 0), fraction: sv('pay_partial_fraction', 0.5), nonpay: sv('pay_nonpay_share', 0) }}
          received={Number(c?.received_before_event_inr ?? 0)} signedUnpaidAtFull={Number(fc.signed_unpaid_inr ?? 0)} openCashAtFull={Number(fc.expected_new_cash_at_full_inr ?? 0)} />
      )}
      <LedgerPanel invoices={payments.map((p) => ({ id: Number(p.id), name: `${p.brand_name} (${p.opportunity_id})`, amount: Number(p.invoice_amount_inr) }))} receipts={receipts as never} asOf={asOf} tds={Number(c?.tds_withheld_inr ?? 0)} unverified={Number(c?.unverified_inr ?? 0)} afterFest={Number(c?.after_fest_received_inr ?? 0)} />
      <Card tour="invoices" title={`Invoices (${payments.length})`} right={<SimulatedBadge />}>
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
