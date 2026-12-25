import Link from 'next/link';
import { Suspense } from 'react';
import { rpc, rpcOne } from '@/lib/server/db';
import { parseAsOf, lakh, istDate, withAsOf, isReviewMode, CASH_DEFINITION } from '@/lib/format';
import { Metric } from '@/components/Metric';
import { METRICS } from '@/lib/metrics';
import { Card, ErrorBox, Sim } from '@/components/ui';
import { TopActionsLoader } from '@/components/TopActions';
import { ForecastChart } from '@/components/ForecastChart';
import { getRole } from '@/lib/server/role';
import { TourButton } from '@/components/Tour';

export const dynamic = 'force-dynamic';

type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const EVENT_DATE = '2025-04-12';

// The home page answers three things and nothing else: are we on track, what to do first, and where it ends up if nothing changes.
export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const asOf = parseAsOf((await searchParams).asof);
  const review = isReviewMode(asOf);
  const { ownerId } = await getRole();
  let data;
  try {
    const [targets, cash, forecast, trend, deadlines] = await Promise.all([
      rpcOne<R>('get_targets', { as_of: asOf }),
      rpcOne<R>('get_cash_position', { as_of: asOf }),
      rpcOne<R>('get_forecast', { as_of: asOf }),
      rpc<R>('get_target_trend', { p_to: asOf, step_days: 7 }),
      ownerId ? rpc<R>('get_deadlines', { as_of: asOf }) : Promise.resolve([] as R[]),
    ]);
    data = { targets, cash, forecast, trend, deadlines };
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  const { targets: t, cash: c, forecast: fc, trend, deadlines } = data;
  if (!t || !c || !fc) return <ErrorBox error="No data for this date (records start 15 Jan 2025)" />;
  const signed = Number(t.partnerships_actual), goal = Number(t.partnerships_goal);
  const projected = Number(fc.projected_confirmed);
  const daysLeft = Math.max(0, Math.round((Date.parse(EVENT_DATE) - Date.parse(asOf)) / 86_400_000));
  const status = review
    ? `The fest is over: ${signed} of ${goal} sponsor deals were signed.`
    : projected >= goal
      ? `On course: the forecast reaches ${projected.toFixed(1)} deals against a target of ${goal}.`
      : `Short of target: ${signed} of ${goal} sponsor deals are signed, and at this rate the fest ends with about ${Math.round(projected)}.`;
  const myDeals = ownerId ? deadlines.filter((r) => r.owner_id === ownerId && r.stage !== 'partner_confirmed') : [];

  return (
    <div className="mx-auto max-w-4xl space-y-7">
      <section aria-label="What this is" className="border-b border-line pb-4">
        <p className="max-w-2xl text-sm">A college fest has to sign sponsors and collect their money before a fixed date. SponsorOS shows the team whether they are on track and what to do first this week.</p>
        <p className="mt-1 text-xs text-muted">Demonstration on synthetic data for CampusFest 2025; payments are simulated.</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <a href="#decision" className="rounded-md bg-accent-strong px-3 py-1.5 text-sm font-semibold text-white">See this week&rsquo;s decision</a>
          <TourButton />
        </div>
      </section>

      <div data-tour="status">
        <p className="text-xs text-muted">As of {istDate(asOf)}</p>
        <h1 className="mt-1 text-2xl font-semibold leading-snug tracking-tight">{status}</h1>
        <dl className="mt-4 grid grid-cols-3 gap-4 border-y border-line py-3" data-tour="kpis">
          <div>
            <dt className="text-xs text-muted">{METRICS.deals_signed.label}</dt>
            <dd className="num text-3xl font-semibold tracking-tight"><Metric id="deals_signed" asOf={asOf}>{signed}</Metric> <span className="text-base font-normal text-muted">of <Metric id="deals_target" asOf={asOf}>{goal}</Metric></span></dd>
          </div>
          <div>
            <dt className="text-xs text-muted" title={CASH_DEFINITION}>Cash received</dt>
            <dd className="num text-3xl font-semibold tracking-tight"><Metric id="cash_received" asOf={asOf}>{lakh(c.received_before_event_inr)}</Metric><Sim /></dd>
          </div>
          <div>
            <dt className="text-xs text-muted">{METRICS.days_left.label}</dt>
            <dd className="num text-3xl font-semibold tracking-tight"><Metric id="days_left" asOf={asOf}>{daysLeft}</Metric></dd>
          </div>
        </dl>
      </div>

      <Suspense fallback={<Card title="Top actions this week"><p className="text-sm text-muted" role="status">Loading the actions…</p></Card>}>
        <TopActionsLoader asOf={asOf} review={review} ownerId={ownerId} myDeals={myDeals} />
      </Suspense>

      <Card tour="forecast" title="Where this ends if nothing changes">
        <ForecastChart points={trend.map((r) => ({ date: String(r.as_of_date), actual: Number(r.partnerships_actual) }))} asOf={asOf} eventDate={EVENT_DATE} forecast={projected} target={goal} />
        <p className="mt-3 text-sm">Forecast cash in before the fest: <b className="num"><Metric id="forecast_cash" asOf={asOf}>{lakh(fc.projected_cash_before_event_inr)}</Metric></b><Sim />
          {' '}· <Link href={withAsOf('/forecast', asOf)} className="font-semibold text-accent">How the forecast works →</Link></p>
      </Card>

      <p className="text-sm text-muted">
        More: <Link href={withAsOf('/details', asOf)} className="font-semibold text-accent">the full picture</Link> (flags, funnel, cash, team)
        {' '}· <Link href={withAsOf('/pipeline', asOf)} className="text-accent">every deal</Link> · <Link href={withAsOf('/tasks', asOf)} className="text-accent">tasks</Link>
      </p>
    </div>
  );
}
