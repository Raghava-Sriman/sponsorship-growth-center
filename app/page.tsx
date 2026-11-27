import Link from 'next/link';
import { rpc, rpcOne } from '@/lib/server/db';
import { parseAsOf, inr, lakh, pct, istDate, withAsOf, n } from '@/lib/format';
import { Card, ErrorBox, Flag, Note, PageHeader, SimulatedBadge, Stat, TableWrap } from '@/components/ui';
import { FunnelBars, TrendChart } from '@/components/charts';

export const dynamic = 'force-dynamic';

type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export default async function Overview({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const asOf = parseAsOf((await searchParams).asof);
  let data;
  try {
    const [targets, funnel, cash, flags, trend, warm, cold, idle] = await Promise.all([
      rpcOne<R>('get_targets', { as_of: asOf }),
      rpcOne<R>('get_funnel', { as_of: asOf }),
      rpcOne<R>('get_cash_position', { as_of: asOf }),
      rpc<R>('get_decision_flags', { as_of: asOf }),
      rpc<R>('get_target_trend', { p_to: asOf, step_days: 7 }),
      rpcOne<R>('get_funnel', { as_of: asOf, p_kind: 'warm' }),
      rpcOne<R>('get_funnel', { as_of: asOf, p_kind: 'cold' }),
      rpc<R>('list_idle_qualified', { as_of: asOf }),
    ]);
    data = { targets, funnel, cash, flags, trend, warm, cold, idle };
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  const { targets: t, funnel: f, cash: c, flags, trend, warm, cold, idle } = data;
  if (!t || !f || !c) return <ErrorBox error="No data for this date (records start 15 Jan 2025)" />;
  const idleWarm = idle.filter((r) => r.kind === 'warm').length;

  return (
    <div className="space-y-5">
      <PageHeader title="Overview"
        subtitle={<>Snapshot as of the end of {istDate(asOf)} (IST). Target plan in force: <b>{t.target_version}</b> (from {istDate(t.target_effective_at)}).</>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Confirmed partnerships vs target" value={<>{t.partnerships_actual} <span className="text-base font-normal text-muted">/ {t.partnerships_goal}</span></>}
          tone={Number(t.partnerships_gap) > 0 ? 'bad' : 'good'}
          sub={Number(t.partnerships_gap) > 0 ? `${t.partnerships_gap} short of target` : 'Target met'} />
        <Stat label="Qualified brands vs target" value={<>{t.qualified_actual} <span className="text-base font-normal text-muted">/ {t.qualified_goal}</span></>}
          tone={Number(t.qualified_gap) > 0 ? 'bad' : 'good'}
          sub={`${idle.length} qualified brands have no opportunity (${idleWarm} warm)`} />
        <Stat label="Confirmed value (reported, not cash)" value={lakh(f.confirmed_value_inr)}
          sub={`Cash ${lakh(f.confirmed_cash_inr)} · In-kind ${lakh(f.confirmed_in_kind_inr)}`} />
        <Stat label="Cash collected before the event" value={lakh(c.received_before_event_inr)}
          tone={Number(c.collected_vs_plan) >= 1 ? 'good' : 'warn'}
          sub={<span className="flex flex-wrap items-center gap-1">vs plan {lakh(c.planned_prefest_collection_inr)} ({pct(c.collected_vs_plan)}) <SimulatedBadge /></span>} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <Card title="Funnel" subtitle="Each step is its own population; they are not subsets of one another.">
          <FunnelBars steps={[
            { label: 'Prospects (brands)', value: Number(f.prospects), detail: 'Distinct brands with a root touch: outreach sent, introduction received or web inbound' },
            { label: 'Conversations', value: Number(f.positive_reply_brands), detail: 'Distinct brands with at least one positive reply' },
            { label: 'Proposals (opps)', value: Number(f.proposals), detail: 'Opportunities that ever reached proposal_sent by this date' },
            { label: 'Signed (opps)', value: Number(f.confirmed), detail: 'Opportunities whose latest stage is partner_confirmed' },
            { label: 'Cash collected (deals)', value: Number(c.paid_before_event_invoices), detail: 'Cash deals with the simulated invoice received before the event start (12 Apr 2025, 10:00 IST)' },
          ]} />
          <div className="mt-4 grid grid-cols-2 gap-2 text-xs text-muted sm:grid-cols-4">
            <div>Replied brands <b className="num block text-sm text-ink">{n(f.replied_brands)}</b></div>
            <div>Meetings held <b className="num block text-sm text-ink">{n(f.meeting_held_brands)}</b></div>
            <div>Opportunities <b className="num block text-sm text-ink">{n(f.opportunities)}</b></div>
            <div>Open pipeline <b className="num block text-sm text-ink">{lakh(f.open_pipeline_inr)}</b></div>
          </div>
        </Card>

        <Card title="Cash position" right={<SimulatedBadge />}
          subtitle="From the simulated payments table. Confirmed value is reported, not proof of bank receipt.">
          <table className="data">
            <tbody>
              <tr><td>Signed cash (confirmed cash deals)</td><td className="r">{inr(c.signed_cash_inr)}</td></tr>
              <tr><td>Invoiced ({c.invoices} invoices)</td><td className="r">{inr(c.invoiced_inr)}</td></tr>
              <tr><td>Received before event start</td><td className="r font-semibold">{inr(c.received_before_event_inr)}</td></tr>
              <tr><td>Received by {istDate(asOf)}</td><td className="r">{inr(c.received_inr)}</td></tr>
              <tr><td>Invoiced but unpaid</td><td className="r">{inr(c.invoiced_unpaid_inr)}</td></tr>
              <tr><td>…of which overdue</td><td className="r text-bad">{inr(c.overdue_unpaid_inr)}</td></tr>
              <tr><td>Plan: signed cash × pre-fest collection rate {c.prefest_collection_rate} (GHC experience)</td><td className="r">{inr(c.planned_prefest_collection_inr)}</td></tr>
              <tr><td>Collected vs plan</td><td className="r font-semibold">{pct(c.collected_vs_plan)}</td></tr>
              <tr><td>In-kind (never counts as cash)</td><td className="r text-muted">{inr(c.signed_in_kind_inr)}</td></tr>
            </tbody>
          </table>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Confirmed partnerships vs target over time" subtitle="Each point is a full as-of snapshot (weekly).">
          <TrendChart title="Confirmed partnerships" points={trend.map((r) => ({ date: r.as_of_date, actual: Number(r.partnerships_actual), target: Number(r.partnerships_goal) }))} />
        </Card>
        <Card title="Qualified brands vs target over time" subtitle="Target changed from the launch plan (40/20) to the revised plan (55/28) on 15 Mar 2025.">
          <TrendChart title="Qualified brands" points={trend.map((r) => ({ date: r.as_of_date, actual: Number(r.qualified_actual), target: Number(r.qualified_goal) }))} />
        </Card>
      </div>

      <Card title="Warm vs cold sourcing" subtitle="Warm = introduction and web inbound campaigns; cold = email and LinkedIn outreach."
        right={<Link href={withAsOf('/campaigns', asOf)} className="text-xs font-semibold text-accent">Campaign detail →</Link>}>
        <TableWrap>
          <table className="data">
            <thead><tr><th>Source</th><th className="r">Prospects</th><th className="r">Positive replies</th><th className="r">Qualified</th>
              <th className="r">Opportunities</th><th className="r">Confirmed</th><th className="r">Opp → confirmed</th><th className="r">Confirmed value</th><th className="r">Open pipeline</th></tr></thead>
            <tbody>
              {[['Warm', warm], ['Cold', cold]].map(([name, r]) => r && (
                <tr key={name as string}>
                  <td className="font-semibold">{name as string}</td>
                  <td className="r">{(r as R).prospects}</td><td className="r">{(r as R).positive_reply_brands}</td>
                  <td className="r">{(r as R).qualified_brands}</td><td className="r">{(r as R).opportunities}</td>
                  <td className="r font-semibold">{(r as R).confirmed}</td>
                  <td className="r">{(r as R).opportunities ? `${(r as R).confirmed} of ${(r as R).opportunities}` : '–'}</td>
                  <td className="r">{lakh((r as R).confirmed_value_inr)}</td><td className="r">{lakh((r as R).open_pipeline_inr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Card>

      <Card title="Decision flags" subtitle="Thresholds from slide 3 of the plan, evaluated on this snapshot.">
        <TableWrap>
          <table className="data">
            <thead><tr><th>Bet</th><th>Signal</th><th>Scope</th><th>Measured</th><th>Rule</th><th>Flag</th><th>Action</th></tr></thead>
            <tbody>
              {flags.map((r, i) => (
                <tr key={i}>
                  <td className="whitespace-nowrap font-medium">{r.bet}</td><td>{r.rule}</td><td className="text-muted">{r.scope}</td>
                  <td className="num">{r.metric}</td><td className="text-xs text-muted">{r.threshold}</td>
                  <td><Flag flag={r.flag} /></td><td>{r.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        <div className="mt-3"><Note>Cash-based flags use simulated payments. Activation links record an association with attendee campaigns, not causal uplift.</Note></div>
      </Card>
    </div>
  );
}
