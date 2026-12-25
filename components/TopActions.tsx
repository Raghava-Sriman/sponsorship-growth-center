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
    <Card tour="top-actions" title={ownerId ? 'Your top 3 actions' : 'Top 3 actions this week'}
      subtitle="Ranked by the rupees of cash before the fest that depend on each one, using the same arithmetic as the forecast. Create task shows a draft first.">
      {actions.length === 0 && own.length === 0 ? <p className="text-sm text-muted">No open actions on this date. Check the deadlines page or move to next week.</p> : (
        <ol className="divide-y divide-line">
          {actions.map((a) => (
            <li key={a.rank} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <div>
                <b>{a.rank}. {a.title}</b> <span className="text-xs text-muted">· {a.owner_name ?? 'unassigned'}</span>
                <div className="num mt-0.5 font-semibold" title={IMPACT_RULE[String(a.impact)]}>
                  {a.expected_cash_inr === null ? 'Cash effect not estimated' : <>{a.impact === 'adds' ? '+' : ''}{lakh(a.expected_cash_inr)} {IMPACT_TEXT[String(a.impact)]} <span className="text-[10px] font-normal text-muted">[A]</span></>}
                </div>
                <div className="text-xs text-muted">{a.detail}. About {a.hours} h of work [G]; {a.days_to_deadline} days to {a.next_deadline}.
                  {Array.isArray(a.linked) && a.linked.length > 0 && <span title={a.linked.join(', ')}> Records: {a.linked.slice(0, 4).join(', ')}{a.linked.length > 4 ? ` and ${a.linked.length - 4} more` : ''}.</span>}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Link href={withAsOf(a.link ?? '/pipeline', asOf)} className="text-xs font-semibold text-accent underline">Open →</Link>
                <TaskDraftButton small label="Create task" tasks={tasksFor(a)} />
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
