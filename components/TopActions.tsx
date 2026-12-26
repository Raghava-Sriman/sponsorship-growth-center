import Link from 'next/link';
import { rpc } from '@/lib/server/db';
import { lakh, withAsOf } from '@/lib/format';
import { IMPACT_RULE, IMPACT_TEXT, tasksFor } from '@/lib/actions';
import { Card, ErrorBox, Note } from '@/components/ui';
import { TaskDraftButton } from '@/components/pipeline';

type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

// The actions stream in after the headline. The load either finishes or fails within 20 seconds, so "Loading" never sticks.
export async function TopActionsLoader({ asOf, review, ownerId, myDeals }: { asOf: string; review: boolean; ownerId: string | null; myDeals: R[] }) {
  let rows: R[];
  try {
    let timer: ReturnType<typeof setTimeout> | undefined;
    rows = await Promise.race([
      rpc<R>('get_top_actions', { as_of: asOf, p_owner_id: ownerId }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('The actions took too long to load. Reload the page.')), 20_000); }),
    ]).finally(() => clearTimeout(timer));
  } catch (e) { return <ErrorBox error={e} />; }
  return <TopActions rows={rows} asOf={asOf} review={review} ownerId={ownerId} myDeals={myDeals} />;
}

// Top 3 actions for the selected date and role (from get_top_actions). One click opens the place to act; Create task shows a draft first.
function TopActions({ rows, asOf, review, ownerId, myDeals }: { rows: R[]; asOf: string; review: boolean; ownerId: string | null; myDeals: R[] }) {
  if (review) return <Note tone="warn">Review mode: results only, so no actions are suggested for this date.</Note>;
  const actions = rows.slice(0, 3);
  const own = ownerId && actions.length === 0 ? [...myDeals].sort((a, b) => Number(b.is_red) - Number(a.is_red) || Number(b.at_risk_t30) - Number(a.at_risk_t30)).slice(0, 3) : [];
  return (
    <div id="decision" className="scroll-mt-28">
    <Card tour="top-actions" title={ownerId ? 'Your top 3 actions' : 'Do these first'}
      subtitle="Ranked by the cash before the fest that depends on each, worked out the same way as the forecast.">
      {actions.length === 0 && own.length === 0 ? <p className="text-sm text-muted">Nothing needs action on this date. Look at <Link className="font-semibold text-accent" href={withAsOf('/deadlines', asOf)}>the deadlines</Link>, or move the date on a week.</p> : (
        <ol className="divide-y divide-line">
          {actions.map((a, i) => (
            <li key={a.rank} className="grid gap-x-6 gap-y-2 py-4 sm:grid-cols-[1fr_11rem]">
              <div>
                <h3 className="text-base font-bold">{a.rank}. {a.title}</h3>
                <p className="mt-1 text-sm">{a.detail}.</p>
                <p className="mt-1 text-xs text-muted">For {a.owner_name ?? 'no owner yet'}.</p>
              </div>
              <div className="sm:text-right" title={IMPACT_RULE[String(a.impact)]}>
                {a.expected_cash_inr === null ? <span className="text-sm text-muted">Cash effect not estimated</span> : (
                  <><span className="num block text-2xl font-bold">{a.impact === 'adds' ? '+' : ''}{lakh(a.expected_cash_inr)}</span><span className="text-xs text-muted">{IMPACT_TEXT[String(a.impact)]} (estimate)</span></>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                <TaskDraftButton small={i > 0} label="Create task" tasks={tasksFor(a)} />
                <Link href={withAsOf(a.link ?? '/pipeline', asOf)} className="btn">See the records</Link>
                <details className="text-xs text-muted">
                  <summary>Effort and record numbers</summary>
                  <p className="mt-1">{a.kind === 'idle' ? `About ${a.hours} hours of work to take all of these to a signature or a no: meetings, follow-ups and the agreement. There is no separate figure for sending the proposals alone` : `About ${a.hours} hours of work`} (estimate from previous fest sponsorship experience).{Array.isArray(a.linked) && a.linked.length > 0 ? ` Records: ${a.linked.join(', ')}.` : ''}</p>
                </details>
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
    </div>
  );
}
