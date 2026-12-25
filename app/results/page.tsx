import Link from 'next/link';
import { rpc, rpcOne } from '@/lib/server/db';
import { parseAsOf, inr, lakh, n, istDate, isReviewMode, withAsOf, CASH_DEFINITION } from '@/lib/format';
import { Card, ErrorBox, Note, PageHeader, Sim, Stat, TableWrap } from '@/components/ui';

import { Metric } from '@/components/Metric';

export const dynamic = 'force-dynamic';
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

// Post-launch results. Shown in review mode (after 13 Apr 2025); an earlier date shows the final results at 20 Apr instead.
export default async function Results({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const picked = parseAsOf((await searchParams).asof);
  const asOf = isReviewMode(picked) ? picked : '2025-04-20';
  let d;
  try {
    const [rv, f, cash, au, camps, plan, renewals, deliv] = await Promise.all([
      rpcOne<R>('get_review_summary', { as_of: asOf }), rpcOne<R>('get_funnel', { as_of: asOf }),
      rpcOne<R>('get_cash_position', { as_of: asOf }), rpcOne<R>('get_audience', { as_of: asOf }),
      rpc<R>('compare_campaigns', { as_of: asOf }), rpc<R>('plan_2026'), rpc<R>('get_renewals'),
      rpc<R>('list_deliverables', { as_of: asOf }),
    ]);
    d = { rv, f, cash, au, camps, plan, renewals, deliv };
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  const { rv, f, cash, au, camps, plan, renewals, deliv } = d;
  if (!rv || !f || !cash) return <ErrorBox error="No results for this date" />;
  const est2025 = plan.find((p) => Number(p.step) === 1);
  const proof = deliv.filter((x) => x.shown_status === 'proof logged').length;
  return (
    <div className="space-y-5">
      <PageHeader title="Results (review mode)"
        subtitle={<>Final 2025 results as of {istDate(asOf)}. Results only, no recommendations.{picked !== asOf && <> You picked {istDate(picked)}, before the event ended, so this page shows 20 Apr 2025.</>}</>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Partnerships vs target" value={<><Metric id="deals_signed" asOf={asOf}>{rv.confirmed}</Metric> <span className="text-base font-normal text-muted">/ <Metric id="deals_target" asOf={asOf}>{rv.target}</Metric></span></>} tone="bad" sub={`${Number(rv.target) - Number(rv.confirmed)} short`} />
        <Stat label="Confirmed value (reported)" value={lakh(rv.confirmed_value_inr)} sub={`Cash ${lakh(f.confirmed_cash_inr)} · in-kind ${lakh(f.confirmed_in_kind_inr)}`} />
        <Stat label="Pipeline that never closed" value={lakh(rv.never_closed_inr)} sub={`${rv.never_closed_deals} deals still open at the end`} tone="warn" />
        <Stat label="Cash received before the fest (north star)" value={<><Metric id="cash_received" asOf={asOf}>{lakh(rv.received_before_event_inr)}</Metric><Sim /></>}
          sub={<>{CASH_DEFINITION} Of {lakh(rv.signed_cash_inr)} signed cash; the Plan page models 2025 at {lakh(Number(est2025?.collected_lakh ?? 0) * 1e5)} [A] (70% of signed cash, no payment records; this figure uses the simulated invoices)</>} />
      </div>

      {au?.has_data && (
        <Card title="Audience" subtitle="Attendee dataset: external people, admitted and verified, check-ins deduplicated on event_id.">
          <p className="text-sm"><b>{n(au.unique_visitors)}</b> unique visitors against a target of {n(au.visitor_goal)}; <b>{n(au.visitor_days)}</b> visitor-days
            ({n(au.day1_visitors)} on 12 Apr, {n(au.day2_visitors)} on 13 Apr); {n(au.registered)} external registrations.</p>
        </Card>
      )}

      <Card title="By campaign" subtitle="Confirmed partnerships and value per sponsor campaign at the end.">
        <TableWrap>
          <table className="data">
            <thead><tr><th>Campaign</th><th className="r">Brands</th><th className="r">Qualified</th><th className="r">Deals</th><th className="r">Confirmed</th><th className="r">Value</th><th className="r">Never closed</th></tr></thead>
            <tbody>
              {camps.map((c) => (
                <tr key={c.sponsor_campaign_id}><td className="font-medium">{c.campaign_name}</td><td className="r">{c.prospects}</td><td className="r">{c.qualified_brands}</td>
                  <td className="r">{c.opportunities}</td><td className="r font-semibold">{c.confirmed}</td><td className="r">{inr(c.confirmed_value_inr)}</td><td className="r">{inr(c.open_pipeline_inr)}</td></tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Renewals" right={<Link href={withAsOf('/renewals', asOf)} className="text-xs font-semibold text-accent">Renewal list →</Link>}>
          <p className="text-sm">{renewals.length} sponsors from 2025; {renewals.filter((r) => r.status === 'renewed').length} renewed, {renewals.filter((r) => r.status === 'not contacted').length} not contacted yet.</p>
        </Card>
        <Card title="Deliverables" right={<Link href={withAsOf('/deliverables', asOf)} className="text-xs font-semibold text-accent">Proof log →</Link>}>
          <p className="text-sm">{proof} of {deliv.length} deliverables have proof logged<Sim />.</p>
        </Card>
      </div>
      <Note>Confirmed values are reported values, not cash received. Cash received uses simulated payments.</Note>
    </div>
  );
}
