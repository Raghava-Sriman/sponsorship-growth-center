import Link from 'next/link';
import { inr, label, lakh, withAsOf } from '@/lib/format';
import { Card, TableWrap } from '@/components/ui';

type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

// Sponsorship head view: one row per owner.
export function TeamTable({ rows, asOf, plan }: { rows: R[]; asOf: string; plan?: { actual: number; goal: number } }) {
  const passed = rows[0]?.t30_passed;
  const sum = (k: string) => rows.reduce((s, r) => s + Number(r[k] ?? 0), 0);
  return (
    <Card title="Team (sponsorship head view)" subtitle={passed
      ? 'T-30 (MoU lock) has passed: the last column counts open deals that missed it.'
      : 'At risk of missing T-30 = open deals still before proposal, or with no stage change for 14+ days.'}
      right={<Link href={withAsOf('/deadlines', asOf)} className="text-xs font-semibold text-accent">Deadlines →</Link>}>
      <TableWrap>
        <table className="data">
          <thead><tr><th>Owner</th><th className="r">Brands</th><th className="r">Open deals</th><th className="r">Open pipeline</th><th className="r">Confirmed</th>
            <th className="r">Tasks</th><th className="r">Overdue tasks</th><th className="r">{passed ? 'Missed T-30' : 'At risk of missing T-30'}</th><th className="r">Red deadlines</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.owner_id}>
                <td className="font-medium">{r.owner_name}</td>
                <td className="r">{r.brands_owned}</td><td className="r">{r.open_deals}</td><td className="r">{lakh(r.open_pipeline_inr)}</td><td className="r">{r.confirmed_deals}</td>
                <td className="r">{r.open_tasks}</td>
                <td className={`r ${r.overdue_tasks ? 'font-semibold text-bad' : ''}`}>{r.overdue_tasks}</td>
                <td className={`r ${r.at_risk_t30 ? 'font-semibold text-bad' : ''}`}>{r.at_risk_t30}</td>
                <td className={`r ${r.red_deadlines ? 'font-semibold text-bad' : ''}`}>{r.red_deadlines}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold"><td>Team total</td><td className="r">{sum('brands_owned')}</td><td className="r">{sum('open_deals')}</td><td className="r">{lakh(sum('open_pipeline_inr'))}</td><td className="r">{sum('confirmed_deals')}</td>
              <td className="r">{sum('open_tasks')}</td><td className="r">{sum('overdue_tasks')}</td><td className="r">{sum('at_risk_t30')}</td><td className="r">{sum('red_deadlines')}</td></tr>
          </tfoot>
        </table>
      </TableWrap>
      {plan && (
        <p className="mt-2 text-xs text-muted">
          Team vs plan: <b className="text-ink">{plan.actual} of {plan.goal}</b> partnerships confirmed ({plan.goal - plan.actual > 0 ? `${plan.goal - plan.actual} behind` : 'target met'}); owners hold {sum('open_deals')} open deals worth {lakh(sum('open_pipeline_inr'))}.
          Confirmed per owner counts deals by the opportunity owner, so it can differ from brand ownership.
        </p>
      )}
    </Card>
  );
}

// Owner view: only this owner's deals, tasks and deadlines.
export function MyWork({ name, deals, tasks, asOf }: { name: string; deals: R[]; tasks: R[]; asOf: string }) {
  return (
    <Card title={`My work: ${name}`} subtitle="Demo role: an owner sees only their own deals, tasks and deadlines."
      right={<Link href={withAsOf('/deadlines', asOf)} className="text-xs font-semibold text-accent">My deadlines →</Link>}>
      <div className="grid gap-4 lg:grid-cols-2">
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
        <div>
          <div className="mb-1 text-xs font-semibold text-muted">My open tasks ({tasks.length})</div>
          {tasks.length === 0 ? <p className="text-xs text-muted">No open tasks.</p> : (
            <ul className="space-y-1 text-xs">
              {tasks.slice(0, 10).map((t) => (
                <li key={t.id} className="rounded bg-surface-2 px-2 py-1">{t.title} · due {t.due_date ?? '–'} {t.is_overdue && <b className="text-bad">overdue</b>}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  );
}
