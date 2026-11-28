import { rpc } from '@/lib/server/db';
import { parseAsOf, inr, lakh, pct, istDate, label } from '@/lib/format';
import { addDays } from '@/lib/dates';
import { Card, ErrorBox, KindPill, Note, PageHeader, Pill, TableWrap } from '@/components/ui';
import { OpenOpportunityButton, QualificationChanger, StageChanger, TaskDraftButton, TierPicker } from '@/components/pipeline';
import { NewDealButton } from '@/components/NewDeal';
import { isReviewMode } from '@/lib/format';
import { getRole } from '@/lib/server/role';

export const dynamic = 'force-dynamic';
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const STAGE_ORDER = ['negotiating', 'proposal_sent', 'contacted', 'prospecting', 'partner_confirmed', 'lost', 'withdrawn'];

export default async function Pipeline({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const asOf = parseAsOf(sp.asof);
  const show = sp.show === 'all' ? 'all' : 'open';
  const { ownerId } = await getRole();
  let d;
  try {
    const [opps, idle, stale, workload, projection, plan, tiers, brands, campaigns, owners, tierList, details, fdeals] = await Promise.all([
      rpc<R>('opportunities_asof', { as_of: asOf }),
      rpc<R>('list_idle_qualified', { as_of: asOf }),
      rpc<R>('list_stale_opportunities', { as_of: asOf, days: 14 }),
      rpc<R>('get_owner_workload', { as_of: asOf }),
      rpc<R>('get_forecast_stages', { as_of: asOf }),
      rpc<R>('get_rebalance_plan', { as_of: asOf, p_kind: 'all' }),
      rpc<R>('list_opportunity_tiers'),
      rpc<R>('list_brands', {}),
      rpc<R>('list_campaigns'),
      rpc<R>('list_owners'),
      rpc<R>('get_tier_inventory', {}),
      rpc<R>('list_deal_details'),
      rpc<R>('get_forecast_deals', { as_of: asOf }),
    ]);
    d = { opps, idle, stale, workload, projection, plan, tiers, brands, campaigns, owners, tierList, details, fdeals };
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  const mine = <T extends R>(xs: T[]) => (ownerId ? xs.filter((x) => x.owner_id === ownerId) : xs);
  const { projection } = d;
  const review = isReviewMode(asOf);
  const suggest = new Map(d.plan.map((p) => [p.brand_id, p]));
  const tierOf = new Map(d.tiers.map((t) => [t.opportunity_id, t]));
  const detailOf = new Map(d.details.map((x) => [x.opportunity_id, x]));
  const chanceOf = new Map((d.fdeals as R[]).map((x) => [x.opportunity_id, x.p_close_by_event]));
  const opps = mine(d.opps), idle = mine(d.idle), stale = mine(d.stale), workload = mine(d.workload);
  const rows = opps
    .filter((o) => show === 'all' || o.is_open)
    .sort((a, b) => STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage) || b.days_since_change - a.days_since_change);
  // 7-day rule (bet 2): each idle brand goes to the account owner with the lowest load (open opportunities + open tasks) (get_rebalance_plan); escalate after 7 days.
  const idleTasks = idle.map((b) => {
    const p = suggest.get(b.brand_id);
    return {
      title: `Send proposal to ${b.brand_name}${p?.escalate ? ' (escalated: 7+ days)' : ''}`,
      description: `Qualified on ${istDate(b.qualified_at)} via ${b.campaign_name} (${b.kind}); no opportunity yet. ${p?.reason ?? ''}`,
      owner_id: p?.suggested_owner_id ?? b.owner_id, owner_name: p?.suggested_owner_name ?? b.owner_name, related_brand_id: b.brand_id,
      related_campaign_id: b.sponsor_campaign_id, initiative_id: 'B2', due_date: addDays(asOf, 3),
    };
  });
  const warmIdleTasks = idleTasks.filter((_, i) => idle[i].kind === 'warm');
  const staleTasks = stale.filter((s) => !s.has_open_task).map((s) => ({
    title: `Move ${s.opportunity_name} (${label(s.stage)}, ${s.days_since_change} days idle)`,
    description: `No stage change since ${istDate(s.last_change_at)}. Decide: advance, or close as lost.`,
    owner_id: s.owner_id, owner_name: s.owner_name, related_opportunity_id: s.opportunity_id, related_brand_id: s.brand_id,
    related_campaign_id: s.sponsor_campaign_id, due_date: addDays(asOf, 3),
  }));

  return (
    <div className="space-y-5">
      <PageHeader title="SponsorOS Pipeline"
        subtitle={<>Opportunities as of {istDate(asOf)}. Changing a stage inserts a new history row effective at the end of {istDate(asOf)} (IST);
          earlier snapshots stay unchanged. Lost and withdrawn need a reason.</>}>
        <span data-tour="new-deal" className="inline-block"><NewDealButton asOf={asOf} review={review} brands={d.brands as never} campaigns={d.campaigns as never} owners={d.owners as never}
          tiers={d.tierList.map((x) => ({ tier: x.tier, price_inr: x.price_inr })) as never} /></span>
      </PageHeader>

      <div className="grid gap-4 xl:grid-cols-[1fr_27rem]">
        <Card tour="opp-list" title={`${show === 'open' ? 'Open' : 'All'} opportunities (${rows.length})`}
          right={<a className="text-xs font-semibold text-accent" href={`?${new URLSearchParams({ ...(asOf !== '2025-04-20' ? { asof: asOf } : {}), ...(show === 'open' ? { show: 'all' } : {}) })}`}>
            {show === 'open' ? 'Show closed too' : 'Open only'}</a>}>
          <TableWrap maxH="38rem">
            <table className="data">
              <thead><tr><th>Opportunity</th><th>Source</th><th>Support</th><th className="r">Proposed</th><th className="r">Confirmed</th>
                <th className="r" title="Chance this open deal signs before the event, from the one forecast engine (same number in the chat and the forecast)">Chance by event</th>
                <th>Owner</th><th className="r">Days since change</th><th>Stage</th><th>2026 tier</th></tr></thead>
              <tbody>
                {rows.map((o) => (
                  <tr key={o.opportunity_id}>
                    <td><div className="font-medium">{o.opportunity_name}</div><div className="text-xs text-muted">{o.opportunity_id} · {o.industry}</div>
                      {detailOf.get(o.opportunity_id)?.expected_sign_date && o.is_open && <div className="text-[11px] text-muted">expected sign {istDate(detailOf.get(o.opportunity_id)!.expected_sign_date)}</div>}
                      {detailOf.get(o.opportunity_id)?.close_reason && !o.is_open && <div className="text-[11px] text-bad">{label(o.stage)}: {detailOf.get(o.opportunity_id)!.close_reason}</div>}</td>
                    <td><div className="flex items-center gap-1"><KindPill kind={o.kind} /><span className="text-xs">{o.sponsor_campaign_id}</span></div></td>
                    <td>{o.support_type === 'cash' ? 'cash' : <Pill>in-kind</Pill>}</td>
                    <td className="r">{inr(o.proposed_value_inr)}</td><td className="r">{o.confirmed_value_inr ? inr(o.confirmed_value_inr) : '–'}</td>
                    <td className="r">{o.is_open && chanceOf.has(o.opportunity_id) ? pct(chanceOf.get(o.opportunity_id)) : '–'}</td>
                    <td className="whitespace-nowrap">{o.owner_name}</td>
                    <td className={`r ${o.is_open && o.days_since_change >= 14 ? 'font-semibold text-bad' : ''}`}>{o.days_since_change}</td>
                    <td><StageChanger opportunityId={o.opportunity_id} stage={o.stage} asOf={asOf} /></td>
                    <td><TierPicker opportunityId={o.opportunity_id} tier={tierOf.get(o.opportunity_id)?.tier} addon={tierOf.get(o.opportunity_id)?.addon} asOf={asOf} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </Card>

        <div className="space-y-4">
          <Card title="Owner workload" subtitle="Open opportunities and open tasks per owner (owners come from the data).">
            <table className="data">
              <thead><tr><th>Owner</th><th className="r">Open opps</th><th className="r">Stale</th><th className="r">Idle brands</th><th className="r">Open tasks</th></tr></thead>
              <tbody>
                {workload.map((w) => (
                  <tr key={w.owner_id}><td>{w.owner_name}<div className="text-[11px] text-muted">{w.owner_id}</div></td>
                    <td className="r">{w.open_opportunities}</td><td className="r">{w.stale_opportunities}</td>
                    <td className="r">{w.idle_qualified_brands_owned}</td>
                    <td className="r">{w.open_tasks}{w.overdue_tasks ? <span className="text-bad"> ({w.overdue_tasks} late)</span> : ''}</td></tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Card title="Forecast (one engine)" subtitle="p(close by the event) = (wins + 5 x 0.60) / (closed + 5) per channel and stage, x a time factor; new in-app deals use 0.50 [A]. Same numbers as the command center and the analyst.">
            <table className="data">
              <thead><tr><th>Stage</th><th className="r">Open</th><th className="r">Modelled p</th><th className="r">Expected deals</th><th className="r">Expected value</th></tr></thead>
              <tbody>
                {projection.filter((p) => p.open_opportunities > 0).map((p) => (
                  <tr key={p.kind + p.stage}>
                    <td>{p.kind === 'new' ? 'new' : <KindPill kind={p.kind} />} {label(p.stage)}</td>
                    <td className="r">{p.open_opportunities} · {lakh(p.open_value_inr)}</td>
                    <td className="r" title={p.rate_basis}>{pct(p.close_rate)}</td>
                    <td className="r">{Number(p.expected_deals).toFixed(1)}</td>
                    <td className="r font-semibold">{lakh(p.expected_value_inr)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <details className="mt-2 text-[11px] text-muted"><summary className="cursor-pointer">Raw history (not the forecast)</summary>
              {projection.filter((p) => p.kind !== 'new').map((p) => <div key={'r' + p.kind + p.stage}>{p.kind} {label(p.stage)}: raw {p.raw_rate === null ? 'no closed deals' : pct(p.raw_rate)} · modelled {pct(p.close_rate)} ({p.rate_basis})</div>)}
            </details>
          </Card>
        </div>
      </div>

      <div id="idle" />
      <Card tour="idle-brands" title={`Idle qualified brands (${idle.length})`}
        subtitle="Latest qualification is 'qualified' but the brand has no opportunity. 7-day rule: each is auto-assigned to the account owner with the lowest load (open opportunities + open tasks) (counting this batch); 7+ days waiting = escalate to the head."
        right={review ? undefined : <div className="flex flex-wrap gap-2">
          <TaskDraftButton label={`Rebalance: draft ${warmIdleTasks.length} warm tasks`} tasks={warmIdleTasks} />
          <TaskDraftButton small label={`All ${idle.length}`} tasks={idleTasks} />
        </div>}>
        <TableWrap>
          <table className="data">
            <thead><tr><th>Brand</th><th>Source</th><th>Industry</th><th>Owner now</th><th>Assign to (lowest load)</th><th>Qualified on</th><th className="r">Days idle</th><th>Task</th><th>Proposal</th><th>Qualification</th></tr></thead>
            <tbody>
              {idle.map((b, i) => (
                <tr key={b.brand_id}>
                  <td className="font-medium">{b.brand_name}<div className="text-xs text-muted">{b.brand_id}</div></td>
                  <td><div className="flex items-center gap-1"><KindPill kind={b.kind} /><span className="text-xs">{b.sponsor_campaign_id} {b.campaign_name}</span></div></td>
                  <td>{b.industry}</td><td>{b.owner_name}</td>
                  <td className="whitespace-nowrap">{suggest.get(b.brand_id)?.suggested_owner_name ?? '–'}
                    <div className="text-[10px] text-muted">{suggest.get(b.brand_id) ? `${suggest.get(b.brand_id)?.owner_open_before} open before` : ''}</div></td>
                  <td>{istDate(b.qualified_at)}</td>
                  <td className="r">{b.days_since_qualified}{suggest.get(b.brand_id)?.escalate && <div><Pill tone="bad">escalate</Pill></div>}</td>
                  <td>{!review && <TaskDraftButton small label="Task" tasks={[idleTasks[i]]} />}</td>
                  <td>{!review && <OpenOpportunityButton brandId={b.brand_id} ownerId={suggest.get(b.brand_id)?.suggested_owner_id} ownerName={suggest.get(b.brand_id)?.suggested_owner_name} asOf={asOf} />}</td>
                  <td><QualificationChanger brandId={b.brand_id} asOf={asOf} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Card>

      <Card title={`Stale opportunities (${stale.length})`} subtitle="Open stage with no change in 14+ days. Rule: each becomes a task for its owner."
        right={<TaskDraftButton label={`Draft tasks for ${staleTasks.length} without a task`} tasks={staleTasks} />}>
        {stale.length === 0 ? <Note>No stale opportunities on this date.</Note> : (
          <TableWrap maxH="24rem">
            <table className="data">
              <thead><tr><th>Opportunity</th><th>Stage</th><th>Owner</th><th>Last change</th><th className="r">Days</th><th className="r">Proposed</th><th>Open task</th></tr></thead>
              <tbody>
                {stale.map((s) => (
                  <tr key={s.opportunity_id}><td>{s.opportunity_name}</td><td>{label(s.stage)}</td><td>{s.owner_name}</td>
                    <td>{istDate(s.last_change_at)}</td><td className="r font-semibold">{s.days_since_change}</td>
                    <td className="r">{inr(s.proposed_value_inr)}</td><td>{s.has_open_task ? <Pill tone="good">yes</Pill> : <Pill tone="bad">no</Pill>}</td></tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>
    </div>
  );
}
