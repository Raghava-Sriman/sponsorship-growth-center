import Link from 'next/link';
import { Suspense } from 'react';
import { rpc, rpcOne } from '@/lib/server/db';
import { parseAsOf, inr, lakh, pct, istDate, withAsOf, n, label, isReviewMode, CASH_DEFINITION } from '@/lib/format';
import RuleActions from '@/components/RuleActions';
import { Metric } from '@/components/Metric';
import { METRICS } from '@/lib/metrics';
import { AskButton } from '@/components/AskButton';
import { BacktestFlag, Card, ErrorBox, Flag, Note, PageHeader, Sim, SimulatedBadge, Stat, TableWrap } from '@/components/ui';
import { FunnelBars, TrendChart } from '@/components/charts';
import { MyWork, TeamTable } from '@/components/team';
import { MyTodos } from '@/components/todos';
import { getRole } from '@/lib/server/role';
import { TaskDraftButton } from '@/components/pipeline';
import { NewDealButton } from '@/components/NewDeal';

export const dynamic = 'force-dynamic';

type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

// Where each red flag is diagnosed (the weekly loop's Diagnose step ticks when every red flag of the week has been opened).
const FLAG_PAGE: Record<string, string> = {
  pace: '/initiatives', cash_plan: '/payments', payment_terms: '/initiatives', payment_on_time: '/payments', seven_day: '/pipeline',
  seven_day_coverage: '/pipeline', idle_qualified: '/pipeline', warm_intros: '/campaigns', addons: '/initiatives', inbound_page: '/campaigns',
};

