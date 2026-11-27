import Link from 'next/link';
import { rpc } from '@/lib/server/db';
import { parseAsOf, inr, istDate, isReviewMode, withAsOf } from '@/lib/format';
import { Card, ErrorBox, Note, PageHeader, Pill, Sim, SimulatedBadge, TableWrap } from '@/components/ui';
import { RenewalTaskButton } from '@/components/post';

export const dynamic = 'force-dynamic';
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

// Post-launch: one results report per confirmed sponsor. Deliverable proof and payments are simulated [S].
export default async function SponsorReport({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const picked = parseAsOf((await searchParams).asof);
  const asOf = isReviewMode(picked) ? picked : '2025-04-20';
  let rows: R[];
  try {
    rows = await rpc<R>('get_sponsor_report', { as_of: asOf });
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  const without = rows.filter((r) => !r.renewal_task_id);
  return (
    <div className="space-y-5">
      <PageHeader title="Sponsor results report"
        subtitle={<>One report per confirmed sponsor at {istDate(asOf)}: deliverables proof, payment and renewal. Each report creates a renewal task due T+14 ({istDate(rows[0]?.renewal_due ?? '2025-04-27')}).
          {picked !== asOf && <> You picked {istDate(picked)}, before the event ended, so this page shows 20 Apr 2025.</>}</>}>
        <SimulatedBadge />
      </PageHeader>
      <Note tone="warn">Deliverable proof and payments are simulated [S], not source data. Activation links are associations with attendee campaigns, not proof of uplift. Confirmed value is reported, not cash received.</Note>
      <Card title={`${rows.length} sponsors`}
        right={without.length > 0 ? <RenewalTaskButton label={`Create ${without.length} renewal tasks (T+14)`} asOf={asOf} count={without.length} /> : <Pill tone="good">every sponsor has a renewal task</Pill>}>
        <TableWrap>
          <table className="data">
            <thead><tr><th>Sponsor</th><th>Support</th><th className="r">Confirmed value [D]</th><th>Deliverables [S]</th><th className="r">Paid [S]</th><th>Activation</th><th>Renewal</th><th>Renewal task (T+14)</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.opportunity_id}>
                  <td><div className="font-medium">{r.brand_name}</div><div className="text-xs text-muted">{r.industry} · {r.owner_name}</div></td>
                  <td>{r.support_type === 'cash' ? 'cash' : <Pill>in-kind</Pill>}</td>
                  <td className="r">{inr(r.confirmed_value_inr)}</td>
                  <td className="text-xs">{r.proof_logged} of {r.deliverables} with proof<Sim />
                    {r.delivered_no_proof > 0 && <span className="text-warn"> · {r.delivered_no_proof} no proof</span>}
                    {r.pending > 0 && <span className="text-bad"> · {r.pending} pending</span>}</td>
                  <td className="r">{r.support_type === 'cash' ? <>{inr(r.received_inr)}<Sim /><div className="text-[10px] text-muted">{r.received_at ? istDate(r.received_at) : 'unpaid'}</div></> : '–'}</td>
                  <td className="text-xs">{r.activation_linked ? 'linked (association)' : '–'}</td>
                  <td className="text-xs">{r.renewal_status}</td>
                  <td>{r.renewal_task_id ? <span className="text-xs">#{r.renewal_task_id} · {r.renewal_task_status}</span> : <RenewalTaskButton opportunityId={r.opportunity_id} label="Create" asOf={asOf} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        <p className="mt-2 text-xs text-muted">Edit proof on the <Link className="text-accent" href={withAsOf('/deliverables', asOf)}>deliverables log</Link> and renewal status on the <Link className="text-accent" href={withAsOf('/renewals', asOf)}>renewal list</Link>.</p>
      </Card>
    </div>
  );
}
