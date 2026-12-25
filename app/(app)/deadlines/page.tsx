import { rpc } from '@/lib/server/db';
import { getRole } from '@/lib/server/role';
import { parseAsOf, inr, istDate, label, isReviewMode, withAsOf } from '@/lib/format';
import { addDays } from '@/lib/dates';
import Link from 'next/link';
import { Card, ErrorBox, Flag, Note, PageHeader, Pill, SimulatedBadge } from '@/components/ui';
import { TaskDraftButton } from '@/components/pipeline';

export const dynamic = 'force-dynamic';
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const DAY = 86400000;
const t = (d: string) => new Date(d + 'T00:00:00+05:30').getTime();

export default async function Deadlines({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const asOf = parseAsOf((await searchParams).asof);
  const review = isReviewMode(asOf);
  const { role, ownerId } = await getRole();
  let rows: R[];
  let strat: R | undefined;
  try {
    rows = await rpc<R>('get_deadlines', { as_of: asOf });
    strat = (await rpc<R>('get_deadline_strategy', { as_of: asOf }))[0];
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  if (ownerId) rows = rows.filter((r) => r.owner_id === ownerId);
  const first = rows[0];
  const ev = first?.event_date ?? '2025-04-12';
  const marks = first ? [
    { d: first.t40_date as string, l: 'T-40 last proposal' }, { d: first.t35_date as string, l: 'T-35 sign-by' }, { d: first.t30_date as string, l: 'T-30 MoU lock' },
    { d: first.t7_date as string, l: 'T-7 cash chase' }, { d: ev as string, l: 'Event' },
  ] : [];
  const start = Math.min(t('2025-01-15'), ...rows.map((r) => t(r.created_date)));
  const end = t(ev) + 2 * DAY;
  const x = (d: string) => `${Math.max(0, Math.min(100, ((t(d) - start) / (end - start)) * 100)).toFixed(2)}%`;
  const reds = rows.filter((r) => r.is_red);
  const task = (r: R) => ({
    title: r.red_t7 ? `Chase payment: ${r.brand_name}` : r.red_t40 ? `Send proposal now: ${r.opportunity_name}` : `Close or drop: ${r.opportunity_name}`,
    description: `Deadline alert on ${asOf}: ${r.reasons}`, owner_id: r.owner_id, owner_name: r.owner_name,
    related_opportunity_id: r.opportunity_id, related_brand_id: r.brand_id, due_date: addDays(asOf, 2),
  });

  return (
    <div className="space-y-5">
      <PageHeader title="Deadlines"
        subtitle={<>One bar per open deal (and confirmed cash deals not yet paid), from creation to the event, as of {istDate(asOf)}.
          Red: still before proposal at T-40, not signed by T-35 (payment terms sign-by), not confirmed at T-30, or cash unpaid at T-7.{role === 'owner' && <> Showing <b>your deals only</b> (demo role).</>}</>}>
        <SimulatedBadge />
      </PageHeader>
      {review && <Note tone="warn">Review mode: the event is over. Bars show where each deal stood; no tasks are suggested.</Note>}
      {!ownerId && strat && strat.flag !== 'insufficient data' && (
        <Card title="Strategy flag: how many deals are red" right={<Flag flag={strat.flag} />}
          subtitle={`${strat.red_deals} of ${strat.open_deals} open deals are red (${Math.round(Number(strat.red_share ?? 0) * 100)}%): ${strat.red_t40} past T-40 without a proposal, ${strat.red_t35} unsigned at T-35, ${strat.red_t30} unconfirmed at T-30, ${strat.red_t7} unpaid at T-7 (simulated). Change at 30% red, stop at 50% (3+ deals).`}>
          {strat.action ? (
            <p className="text-sm">{strat.action}{' '}
              <Link href={`${withAsOf('/initiatives', asOf)}#${strat.initiative_id}`} className="font-semibold text-accent underline">Open {strat.initiative_name ?? 'the whole-target row'} to change or stop it →</Link></p>
          ) : <p className="text-sm text-muted">{review ? 'Review mode: no recommendations.' : 'Red deals are within the limit: handle them one by one with the alerts below.'}</p>}
        </Card>
      )}

      <Card title={`Timeline (${rows.length} deals, ${reds.length} red)`} subtitle="Hover a bar for details. The dashed line is the as-of date. Cash status uses simulated payments.">
        {rows.length === 0 ? <p className="text-sm text-muted">No open deals on this date.</p> : (
          <div className="overflow-x-auto">
            <div className="sm:min-w-[640px]">
              {/* A phone has no room for date labels over the bars: list them instead. */}
              <p className="mb-2 text-[11px] text-muted sm:hidden">Lines on each bar, left to right: {marks.map((m) => `${m.l} ${istDate(m.d).slice(0, 6)}`).join(' · ')}.</p>
              <div className="grid grid-cols-1 gap-x-3 sm:grid-cols-[14rem_1fr]">
                <div className="hidden sm:block" />
                <div className="relative hidden h-9 text-[10px] text-muted sm:block">
                  {marks.map((m) => (
                    <span key={m.l} className={`absolute -translate-x-1/2 whitespace-nowrap ${m.l.startsWith('T-35') ? 'top-4' : 'top-0'}`} style={{ left: x(m.d) }}>{m.l} {istDate(m.d).slice(0, 6)}</span>
                  ))}
                </div>
                {rows.map((r) => (
                  <div key={r.opportunity_id} className="contents">
                    <div className="min-w-0 pt-2 text-xs sm:truncate sm:py-1" title={`${r.opportunity_name} · ${r.owner_name}`}>
                      <span className={r.is_red ? 'font-semibold text-bad' : ''}>{r.is_red ? '● ' : r.at_risk_t30 ? '◐ ' : ''}{r.brand_name}</span>
                      <span className="text-muted"> · {label(r.stage)} · {r.owner_name}</span>
                    </div>
                    <div className="relative h-6 border-b border-line/50">
                      {marks.map((m) => <span key={m.l} aria-hidden className="absolute inset-y-0 w-px bg-line" style={{ left: x(m.d) }} />)}
                      <span aria-hidden className="absolute inset-y-0 border-l border-dashed border-ink/60" style={{ left: x(asOf) }} />
                      <span title={`${r.opportunity_name}\n${label(r.stage)} · ${inr(r.value_inr)} · ${r.owner_name}\nCreated ${istDate(r.created_date)}${r.due_date ? ` · payment due ${istDate(r.due_date)} (simulated)` : ''}\n${r.reasons ?? (r.at_risk_t30 ? 'At risk of missing T-30' : 'On track')}`}
                        className={`absolute top-1.5 h-3 rounded-sm ${r.is_red ? 'bg-bad' : r.at_risk_t30 ? 'bg-warn' : r.stage === 'partner_confirmed' ? 'bg-good' : 'bg-accent'}`}
                        style={{ left: x(r.created_date), width: `calc(${x(ev)} - ${x(r.created_date)})` }} />
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-4 text-[11px] text-muted">
                <span><span className="mr-1 inline-block h-2 w-4 rounded-sm bg-bad align-middle" />● red: a deadline missed</span>
                <span><span className="mr-1 inline-block h-2 w-4 rounded-sm bg-warn align-middle" />◐ at risk of missing T-30</span>
                <span><span className="mr-1 inline-block h-2 w-4 rounded-sm bg-accent align-middle" />open, on track</span>
                <span><span className="mr-1 inline-block h-2 w-4 rounded-sm bg-good align-middle" />confirmed, awaiting payment</span>
              </div>
            </div>
          </div>
        )}
      </Card>

      <Card tour="deadline-alerts" title={`Alerts (${reds.length})`} subtitle="Each red deal with its reason. Create task shows a draft first; nothing is saved until you confirm."
        right={!review && reds.length > 0 ? <TaskDraftButton label={`Create ${reds.length} tasks`} tasks={reds.map(task)} /> : undefined}>
        {reds.length === 0 ? <p className="text-sm text-muted">No red deadlines on this date.</p> : (
          <ul className="divide-y divide-line">
            {reds.map((r) => (
              <li key={r.opportunity_id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <div>
                  <b>{r.opportunity_name}</b> <span className="text-muted">({r.opportunity_id}) · {r.owner_name} · {label(r.stage)} · {inr(r.value_inr)}</span>
                  <div className="text-xs text-bad">{r.reasons}</div>
                </div>
                {!review && <TaskDraftButton small label="Create task" tasks={[task(r)]} />}
                {r.red_t7 && <Pill tone="warn">simulated payment</Pill>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
