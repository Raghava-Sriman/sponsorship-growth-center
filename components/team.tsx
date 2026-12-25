import Link from 'next/link';
import { inr, label, lakh, withAsOf } from '@/lib/format';
import { Card, TableWrap } from '@/components/ui';

type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

// Sponsorship head view: one row per owner.
export function TeamTable({ rows, asOf, plan, completion = [] }: { rows: R[]; asOf: string; plan?: { actual: number; goal: number }; completion?: R[] }) {
  const passed = rows[0]?.t30_passed;
  const sum = (k: string) => rows.reduce((s, r) => s + Number(r[k] ?? 0), 0);
  const comp = (id: string) => completion.find((c) => c.owner_id === id);
  const doneW = completion.reduce((s, c) => s + Number(c.done_week ?? 0), 0);
  const planW = completion.reduce((s, c) => s + Number(c.planned_week ?? 0), 0);
  const pctText = (done: number, planned: number) => (planned > 0 ? `${Math.round((100 * done) / planned)}%` : 'no tasks due');
  return (
    <Card tour="team-table" title="Team (sponsorship head view)" subtitle={passed
      ? 'T-30 (MoU lock) has passed: the last column counts open deals that missed it.'
      : 'At risk of missing T-30 = open deals still before proposal, or with no stage change for 14+ days.'}
      right={<Link href={withAsOf('/deadlines', asOf)} className="text-xs font-semibold text-accent">Deadlines →</Link>}>
      <TableWrap>
        <table className="data">
          <thead><tr><th>Owner</th><th className="r">Brands</th><th className="r">Open deals</th><th className="r">Open pipeline</th><th className="r">Confirmed</th>
            <th className="r" title="Qualified brands owned with no deal yet, 1 h each [A]">Handoffs waiting</th><th className="r" title="Open deals x remaining meeting hours (effort model from previous fest sponsorship experience [G]) + handoffs x 1 h + open tasks x 1 h; capacity 10 h a week [A]">Est. hours / week</th><th className="r">Follow-ups due</th><th className="r">Open tasks</th><th className="r">Done / planned this week</th><th className="r">Completion</th><th className="r">Overdue tasks</th><th className="r">{passed ? 'Missed T-30' : 'At risk of missing T-30'}</th><th className="r">Red deadlines</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.owner_id}>
                <td className="font-medium">{r.owner_name}</td>
                <td className="r">{r.brands_owned}</td><td className="r">{r.open_deals}</td><td className="r">{lakh(r.open_pipeline_inr)}</td><td className="r">{r.confirmed_deals}</td>
                <td className="r">{r.handoffs_waiting}</td>
                <td className={`r ${r.overloaded ? 'font-semibold text-bad' : ''}`}>{r.est_hours_week} / {r.capacity_hours} h <span className="block text-[10px] font-normal text-muted">{r.load_label}</span></td>
                <td className="r">{r.followups_due}</td>
                <td className="r">{r.open_tasks}</td>
                <td className="r">{comp(r.owner_id) ? `${comp(r.owner_id)!.done_week} / ${comp(r.owner_id)!.planned_week}` : '–'}</td>
                <td className="r">{comp(r.owner_id) ? pctText(Number(comp(r.owner_id)!.done_week), Number(comp(r.owner_id)!.planned_week)) : '–'}</td>
                <td className={`r ${r.overdue_tasks ? 'font-semibold text-bad' : ''}`}>{r.overdue_tasks}</td>
                <td className={`r ${r.at_risk_t30 ? 'font-semibold text-bad' : ''}`}>{r.at_risk_t30}</td>
                <td className={`r ${r.red_deadlines ? 'font-semibold text-bad' : ''}`}>{r.red_deadlines}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold"><td>Team total</td><td className="r">{sum('brands_owned')}</td><td className="r">{sum('open_deals')}</td><td className="r">{lakh(sum('open_pipeline_inr'))}</td><td className="r">{sum('confirmed_deals')}</td>
              <td className="r">{sum('handoffs_waiting')}</td><td className="r">{sum('est_hours_week').toFixed(1)} h</td><td className="r">{sum('followups_due')}</td><td className="r">{sum('open_tasks')}</td><td className="r">{doneW} / {planW}</td><td className="r">{pctText(doneW, planW)}</td><td className="r">{sum('overdue_tasks')}</td><td className="r">{sum('at_risk_t30')}</td><td className="r">{sum('red_deadlines')}</td></tr>
          </tfoot>
        </table>
      </TableWrap>
      {plan && (
        <p className="mt-2 text-xs text-muted">
          Team vs plan: <b className="text-ink">{plan.actual} of {plan.goal}</b> partnerships confirmed ({plan.goal - plan.actual > 0 ? `${plan.goal - plan.actual} behind` : 'target met'}); owners hold {sum('open_deals')} open deals worth {lakh(sum('open_pipeline_inr'))}.
          Task columns are counts only (week = the 7 days to the as-of date); individual to-do lists are not shown here. Confirmed per owner counts deals by the deal owner, so it can differ from brand ownership.
        </p>
      )}
    </Card>
  );
}

// Owner view: only this owner's deals, tasks and deadlines.
export function MyWork({ name, deals, asOf }: { name: string; deals: R[]; tasks?: R[]; asOf: string }) {
  return (
    <Card title={`My work: ${name}`} subtitle="Demo role: an owner sees only their own deals, to-dos and deadlines."
      right={<Link href={withAsOf('/deadlines', asOf)} className="text-xs font-semibold text-accent">My deadlines →</Link>}>
      <div>
        <div>
          <div className="mb-1 text-xs font-semibold text-muted">My open deals ({deals.length})</div>
          {deals.length === 0 ? <p className="text-xs text-muted">No open deals.</p> : (
            <ul className="space-y-1 text-xs">
              {deals.slice(0, 10).map((d) => (
                <li key={d.opportunity_id} className="rounded bg-surface-2 px-2 py-1">
                  <b className={d.is_red ? 'text-bad' : ''}>{d.is_red ? '● ' : ''}{d.opportunity_name}</b> · {label(d.stage)} · {inr(d.value_inr)}
                  {d.reasons && <div className="text-bad">{d.reasons}</div>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  );
}
