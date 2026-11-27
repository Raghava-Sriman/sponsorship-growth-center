import Link from 'next/link';
import { rpc, rpcOne } from '@/lib/server/db';
import { parseAsOf, inr, lakh, pct, istDate, withAsOf, n, label, isReviewMode } from '@/lib/format';
import { Card, ErrorBox, Flag, Note, PageHeader, SimulatedBadge, Stat, TableWrap } from '@/components/ui';
import { FunnelBars, TrendChart } from '@/components/charts';

export const dynamic = 'force-dynamic';

type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export default async function Overview({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const asOf = parseAsOf((await searchParams).asof);
  const review = isReviewMode(asOf);
  let data;
  try {
    const [targets, funnel, cash, flags, trend, warm, cold, idle, pace, forecast, stages, overlap] = await Promise.all([
      rpcOne<R>('get_targets', { as_of: asOf }),
      rpcOne<R>('get_funnel', { as_of: asOf }),
      rpcOne<R>('get_cash_position', { as_of: asOf }),
      rpc<R>('get_decision_flags', { as_of: asOf }),
      rpc<R>('get_target_trend', { p_to: asOf, step_days: 7 }),
      rpcOne<R>('get_funnel', { as_of: asOf, p_kind: 'warm' }),
      rpcOne<R>('get_funnel', { as_of: asOf, p_kind: 'cold' }),
      rpc<R>('get_idle_qualified_summary', { as_of: asOf }),
      rpcOne<R>('get_pace', { as_of: asOf }),
      rpcOne<R>('get_forecast', { as_of: asOf }),
      rpc<R>('get_forecast_stages', { as_of: asOf }),
      rpcOne<R>('get_kind_overlap', { as_of: asOf }),
    ]);
    data = { targets, funnel, cash, flags, trend, warm, cold, idle, pace, forecast, stages, overlap };
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  const { targets: t, funnel: f, cash: c, flags, trend, warm, cold, idle, pace: p, forecast: fc, stages, overlap: ov } = data;
  if (!t || !f || !c || !p || !fc) return <ErrorBox error="No data for this date (records start 15 Jan 2025)" />;
  const idleTotal = idle.find((r) => r.level === 'total')?.idle_brands ?? 0;
  const idleWarm = idle.find((r) => r.level === 'kind' && r.kind === 'warm')?.idle_brands ?? 0;

  return (
    <div className="space-y-5">
      <PageHeader title="Overview"
        subtitle={<>Snapshot as of the end of {istDate(asOf)} (IST). Target plan in force: <b>{t.target_version}</b> (from {istDate(t.target_effective_at)}).
          {' '}{p.days_to_event > 0 ? <><b>{p.days_to_event} days</b> to the event (12 Apr 2025).</> : <>The event was on 12–13 Apr 2025.</>}</>}>
        <Link href={withAsOf('/brief', asOf)} className="rounded-md bg-accent-strong px-3 py-1.5 text-xs font-semibold text-white">Monday brief →</Link>
      </PageHeader>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Confirmed partnerships vs target" value={<>{t.partnerships_actual} <span className="text-base font-normal text-muted">/ {t.partnerships_goal}</span></>}
          tone={Number(t.partnerships_gap) > 0 ? 'bad' : 'good'}
          sub={Number(t.partnerships_gap) > 0 ? `${t.partnerships_gap} short of target` : 'Target met'} />
        <Stat label="Qualified brands vs target" value={<>{t.qualified_actual} <span className="text-base font-normal text-muted">/ {t.qualified_goal}</span></>}
          tone={Number(t.qualified_gap) > 0 ? 'bad' : 'good'}
          sub={`${idleTotal} qualified brands have no opportunity (${idleWarm} warm)`} />
        <Stat label="Confirmed value (reported, not cash)" value={lakh(f.confirmed_value_inr)}
          sub={`Cash ${lakh(f.confirmed_cash_inr)} · In-kind ${lakh(f.confirmed_in_kind_inr)}`} />
        <Stat label="Cash received before the event" value={lakh(c.received_before_event_inr)}
          tone={Number(c.collected_vs_plan) >= 1 ? 'good' : 'warn'}
          sub={<span className="flex flex-wrap items-center gap-1">due before event {lakh(c.due_before_event_inr)} · plan {lakh(c.planned_prefest_collection_inr)} <SimulatedBadge /></span>} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Pace vs target" subtitle="2025 confirmation curve scaled to the 28-partnership target (× 28/25)." right={<Flag flag={p.flag} />}>
          <div className="grid grid-cols-3 gap-3 text-center">
            <div><div className="num text-2xl font-semibold">{p.confirmed}</div><div className="text-xs text-muted">confirmed now</div></div>
            <div><div className="num text-2xl font-semibold">{Number(p.pace_needed).toFixed(1)}</div><div className="text-xs text-muted">needed by now</div></div>
            <div><div className="num text-2xl font-semibold">{pct(p.pace_ratio)}</div><div className="text-xs text-muted">of pace</div></div>
          </div>
          <div className="mt-3 text-xs text-muted">Milestones: <b className="text-ink">{Math.round(p.pace_t45)} by T-45</b> (26 Feb) and <b className="text-ink">{Math.round(p.pace_t30)} by T-30</b> (13 Mar).
            Under 80% of pace = change; under 60% at T-30 = stop the stretch. {review ? '' : p.action}</div>
        </Card>

        <Card title="Forecast to event day" subtitle="Open deals × 2025 close rate for their current stage (from the full 2025 history).">
          <div className="grid grid-cols-3 gap-3 text-center">
            <div><div className="num text-2xl font-semibold">{Number(fc.projected_confirmed).toFixed(1)}</div><div className="text-xs text-muted">projected deals vs {fc.target} target</div></div>
            <div><div className="num text-2xl font-semibold">{lakh(fc.projected_value_inr)}</div><div className="text-xs text-muted">projected value (reported)</div></div>
            <div><div className="num text-2xl font-semibold">{lakh(fc.projected_cash_before_event_inr)}</div><div className="text-xs text-muted">projected cash before event <SimulatedBadge /></div></div>
          </div>
          <table className="data mt-3">
            <thead><tr><th>Stage</th><th className="r">Open</th><th className="r">2025 close rate</th><th className="r">Expected deals</th><th className="r">Expected value</th></tr></thead>
            <tbody>
              {stages.map((s) => (
                <tr key={s.stage}><td>{label(s.stage)}</td><td className="r">{s.open_opportunities}</td><td className="r">{pct(s.close_rate)}</td>
                  <td className="r">{Number(s.expected_deals).toFixed(1)}</td><td className="r">{lakh(s.expected_value_inr)}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-[11px] text-muted">
            Plan page (2026 model, cash before fest): 2025 {lakh(Number(fc.plan_2025_lakh) * 1e5)} · base {lakh(Number(fc.plan_base_lakh) * 1e5)} · stretch {lakh(Number(fc.plan_stretch_lakh) * 1e5)}.
            {fc.new_deals_can_pay_before_event ? ' New deals confirmed now still fall due before the event.' : ' Deals confirmed from now on fall due after the event under the current payment terms.'}
            {' '}Rates use the final 2025 outcomes, so earlier dates see a benchmark, not a prediction.
          </p>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <Card title="Funnel" subtitle="Each step is its own population; they are not subsets of one another.">
          <FunnelBars steps={[
            { label: 'Prospects (brands)', value: Number(f.prospects), detail: 'Distinct brands with a root touch: outreach sent, introduction received or web inbound' },
            { label: 'Conversations', value: Number(f.positive_reply_brands), detail: 'Distinct brands with at least one positive reply' },
            { label: 'Proposals (opps)', value: Number(f.proposals), detail: 'Opportunities that ever reached proposal_sent by this date' },
            { label: 'Signed (opps)', value: Number(f.confirmed), detail: 'Opportunities whose latest stage is partner_confirmed' },
            { label: 'Cash collected (deals)', value: Number(c.paid_before_event_invoices), detail: 'Cash deals whose simulated invoice was received before the event start (12 Apr 2025, 10:00 IST)' },
          ]} />
          <div className="mt-4 grid grid-cols-2 gap-2 text-xs text-muted sm:grid-cols-4">
            <div>Replied brands <b className="num block text-sm text-ink">{n(f.replied_brands)}</b></div>
            <div>Meetings held <b className="num block text-sm text-ink">{n(f.meeting_held_brands)}</b></div>
            <div>Opportunities <b className="num block text-sm text-ink">{n(f.opportunities)}</b></div>
            <div>Open pipeline <b className="num block text-sm text-ink">{lakh(f.open_pipeline_inr)}</b></div>
          </div>
        </Card>

        <Card title="Cash position" right={<SimulatedBadge />}
          subtitle={`Simulated: invoice on confirmation, due ${c.payment_terms_days} days later, received on the due date. Confirmed value is reported, not proof of bank receipt.`}>
          <table className="data">
            <thead><tr><th></th><th className="r">Due (scheduled)</th><th className="r">Received</th></tr></thead>
            <tbody>
              <tr><td>Before the event (12 Apr 10:00)</td><td className="r">{inr(c.due_before_event_inr)}</td><td className="r font-semibold">{inr(c.received_before_event_inr)}</td></tr>
              <tr><td>Before T-7 (5 Apr 10:00)</td><td className="r">{inr(c.due_before_t7_inr)}</td><td className="r">{inr(c.received_before_t7_inr)}</td></tr>
            </tbody>
          </table>
          <table className="data mt-2">
            <tbody>
              <tr><td>Signed cash (confirmed cash deals)</td><td className="r">{inr(c.signed_cash_inr)}</td></tr>
              <tr><td>Invoiced ({c.invoices} invoices)</td><td className="r">{inr(c.invoiced_inr)}</td></tr>
              <tr><td>Invoiced but unpaid</td><td className="r">{inr(c.invoiced_unpaid_inr)}</td></tr>
              <tr><td>Plan: signed cash × {c.prefest_collection_rate} collected before the fest (GHC experience)</td><td className="r">{inr(c.planned_prefest_collection_inr)}</td></tr>
              <tr><td>Received before the event vs plan</td><td className="r font-semibold">{pct(c.collected_vs_plan)}</td></tr>
              <tr><td>In-kind (never counts as cash)</td><td className="r text-muted">{inr(c.signed_in_kind_inr)}</td></tr>
            </tbody>
          </table>
        </Card>
      </div>

      <Card title="Decision flags" subtitle={review ? 'Review mode: results only, no recommendations.' : 'Slide 3 of the plan, evaluated on this snapshot. Every threshold is editable.'}
        right={<Link href={withAsOf('/initiatives#thresholds', asOf)} className="text-xs font-semibold text-accent">Edit thresholds →</Link>}>
        <TableWrap>
          <table className="data">
            <thead><tr><th>Bet</th><th>Signal</th><th>Measured</th><th>Need</th><th>Rule</th><th>Flag</th><th>Action</th></tr></thead>
            <tbody>
              {flags.map((r) => (
                <tr key={r.key}>
                  <td className="whitespace-nowrap font-medium">{r.bet}</td><td>{r.rule}</td>
                  <td className="num max-w-[24rem]">{r.metric}</td><td className="whitespace-nowrap">{r.need}</td>
                  <td className="text-xs text-muted">{r.threshold}</td>
                  <td><Flag flag={r.flag} /></td><td>{r.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        <div className="mt-3"><Note>Upfront-terms figures use simulated payments. Activation links record an association with attendee campaigns, not causal uplift.</Note></div>
      </Card>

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
              {([['Warm', warm], ['Cold', cold]] as [string, R | undefined][]).map(([name, r]) => r && (
                <tr key={name}>
                  <td className="font-semibold">{name}</td>
                  <td className="r">{r.prospects}</td><td className="r">{r.positive_reply_brands}</td>
                  <td className="r">{r.qualified_brands}</td><td className="r">{r.opportunities}</td>
                  <td className="r font-semibold">{r.confirmed}</td>
                  <td className="r">{r.opportunities ? `${r.confirmed} of ${r.opportunities}` : '–'}</td>
                  <td className="r">{lakh(r.confirmed_value_inr)}</td><td className="r">{lakh(r.open_pipeline_inr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        {ov && Number(ov.both_kinds) > 0 && (
          <p className="mt-2 text-[11px] text-muted">
            Note: warm ({ov.warm_prospects}) + cold ({ov.cold_prospects}) = {ov.warm_plus_cold} is more than the {ov.total_prospects} prospects
            because {ov.both_kinds} brands came through both a warm and a cold campaign.
          </p>
        )}
      </Card>
    </div>
  );
}
