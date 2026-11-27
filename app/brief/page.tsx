import { rpc } from '@/lib/server/db';
import { parseAsOf, istDate, isReviewMode } from '@/lib/format';
import { Card, ErrorBox, Flag, Note, PageHeader } from '@/components/ui';
import { TaskDraftButton } from '@/components/pipeline';

export const dynamic = 'force-dynamic';
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export default async function Brief({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const asOf = parseAsOf((await searchParams).asof);
  const review = isReviewMode(asOf);
  let rows: R[];
  try {
    rows = await rpc<R>('get_monday_brief', { as_of: asOf });
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  const pace = rows.find((r) => r.section === 'pace');
  const flags = rows.filter((r) => r.section === 'flag');
  const overdue = rows.filter((r) => r.section === 'overdue');
  const actions = rows.filter((r) => r.section === 'action');
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader title={`Monday brief: week of ${istDate(asOf)}`} subtitle="Written from the SQL functions for the selected date. The chatbot command “Write the Monday brief” uses the same data." />
      {pace && (
        <Card title={pace.title} right={pace.flag ? <Flag flag={pace.flag} /> : undefined}>
          <p className="text-sm">{pace.detail}</p>
        </Card>
      )}
      <Card title={`Red and amber flags (${flags.length})`}>
        {flags.length === 0 ? <p className="text-sm text-muted">No red or amber flags.</p> : (
          <ul className="space-y-2">
            {flags.map((f) => (
              <li key={f.ord} className="flex gap-2 text-sm"><Flag flag={f.flag} /><span><b>{f.title}.</b> {f.detail}</span></li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Overdue tasks by owner">
        {overdue.length === 0 ? <p className="text-sm text-muted">No overdue tasks.</p> : (
          <ul className="space-y-1 text-sm">{overdue.map((o) => <li key={o.ord}><b>{o.title}</b> <span className="text-muted">{o.detail}</span></li>)}</ul>
        )}
      </Card>
      <Card title="Three recommended actions" subtitle={review ? undefined : 'Each one becomes a task after you confirm.'}>
        {review ? <Note tone="warn">Review mode: the event is over, so the brief reports results only.</Note> : actions.length === 0 ? <p className="text-sm text-muted">No actions recommended.</p> : (
          <ol className="space-y-3">
            {actions.map((a, i) => (
              <li key={a.ord} className="flex flex-wrap items-start justify-between gap-2 rounded-lg bg-surface-2 p-3">
                <div className="text-sm"><b>{i + 1}. {a.title}</b><div className="text-xs text-muted">{a.detail} · owner <b>{a.owner_name ?? 'unassigned'}</b> · due {istDate(a.due_date)}</div></div>
                <TaskDraftButton small label="Turn into task" tasks={[{
                  title: a.title, description: a.detail, owner_id: a.owner_id, owner_name: a.owner_name,
                  related_campaign_id: a.related_campaign_id, initiative_id: a.initiative_id, due_date: a.due_date,
                }]} />
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}
