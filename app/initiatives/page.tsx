import Link from 'next/link';
import { rpc } from '@/lib/server/db';
import { parseAsOf, inr, istDate, withAsOf, isReviewMode } from '@/lib/format';
import { addDays } from '@/lib/dates';
import { Card, ErrorBox, Flag, Note, PageHeader, Pill, TableWrap } from '@/components/ui';
import { InitiativeEditor } from '@/components/admin';
import { NumberEdit } from '@/components/editors';
import { TaskDraftButton } from '@/components/pipeline';

export const dynamic = 'force-dynamic';
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export default async function Initiatives({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const asOf = parseAsOf((await searchParams).asof);
  const review = isReviewMode(asOf);
  let d;
  try {
    const [inits, owners, tasks, thresholds, considered, flags] = await Promise.all([
      rpc<R>('get_initiatives', { as_of: asOf }), rpc<R>('list_owners'),
      rpc<R>('list_tasks', { as_of: asOf }), rpc<R>('get_flag_thresholds'), rpc<R>('get_considered_bets'),
      rpc<R>('get_decision_flags', { as_of: asOf }),
    ]);
    d = { inits, owners, tasks, thresholds, considered, pace: flags.find((f) => f.key === 'pace') };
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  const { inits, owners, tasks, thresholds, considered, pace } = d;
  return (
    <div className="space-y-5">
      <PageHeader title="Initiatives: the five 2026 bets"
        subtitle={<>Score = standalone ₹ lakh × confidence (sponsor_model_v4.py) [A]. KPI values are measured on {istDate(asOf)} with the slide-3 rules [D]; owners and hour budgets are editable.</>} />

      {pace && (
        <Card title="Whole target" subtitle={pace.metric} right={<Flag flag={pace.flag} />}>
          <div className="text-sm">{review ? 'Review mode: results only' : pace.action}</div>
          <div className="mt-1 text-xs text-muted">Rule: {pace.threshold}. If the whole target needs a change, the first move is to put the inbound-page people on warm intros (bet 1 scores highest per hour).</div>
        </Card>
      )}

      <div className="space-y-3">
        {inits.map((i) => {
          const linked = tasks.filter((t) => t.initiative_id === i.id);
          return (
            <Card key={i.id} title={<span>Bet {i.bet_no}: {i.name} <span className="ml-1 text-xs font-normal text-muted">{i.id}</span></span>}
              subtitle={i.description} right={<Flag flag={i.flag ?? 'no data'} />}>
              <div className="grid gap-4 lg:grid-cols-[18rem_1fr_1fr]">
                <div className="grid grid-cols-2 gap-2 text-center">
                  <div className="rounded-lg bg-surface-2 p-2"><div className="num text-xl font-semibold">{Number(i.score_lakh).toFixed(1)}</div><div className="text-[11px] text-muted">score (₹L × confidence: {i.confidence})</div></div>
                  <div className="rounded-lg bg-surface-2 p-2"><div className="num text-xl font-semibold">{i.hours_budget} h</div><div className="text-[11px] text-muted">hours budget</div></div>
                  <div className="col-span-2 rounded-lg bg-surface-2 p-2 text-left text-xs">
                    <div className="mb-1 text-muted">Owner and hours</div>
                    <InitiativeEditor id={i.id} ownerId={i.owner_id} hours={Number(i.hours_budget)} owners={owners as never} />
                  </div>
                </div>
                <div className="text-sm">
                  <div className="text-xs font-semibold text-muted">KPI: {i.kpi}</div>
                  <div className="mt-1"><span className="text-muted">Current:</span> {i.current_value ?? '–'}</div>
                  <div><span className="text-muted">Need:</span> <b>{i.need}</b></div>
                  {i.kpi2 && (
                    <div className="mt-2 border-t border-line pt-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-muted">KPI 2: {i.kpi2} <Flag flag={i.flag2 ?? 'no data'} /></div>
                      <div className="mt-1"><span className="text-muted">Current:</span> {i.current_value2 ?? '–'}</div>
                      <div><span className="text-muted">Need:</span> <b>{i.need2}</b></div>
                    </div>
                  )}
                  {i.stop_rule && <div className="mt-1 text-xs"><span className="text-muted">Stop rule:</span> {i.stop_rule}</div>}
                  <div className="mt-2 text-xs text-muted">{review ? 'Review mode: results only' : i.action}</div>
                  <div className="mt-2 text-xs">Budget {i.budget_inr !== null ? inr(i.budget_inr) : '–'} <Pill>{i.budget_source === 'app' ? 'edited' : '[A]'}</Pill> · spent {inr(i.cost_inr)} <Pill>simulated</Pill></div>
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between text-xs font-semibold text-muted">
                    <span>Linked tasks ({i.open_tasks} open, {i.done_tasks} done)</span>
                    {!review && (
                      <TaskDraftButton small label="+ Task" tasks={[{ title: `${i.name}: next step`, owner_id: i.owner_id, owner_name: i.owner_name, initiative_id: i.id, due_date: addDays(asOf, 7) } as never]} />
                    )}
                  </div>
                  {linked.length === 0 ? <div className="text-xs text-muted">No tasks linked yet. Link tasks from the Tasks page or add one here.</div> : (
                    <ul className="space-y-1 text-xs">
                      {linked.slice(0, 6).map((t) => (
                        <li key={t.id} className={`rounded bg-surface-2 px-2 py-1 ${t.status === 'done' ? 'line-through opacity-60' : ''}`}>
                          {t.title} · {t.owner_name ?? 'unassigned'} · due {t.due_date ?? '–'} {t.is_overdue && <span className="font-semibold text-bad">overdue</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                  <Link className="mt-1 inline-block text-xs font-semibold text-accent" href={withAsOf(`/tasks?initiative=${i.id}`, asOf)}>All tasks for this bet →</Link>
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      <Card title="Considered, not chosen" subtitle="Options weighed against the five bets and left out, with the evidence for each.">
        <TableWrap>
          <table className="data">
            <thead><tr><th>Option</th><th className="r">Score</th><th>Evidence</th><th>Why not</th></tr></thead>
            <tbody>
              {considered.map((c) => (
                <tr key={c.id}><td className="font-medium">{c.name}</td>
                  <td className="r">{c.score === null ? 'no evidence' : Number(c.score).toFixed(2)}</td>
                  <td className="text-xs">{c.evidence}</td><td className="text-xs text-muted">{c.reason}</td></tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Card>

      <Card title="Decision-flag thresholds" subtitle="Every number used by the slide-3 flags. Changes apply immediately and are recorded in the edit log.">
        <div id="thresholds" />
        <TableWrap>
          <table className="data">
            <thead><tr><th>Bet</th><th>Threshold</th><th>Value</th><th>Note</th></tr></thead>
            <tbody>
              {thresholds.map((t) => (
                <tr key={t.key}>
                  <td className="whitespace-nowrap font-medium">{t.bet}</td>
                  <td>{t.label}<div className="text-[11px] text-muted">{t.key}</div></td>
                  <td><NumberEdit action="update_threshold" keyName={t.key} value={Number(t.value)} suffix={t.unit === 'ratio' ? '(0–1)' : t.unit ?? undefined} /></td>
                  <td className="text-xs text-muted">{t.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        <div className="mt-3"><Note>Bet 4 (tier ladder) cannot be measured in 2025 data: no tiers were recorded. Bet 2 uses simulated payments.</Note></div>
      </Card>
    </div>
  );
}
