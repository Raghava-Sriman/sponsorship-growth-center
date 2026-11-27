import { rpc } from '@/lib/server/db';
import { parseAsOf, lakh, istDate } from '@/lib/format';
import { Card, ErrorBox, Note, PageHeader, TableWrap } from '@/components/ui';
import { CampaignRow, NewCampaign } from '@/components/admin';
import { TeamTable } from '@/components/team';

export const dynamic = 'force-dynamic';
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export default async function Owners({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const asOf = parseAsOf((await searchParams).asof);
  let d;
  try {
    const [workload, campaigns, owners] = await Promise.all([
      rpc<R>('get_owner_workload', { as_of: asOf }), rpc<R>('list_campaigns'), rpc<R>('list_owners'),
    ]);
    d = { workload, campaigns, owners, team: await rpc<R>('get_team', { as_of: asOf }) };
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  const { workload, campaigns, owners, team } = d;
  return (
    <div className="space-y-5">
      <PageHeader title="Team" subtitle={<>Workload per owner as of {istDate(asOf)}, and sponsor campaign management. Owners come from the data (brands, campaigns, opportunity history).</>} />

      <TeamTable rows={team} asOf={asOf} />

      <Card title="Owner workload" subtitle="Brands owned, open opportunities, open and overdue tasks (overdue = due before the as-of date).">
        <TableWrap>
          <table className="data">
            <thead><tr><th>Owner</th><th className="r">Brands owned</th><th className="r">Open opportunities</th><th className="r">Open pipeline</th>
              <th className="r">Stale (14+ days)</th><th className="r">Confirmed deals</th><th className="r">Idle qualified brands</th><th className="r">Open tasks</th><th className="r">Overdue tasks</th></tr></thead>
            <tbody>
              {workload.map((w) => (
                <tr key={w.owner_id}>
                  <td className="font-medium">{w.owner_name}<div className="text-[11px] text-muted">{w.owner_id}</div></td>
                  <td className="r font-semibold">{w.brands_owned}</td><td className="r">{w.open_opportunities}</td><td className="r">{lakh(w.open_pipeline_inr)}</td>
                  <td className="r">{w.stale_opportunities}</td><td className="r">{w.confirmed_deals}</td><td className="r">{w.idle_qualified_brands_owned}</td>
                  <td className="r">{w.open_tasks}</td><td className={`r ${w.overdue_tasks ? 'font-semibold text-bad' : ''}`}>{w.overdue_tasks}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        <div className="mt-3"><Note>Brand ownership is very uneven: one owner holds most brands. Reassigning brands is not part of the dataset; campaign owners can be changed below.</Note></div>
      </Card>

      <Card title="Campaign management" subtitle="Create campaigns, reassign owners, set planned start and end dates. Campaign definitions are edited in place; every change is in the edit log and Reset demo data restores the originals.">
        <TableWrap>
          <table className="data">
            <thead><tr><th>Campaign</th><th>Channel</th><th>Owner</th><th>Planned start</th><th>Planned end</th><th></th></tr></thead>
            <tbody>{campaigns.map((c) => <CampaignRow key={c.sponsor_campaign_id} c={c as never} owners={owners as never} />)}</tbody>
          </table>
        </TableWrap>
        <div className="mt-4 border-t border-line pt-3">
          <div className="mb-2 text-xs font-semibold text-muted">New campaign</div>
          <NewCampaign owners={owners as never} />
        </div>
      </Card>
    </div>
  );
}
