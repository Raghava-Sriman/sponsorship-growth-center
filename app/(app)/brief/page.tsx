import { rpc, rpcOne } from '@/lib/server/db';
import { Metric } from '@/components/Metric';
import { tasksFor } from '@/lib/actions';
import { METRICS, type MetricId } from '@/lib/metrics';
import { parseAsOf, istDate, isReviewMode, lakh, pct } from '@/lib/format';
import { Card, ErrorBox, Flag, Note, PageHeader } from '@/components/ui';
import { TaskDraftButton } from '@/components/pipeline';
import PrintButton from '@/components/PrintButton';

// "Bet 2 7-day rule: Proposal sent…" reads as "Proposal sent…"; the full name stays in the tooltip.
const plain = (title: string) => title.replace(/^[^:]*(rule|target): /i, '');
// The same sentences without source tags or planning shorthand.
const words = (text: unknown) => String(text ?? '').replace(/ \[[DAGS]\]/g, '').replace(/T-(\d+)/g, '$1 days before the fest').replace(/2025 curve x \d+\/\d+/g, "from last season's curve");

export const dynamic = 'force-dynamic';
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export default async function Brief({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const asOf = parseAsOf((await searchParams).asof);
  const review = isReviewMode(asOf);
  let rows: R[];
  let head: [MetricId, string | number][];
  let ownersOf = new Map<string, unknown>();
  try {
    const [brief, ranked, t, cash, plan] = await Promise.all([rpc<R>('get_monday_brief', { as_of: asOf }), rpc<R>('get_top_actions', { as_of: asOf }), rpcOne<R>('get_targets', { as_of: asOf }),
      rpcOne<R>('get_cash_position', { as_of: asOf }), rpcOne<R>('get_cash_plan', { as_of: asOf })]);
    rows = brief;
    ownersOf = new Map(ranked.map((r) => [r.title, r.owners]));
    head = [['deals_signed', t?.partnerships_actual], ['deals_target', t?.partnerships_goal], ['qualified', t?.qualified_actual],
      ['cash_received', lakh(cash?.received_before_event_inr)], ['plan_pace', plan?.ratio === null || plan?.ratio === undefined ? 'no data' : pct(plan.ratio)]];
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  const pace = rows.find((r) => r.section === 'pace');
  const flags = rows.filter((r) => r.section === 'flag');
  const overdue = rows.filter((r) => r.section === 'overdue');
  const actions = rows.filter((r) => r.section === 'action');
  return (
    <div className="mx-auto max-w-3xl space-y-6 print:space-y-3">
      <PageHeader title={`Monday brief: week of ${istDate(asOf)}`} subtitle="One page for the Monday meeting: where the team stands, what is wrong, and who does what."><PrintButton /></PageHeader>
      <dl className="flex flex-wrap gap-x-8 gap-y-2 border-y border-line py-3">
        {head.map(([id, v]) => <div key={id}><dt className="text-xs text-muted">{METRICS[id].label}</dt><dd className="num text-lg font-semibold"><Metric id={id} asOf={asOf}>{v}</Metric></dd></div>)}
      </dl>
      {pace && (
        <Card title={pace.title} right={pace.flag ? <Flag flag={pace.flag} /> : undefined}>
          <p className="text-sm">{words(pace.detail)}</p>
        </Card>
      )}
      <Card title={`Red and amber flags (${flags.length})`}>
        {flags.length === 0 ? <p className="text-sm text-muted">No red or amber flags.</p> : (
          <ul className="space-y-2">
            {flags.map((f) => (
              <li key={f.ord} className="flex gap-2 text-sm"><Flag flag={f.flag} /><span><b title={f.title}>{words(plain(String(f.title)))}.</b> {words(f.detail)}</span></li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Overdue tasks by owner">
        {overdue.length === 0 ? <p className="text-sm text-muted">No overdue tasks.</p> : (
          <ul className="space-y-1 text-sm">{overdue.map((o) => <li key={o.ord}><b>{o.title}</b> <span className="text-muted">{o.detail}</span></li>)}</ul>
        )}
      </Card>
      <Card title="Recommended actions" subtitle={review ? undefined : 'Each one becomes a task after you confirm.'}>
        {review ? <Note tone="warn">Review mode: the event is over, so the brief reports results only.</Note> : actions.length === 0 ? <p className="text-sm text-muted">No actions recommended.</p> : (
          <ol className="space-y-3">
            {actions.map((a, i) => (
              <li key={a.ord} className="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-3">
                <div className="text-sm"><b>{i + 1}. {a.title}</b><div className="text-xs text-muted">{words(a.detail)} · owner <b>{a.owner_name ?? 'unassigned'}</b> · due {istDate(a.due_date)}</div></div>
                <TaskDraftButton small label="Turn into task" tasks={tasksFor({ ...a, owners: ownersOf.get(a.title) })} />
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}
