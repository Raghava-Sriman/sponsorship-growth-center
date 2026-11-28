import Link from 'next/link';
import { rpc, rpcOne } from '@/lib/server/db';
import { parseAsOf, istDate, withAsOf } from '@/lib/format';
import { Card, ErrorBox, Note, PageHeader, TableWrap } from '@/components/ui';

export const dynamic = 'force-dynamic';
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const SECTIONS: { kind: string; title: string; denominator: string }[] = [
  { kind: 'qualified', title: 'Qualified brands', denominator: 'Brands whose latest qualification version on the date is "qualified". Compared with the target of the plan in force.' },
  { kind: 'no_deal', title: 'Qualified brands without a deal', denominator: 'Qualified brands that have no deal at all on the date (idle). Denominator: all qualified brands.' },
  { kind: 'waiting_7d', title: 'Waiting 7 days or more', denominator: 'Qualified brands with no deal for 7 or more days since they qualified. Denominator: qualified brands without a deal.' },
  { kind: 'eligible', title: 'Eligible for the 7-day rule', denominator: 'Qualified brands that qualified at least 7 days before the date. This is the denominator of "proposal within 7 days".' },
  { kind: 'sla_met', title: 'Proposal within 7 days', denominator: 'Eligible brands whose first proposal was sent within 7 days of qualifying. Numerator of the 7-day rate.' },
  { kind: 'sla_missed', title: 'Missed the 7-day rule', denominator: 'Eligible brands with no proposal in 7 days: late proposals and brands that never got one.' },
  { kind: 'eventually_proposed', title: 'Eventually proposed', denominator: 'Eligible brands that reached the proposal stage at any time up to the date, on time or late. This is the coverage measure.' },
];

export default async function Populations({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const asOf = parseAsOf((await searchParams).asof);
  let lists: R[][];
  let rule: R | undefined;
  try {
    lists = await Promise.all(SECTIONS.map((s) => rpc<R>('get_population', { as_of: asOf, p_kind: s.kind })));
    rule = await rpcOne<R>('get_seven_day_rule', { as_of: asOf });
  } catch (e) { return <ErrorBox error={e} />; }
  return (
    <div className="space-y-5">
      <PageHeader title="Brand lists behind the numbers" subtitle={<>Every count on the 7-day rule and idle cards, with the brands included and why. As of {istDate(asOf)}.</>} />
      <Note>
        On {istDate(asOf)}: {lists[0].length} qualified, {lists[1].length} without a deal, {lists[2].length} waiting 7+ days, {rule ? `${rule.proposed_within} of ${rule.cohort}` : 'n/a'} met the 7-day rule,
        {' '}{lists[6].length} of {lists[3].length} eventually proposed. A brand is counted once; repeated outreach is not a new brand.
      </Note>
      {SECTIONS.map((s, i) => (
        <div key={s.kind} id={s.kind} className="scroll-mt-28">
          <Card title={`${s.title} (${lists[i].length}${s.kind === 'sla_met' || s.kind === 'sla_missed' || s.kind === 'eventually_proposed' ? ` of ${lists[3].length}` : ''})`} subtitle={s.denominator}>
            {lists[i].length === 0 ? <p className="text-sm text-muted">No brands in this list on this date. Pick an earlier date to see how it fills.</p> : (
              <TableWrap maxH="22rem">
                <table className="data">
                  <thead><tr><th>Brand</th><th>Owner</th><th>Campaign</th><th>Qualified</th><th className="r">Days since</th><th>Why it is in this list</th><th></th></tr></thead>
                  <tbody>{lists[i].map((r) => (
                    <tr key={r.brand_id}>
                      <td className="font-medium">{r.brand_name} <span className="text-[10px] text-muted">{r.brand_id}</span></td><td>{r.owner_name}</td><td>{r.campaign_name}</td>
                      <td>{istDate(r.qualified_at)}</td><td className="r">{r.days_since_qualified}</td><td className="text-xs">{r.why}</td>
                      <td>{r.opportunity_id ? <Link className="text-xs font-semibold text-accent" href={withAsOf('/pipeline', asOf)}>{r.opportunity_id}</Link> : <span className="text-[11px] text-muted">no deal</span>}</td>
                    </tr>))}</tbody>
                </table>
              </TableWrap>
            )}
          </Card>
        </div>
      ))}
    </div>
  );
}