export default async function Overview({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const asOf = parseAsOf((await searchParams).asof);
  const review = isReviewMode(asOf);
  const { ownerId } = await getRole();
  let data;
  let deal: { brands: R[]; campaigns: R[]; owners: R[]; tiers: R[] } = { brands: [], campaigns: [], owners: [], tiers: [] };
  try {
    const [targets, funnel, cash, flags, trend, warm, cold, idle, pace, forecast, stages, overlap, pace7, cashPlan] = await Promise.all([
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
      rpcOne<R>('get_cash_pace', { as_of: asOf }),
      rpcOne<R>('get_cash_plan', { as_of: asOf }),
    ]);
    // One parallel batch for the rest (each batch costs a round trip to the database).
    const [audience, team, deadlines, tasks, suggestions, progress, completion, brands, campaigns, owners, tiers] = await Promise.all([
      rpcOne<R>('get_audience', { as_of: asOf }),
      rpc<R>('get_team', { as_of: asOf }),
      ownerId ? rpc<R>('get_deadlines', { as_of: asOf }) : Promise.resolve([] as R[]),
      ownerId ? rpc<R>('list_tasks', { p_owner_id: ownerId, p_open_only: true, as_of: asOf }) : Promise.resolve([] as R[]),
      ownerId ? rpc<R>('get_todo_suggestions', { as_of: asOf, p_owner_id: ownerId }) : Promise.resolve([] as R[]),
      ownerId ? rpc<R>('get_todo_progress', { as_of: asOf, p_owner_id: ownerId }) : Promise.resolve([] as R[]),
      ownerId ? Promise.resolve([] as R[]) : rpc<R>('get_team_completion', { as_of: asOf }),
      rpc<R>('list_brands', {}), rpc<R>('list_campaigns'), rpc<R>('list_owners'), rpc<R>('get_tier_inventory', {}),
    ]);
    data = { cashPlan, pace7, targets, funnel, cash, flags, trend, warm, cold, idle, pace, forecast, stages, overlap, audience, team, deadlines, tasks, suggestions, progress, completion };
    deal = { brands, campaigns, owners, tiers: tiers.map((x) => ({ tier: x.tier, price_inr: x.price_inr })) };
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  const { cashPlan, pace7, targets: t, funnel: f, cash: c, flags, trend, warm, cold, idle, pace: p, forecast: fc, stages, overlap: ov, audience: au, team } = data;
  const myDeals = ownerId ? data.deadlines.filter((r) => r.owner_id === ownerId && r.stage !== 'partner_confirmed') : [];
  const myName = ownerId ? team.find((r) => r.owner_id === ownerId)?.owner_name ?? ownerId : '';
  if (!t || !f || !c || !p || !fc) return <ErrorBox error="No data for this date (records start 15 Jan 2025)" />;
  const idleTotal = idle.find((r) => r.level === 'total')?.idle_brands ?? 0;
  const idleWarm = idle.find((r) => r.level === 'kind' && r.kind === 'warm')?.idle_brands ?? 0;

  return (
    <div className="space-y-5">
      <PageHeader title="SponsorOS Command Center"
        subtitle={<>Snapshot as of the end of {istDate(asOf)} (IST). Target plan in force: <b>{t.target_version}</b> (from {istDate(t.target_effective_at)}).
          {' '}{p.days_to_event > 0 ? <><b>{p.days_to_event} days</b> to the event (12 Apr 2025).</> : <>The event was on 12–13 Apr 2025.</>}</>}>
        <NewDealButton plus asOf={asOf} review={review} brands={deal.brands as never} campaigns={deal.campaigns as never} owners={deal.owners as never} tiers={deal.tiers as never} />
        <AskButton q="Why are we behind on partnerships?" label="Why are we behind?" />
        <Link href={withAsOf('/brief', asOf)} className="rounded-md bg-accent-strong px-3 py-1.5 text-xs font-semibold text-white">Monday brief →</Link>
      </PageHeader>

      <div data-tour="kpis" className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Cash first">
        <section className="rounded-xl border-2 border-accent bg-surface p-3" aria-label="North star">
          <div className="flex items-center justify-between gap-2"><div className="text-xs font-semibold uppercase tracking-wide text-accent">North star [S]</div><SimulatedBadge /></div>
          <div className="mt-0.5 text-sm font-medium">Verified cash received before the fest</div>
          <div className="num mt-1 text-3xl font-semibold tracking-tight" title="get_cash_position: verified receipts dated up to 12 Apr 2025 10:00 IST. How the numbers are made: /about#numbers"><Metric id="cash_received" asOf={asOf}>{lakh(c.received_before_event_inr)}</Metric><Sim /></div>
          <div className="mt-1 text-[11px] text-muted" data-testid="north-star-def">{CASH_DEFINITION}</div>
          <div className="mt-0.5 text-[11px] text-muted" data-testid="north-star-tds">of which TDS withheld: <b>{lakh(c.tds_withheld_inr)}</b> (verified receipts + TDS withheld - refunds)</div>
        </section>
        <Stat label="Forecast cash before the fest [A]" value={<span title="get_forecast: verified receipts + unpaid signed balance x p(paid on time) + open value x p(close in time) x p(paid on time)"><Metric id="forecast_cash" asOf={asOf}>{lakh(fc.projected_cash_before_event_inr)}</Metric></span>}
          sub={<>receipts + signed unpaid {lakh(fc.cash_due_before_event_inr)} [S] + open deals {lakh(fc.expected_new_cash_inr)} [A]</>} />
        <Stat label={`${METRICS.plan_pace.label} [S]`} tone={cashPlan?.ratio !== null && cashPlan?.ratio !== undefined && Number(cashPlan.ratio) < 1 ? 'warn' : undefined}
          value={<Metric id="plan_pace" asOf={asOf}>{cashPlan?.ratio === null || cashPlan?.ratio === undefined ? 'no data' : pct(cashPlan.ratio)}</Metric>}
          sub={<>{lakh(c.received_before_event_inr)} received vs {lakh(cashPlan?.plan_to_date_inr)} planned by now [A]. {METRICS.week_pace.label}: <Metric id="week_pace" asOf={asOf}>{pace7?.pace_pct === null || pace7?.pace_pct === undefined ? 'not applicable' : pct(pace7.pace_pct)}</Metric></>} />
        <Stat label="Unpaid invoiced value [S]" tone={Number(c.overdue_unpaid_inr) > 0 ? 'bad' : 'warn'} value={<>{lakh(c.invoiced_unpaid_inr)}<Sim /></>}
          sub={<>{lakh(c.overdue_unpaid_inr)} overdue · {c.invoices} invoices</>} />
      </div>
      <p className="-mt-2 text-[11px] text-muted">2026 plan comparison [A] (not a 2025 target): Base {lakh(Number(fc.plan_base_lakh) * 1e5)}, Stretch {lakh(Number(fc.plan_stretch_lakh) * 1e5)}; forecast is {Number(fc.gap_vs_base_inr) > 0 ? lakh(fc.gap_vs_base_inr) + ' short of' : lakh(-Number(fc.gap_vs_base_inr)) + ' ahead of'} Base. Payments are simulated [S].</p>

      <Suspense fallback={<Card title="Top actions this week"><p className="text-sm text-muted">Updating…</p></Card>}><TopActionsLoader asOf={asOf} review={review} ownerId={ownerId} myDeals={myDeals} /></Suspense>

      {!ownerId && <Suspense fallback={<Card title="Rule-based actions"><p className="text-sm text-muted">Updating…</p></Card>}><RuleActionsLoader asOf={asOf} /></Suspense>}

      {ownerId ? (
        <>
          <div data-tour="todos"><MyTodos name={myName} tasks={data.tasks} suggestions={data.suggestions} progress={data.progress[0]} asOf={asOf} review={review} /></div>
          <MyWork name={myName} deals={myDeals} asOf={asOf} />
        </>
      ) : <TeamTable rows={team} asOf={asOf} completion={data.completion} plan={{ actual: Number(t.partnerships_actual), goal: Number(t.partnerships_goal) }} />}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3" aria-label="Deal counts (secondary)">
        <Stat label="Confirmed partnerships vs target" value={<><Metric id="deals_signed" asOf={asOf}>{t.partnerships_actual}</Metric> <span className="text-base font-normal text-muted">/ <Metric id="deals_target" asOf={asOf}>{t.partnerships_goal}</Metric></span></>}
          tone={Number(t.partnerships_gap) > 0 ? 'bad' : 'good'}
          sub={Number(t.partnerships_gap) > 0 ? `${t.partnerships_gap} short of target` : 'Target met'} />
        <Stat label="Qualified brands vs target" value={<><Metric id="qualified" asOf={asOf}>{t.qualified_actual}</Metric> <span className="text-base font-normal text-muted">/ {t.qualified_goal}</span></>}
          tone={Number(t.qualified_gap) > 0 ? 'bad' : 'good'}
          sub={<><Link href={withAsOf('/populations#no_deal', asOf)} className="font-semibold text-accent">{idleTotal} without a deal ({idleWarm} warm)</Link> · <Link href={withAsOf('/populations#qualified', asOf)} className="text-accent">see the {t.qualified_actual}</Link></>} />
        <Stat label="Confirmed value (reported, not cash)" value={lakh(f.confirmed_value_inr)}
          sub={`Cash ${lakh(f.confirmed_cash_inr)} · In-kind ${lakh(f.confirmed_in_kind_inr)}`} />
      </div>

      {au?.has_data && !au.event_held && (
        <Card title="Audience"><p className="text-sm text-muted">Starts on event day (12 Apr 2025). Target: {n(au.visitor_goal)} unique external visitors; {n(au.registered)} registered so far.</p></Card>
      )}

      {au?.has_data && au.event_held && (
        <Card title="Audience (attendee dataset)" subtitle="Rules: check-ins deduplicated on event_id; external people only; a visit counts only when the result is admitted AND verification is verified.">
          <div className="grid grid-cols-2 gap-3 text-center sm:grid-cols-5">
            <div><div className="num text-2xl font-semibold">{n(au.unique_visitors)}</div><div className="text-xs text-muted">unique visitors vs {n(au.visitor_goal)} target</div></div>
            <div><div className="num text-2xl font-semibold">{n(au.visitor_days)}</div><div className="text-xs text-muted">visitor-days</div></div>
            <div><div className="num text-2xl font-semibold">{n(au.day1_visitors)}</div><div className="text-xs text-muted">on 12 Apr</div></div>
            <div><div className="num text-2xl font-semibold">{n(au.day2_visitors)}</div><div className="text-xs text-muted">on 13 Apr</div></div>
            <div><div className="num text-2xl font-semibold">{n(au.registered)}</div><div className="text-xs text-muted">registered (external)</div></div>
          </div>
          <p className="mt-2 text-[11px] text-muted">Visitor target from the {au.target_version ?? 'attendee'} ({n(au.visitor_goal)} unique external visitors). Use it when telling sponsors about reach; it is attendee data [D], not a sponsor result.</p>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Pace vs target" subtitle="Benchmark: the finished 2025 season's confirmation curve, scaled to the 28-deal target (× 28/25). It was not known on this date." right={<Flag flag={p.flag} />}>
          <div className="grid grid-cols-3 gap-3 text-center">
            <div><div className="num text-2xl font-semibold">{p.confirmed}</div><div className="text-xs text-muted">confirmed now</div></div>
            <div><div className="num text-2xl font-semibold">{Number(p.pace_needed).toFixed(1)}</div><div className="text-xs text-muted">needed by now</div></div>
            <div><div className="num text-2xl font-semibold">{pct(p.pace_ratio)}</div><div className="text-xs text-muted">of pace</div></div>
          </div>
          <div className="mt-3 text-xs text-muted">Milestones: <b className="text-ink">{Math.round(p.pace_t45)} by T-45</b> (26 Feb) and <b className="text-ink">{Math.round(p.pace_t30)} by T-30</b> (13 Mar).
            2 weeks ahead of pace = scale; under 100% = change; under 80% at T-30 = stop the stretch (rules table, deck slide 3). {review ? '' : p.action}</div>
        </Card>

        <Card title="Forecast to event day" subtitle="One engine (also used by Pipeline, Replay, top actions and the analyst): p(close) = (wins + 5 × 0.60) ÷ (closed + 5) per channel and stage, × a time factor (share of past wins at that stage confirmed within the days left). New in-app deals use 0.50 [A]. Cash × P(payment lands before the event); in-kind never counts as cash.">
          <div className="grid grid-cols-3 gap-3 text-center">
            <div><div className="num text-2xl font-semibold">{Number(fc.projected_confirmed).toFixed(1)}</div><div className="text-xs text-muted">projected deals vs {fc.target} target (coverage {pct(fc.coverage)})</div></div>
            <div><div className="num text-2xl font-semibold">{lakh(fc.projected_value_inr)}</div><div className="text-xs text-muted">projected value (reported)</div></div>
            <div><div className="num text-2xl font-semibold">{lakh(fc.projected_cash_before_event_inr)}<Sim /></div><div className="text-xs text-muted">projected cash before event</div></div>
          </div>
          <table className="data mt-3">
            <thead><tr><th>Stage</th><th>Channel</th><th className="r">Open</th><th className="r">Modelled p</th><th className="r">Expected deals</th><th className="r">Expected value</th></tr></thead>
            <tbody>
              {stages.map((s) => (
                <tr key={s.stage + s.kind} title={s.rate_basis}><td>{label(s.stage)}</td><td>{s.kind}</td><td className="r">{s.open_opportunities}</td><td className="r">{pct(s.close_rate)}</td>
                  <td className="r">{Number(s.expected_deals).toFixed(1)}</td><td className="r">{lakh(s.expected_value_inr)}</td></tr>
              ))}
            </tbody>
          </table>
          <details className="mt-2 text-[11px] text-muted"><summary className="cursor-pointer">Raw history (not the forecast)</summary>
            {stages.filter((x) => x.kind !== 'new').map((x) => <div key={'raw' + x.stage + x.kind}>{x.kind} {label(x.stage)}: raw {x.raw_rate === null ? 'no closed deals' : pct(x.raw_rate)} · modelled {pct(x.close_rate)} ({x.rate_basis})</div>)}
          </details>
          <p className="mt-2 text-[11px] text-muted">
            Coverage = (signed {fc.confirmed} + weighted pipeline {Number(fc.weighted_pipeline_deals).toFixed(1)}) / target {fc.target}.
            Plan page (2026 model, cash before fest): low {lakh(Number(fc.plan_low_lakh) * 1e5)} · base {lakh(Number(fc.plan_base_lakh) * 1e5)} · stretch {lakh(Number(fc.plan_stretch_lakh) * 1e5)}.
            {fc.new_deals_can_pay_before_event ? ' New deals confirmed now still fall due before the event.' : ' Deals confirmed from now on fall due after the event under the current payment terms.'}
            {' '}Only deals closed before this date feed the rates (hover a row for the formula). Only new deals and stage changes move this forecast; tasks never do.
          </p>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <Card title="Funnel" subtitle="Each step is its own population; they are not subsets of one another.">
          <FunnelBars steps={[
            { label: 'Prospects (brands)', value: Number(f.prospects), detail: 'Distinct brands with a root touch: outreach sent, introduction received or web inbound' },
            { label: 'Conversations (brands)', value: Number(f.positive_reply_brands), detail: 'Distinct brands with at least one positive reply (a real conversation)' },
            { label: 'Qualified (brands)', value: Number(f.qualified_brands), detail: 'Brands whose latest qualification version is qualified on this date' },
            { label: 'Proposals (deals)', value: Number(f.proposals), detail: 'Deals that ever reached proposal_sent by this date' },
            { label: 'Signed (deals)', value: Number(f.confirmed), detail: 'Deals whose latest stage is partner_confirmed' },
            { label: 'Cash collected (deals)', value: Number(c.paid_before_event_invoices), detail: 'Cash deals whose simulated invoice was received before the event start (12 Apr 2025, 10:00 IST)' },
          ]} />
          <div className="mt-4 grid grid-cols-2 gap-2 text-xs text-muted sm:grid-cols-5">
            <div>Replied brands <b className="num block text-sm text-ink">{n(f.replied_brands)}</b></div>
            <div>Positive replies <b className="num block text-sm text-ink">{n(f.positive_reply_brands)}</b></div>
            <div>Meetings held <b className="num block text-sm text-ink">{n(f.meeting_held_brands)}</b></div>
            <div>Opportunities <b className="num block text-sm text-ink">{n(f.opportunities)}</b></div>
            <div>Open pipeline <b className="num block text-sm text-ink">{lakh(f.open_pipeline_inr)}</b></div>
          </div>
        </Card>

        <Card title="Cash position" right={<SimulatedBadge />}
          subtitle={`Simulated: invoice on confirmation, due ${c.payment_terms_days} days later, received on the due date. Confirmed value is reported, not proof of bank receipt.`}>
          <div className="mb-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-surface-2 p-2"><div className="num text-lg font-semibold">{lakh(c.signed_cash_inr)}</div><div className="text-[11px] text-muted">contracted (signed cash) [D]</div></div>
            <div className="rounded-lg bg-surface-2 p-2"><div className="num text-lg font-semibold">{lakh(c.due_before_event_inr)}<Sim /></div><div className="text-[11px] text-muted">scheduled: due before the event [S]</div></div>
            <div className="rounded-lg border-2 border-accent p-2"><div className="num text-lg font-semibold">{lakh(c.received_before_event_inr)}<Sim /></div><div className="text-[11px] text-muted">collected before the event [S]</div></div>
          </div>
          <table className="data">
            <thead><tr><th></th><th className="r">Due (scheduled)</th><th className="r">Received</th></tr></thead>
            <tbody>
              <tr><td>Before the event (12 Apr 10:00)</td><td className="r">{inr(c.due_before_event_inr)}<Sim /></td><td className="r font-semibold">{inr(c.received_before_event_inr)}<Sim /></td></tr>
              <tr><td>Before T-7 (5 Apr 10:00)</td><td className="r">{inr(c.due_before_t7_inr)}<Sim /></td><td className="r">{inr(c.received_before_t7_inr)}<Sim /></td></tr>
            </tbody>
          </table>
          <table className="data mt-2">
            <tbody>
              <tr><td>Signed cash (confirmed cash deals)</td><td className="r">{inr(c.signed_cash_inr)}</td></tr>
              <tr><td>Invoiced ({c.invoices} invoices)</td><td className="r">{inr(c.invoiced_inr)}<Sim /></td></tr>
              <tr><td>Invoiced but unpaid</td><td className="r">{inr(c.invoiced_unpaid_inr)}<Sim /></td></tr>
              <tr><td>Plan: signed cash × {c.prefest_collection_rate} collected before the fest [G] <span className="text-[11px] text-muted">(GHC 2025 records: 70% of cash arrived before the event)</span></td><td className="r">{inr(c.planned_prefest_collection_inr)}</td></tr>
              <tr><td>{METRICS.signed_goal.label}</td><td className="r font-semibold"><Metric id="signed_goal" asOf={asOf}>{pct(c.collected_vs_plan)}</Metric><Sim /></td></tr>
              <tr><td>In-kind (never counts as cash)</td><td className="r text-muted">{inr(c.signed_in_kind_inr)}</td></tr>
            </tbody>
          </table>
        </Card>
      </div>

      <Card tour="flags-table" title="Decision flags" subtitle={review ? 'Review mode: results only, no recommendations.' : '2025 backtest: the 2026 rules (deck slide 3, one rules table) evaluated on this 2025 snapshot. Every threshold is editable.'}
        right={<Link href={withAsOf('/initiatives#thresholds', asOf)} className="text-xs font-semibold text-accent">Edit thresholds →</Link>}>
        <TableWrap>
          <table className="data">
            <thead><tr><th>Bet</th><th>Signal</th><th>Measured</th><th>Need</th><th>Rule</th><th>Flag</th><th>Action</th><th></th></tr></thead>
            <tbody>
              {flags.map((r) => (
                <tr key={r.key}>
                  <td className="whitespace-nowrap font-medium">{r.bet}</td><td>{r.rule}</td>
                  <td className="num max-w-[24rem]">{r.metric}</td><td className="whitespace-nowrap">{r.need}</td>
                  <td className="text-xs text-muted">{r.threshold}</td>
                  <td>{['pace', 'cash_plan'].includes(r.key) ? <Flag flag={r.flag} /> : <BacktestFlag flag={r.flag} signal={r.metric} />}</td><td>{r.action}</td>
                  <td>{['stop', 'escalate', 'change'].includes(r.flag) && !review && (
                    <Link data-flag-open={r.key} href={withAsOf(`${FLAG_PAGE[r.key] ?? '/initiatives'}${(FLAG_PAGE[r.key] ?? '').includes('?') ? '&' : '?'}flag=${r.key}`, asOf)} className="whitespace-nowrap text-xs font-semibold text-accent">Open →</Link>
                  )}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        <div className="mt-3"><Note>Payment-terms and cash-plan figures use simulated payments [S]. Activation links record an association with attendee campaigns, not causal uplift.</Note></div>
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
            <thead><tr><th>Source</th><th className="r">Prospects</th><th className="r">Conversations (positive replies)</th><th className="r">Qualified</th>
              <th className="r">Deals</th><th className="r">Confirmed</th><th className="r">Deal → confirmed</th><th className="r">Confirmed value</th><th className="r">Open pipeline</th></tr></thead>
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

// These two are the slowest queries on the page, so they stream in after the cash cards, with an "Updating…" placeholder.
async function TopActionsLoader({ asOf, review, ownerId, myDeals }: { asOf: string; review: boolean; ownerId: string | null; myDeals: R[] }) {
  let rows: R[] = [];
  try { rows = await rpc<R>('get_top_actions', { as_of: asOf, p_owner_id: ownerId }); } catch { rows = []; }
  return <TopActions rows={rows} asOf={asOf} review={review} ownerId={ownerId} myDeals={myDeals} />;
}
async function RuleActionsLoader({ asOf }: { asOf: string }) {
  let rows: R[] = [];
  try { rows = await rpc<R>('get_rule_actions', { as_of: asOf }); } catch { rows = []; }
  return <RuleActions rows={rows as never} />;
}

// Top 3 actions for the selected date and role (from get_monday_brief). One click opens the place to act; Create task shows a draft first.
function TopActions({ rows, asOf, review, ownerId, myDeals }: { rows: R[]; asOf: string; review: boolean; ownerId: string | null; myDeals: R[] }) {
  if (review) return <Note tone="warn">Review mode: results only, so no actions are suggested for this date.</Note>;
  const actions = rows.slice(0, 3);
  const own = ownerId && actions.length === 0 ? [...myDeals].sort((a, b) => Number(b.is_red) - Number(a.is_red) || Number(b.at_risk_t30) - Number(a.at_risk_t30)).slice(0, 3) : [];
  return (
    <Card tour="top-actions" title={ownerId ? 'Your top 3 actions' : 'Top 3 actions this week'}
      subtitle="Ranked by the cash each could unlock per hour (forecast engine; hours from the GHC effort model [G]); ties go to the nearer deadline. Create task shows a draft first.">
      {actions.length === 0 && own.length === 0 ? <p className="text-sm text-muted">No open actions on this date. Check the deadlines page or move to next week.</p> : (
        <ol className="divide-y divide-line">
          {actions.map((a) => (
            <li key={a.rank} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <div>
                <b>{a.rank}. {a.title}</b> <span className="text-xs text-muted">· owner {a.owner_name ?? 'unassigned'}</span>
                <div className="text-xs text-muted">{a.detail}</div>
                <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs">
                  <span title="forecast engine: p(close by the event) × cash value × P(payment before the event)">Could unlock: <b>{a.expected_cash_inr === null ? 'unknown' : inr(a.expected_cash_inr)}</b> {a.expected_cash_inr !== null && '[A]'}</span>
                  <span title="GHC effort model: new deal p × 15.5 h + (1 − p) × 7.5 h; stale deal one 2.5 h meeting; payment chase 1 h">Hours: <b>{a.hours}</b> [G]</span>
                  <span>Urgency: <b>{a.days_to_deadline} days</b> to {a.next_deadline}</span>
                  {Array.isArray(a.linked) && a.linked.length > 0 && <span className="text-muted" title={a.linked.join(', ')}>Linked: {a.linked.slice(0, 4).join(', ')}{a.linked.length > 4 ? ` +${a.linked.length - 4}` : ''}</span>}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Link href={withAsOf(a.link ?? '/pipeline', asOf)} className="text-xs font-semibold text-accent underline">Open →</Link>
                <TaskDraftButton small label="Create task" tasks={[{ title: a.title, description: a.detail, owner_id: a.owner_id, owner_name: a.owner_name, initiative_id: a.initiative_id, due_date: a.due_date }]} />
              </div>
            </li>
          ))}
          {own.map((d, i) => (
            <li key={d.opportunity_id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <div><b>{i + 1}. {d.is_red ? 'Red' : 'At risk'}: {d.opportunity_name}</b><div className="text-xs text-muted">{d.reasons ?? 'Close, advance or drop before T-30.'}</div></div>
              <Link href={withAsOf('/deadlines', asOf)} className="text-xs font-semibold text-accent underline">Open →</Link>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
