import { after } from 'next/server';
import { rpc, rpcOne, visitorScope } from '@/lib/server/db';
import { istDate, lakh, pct } from '@/lib/format';
import { Card, ErrorBox, Flag, Note, PageHeader, TableWrap } from '@/components/ui';
import { WeekSlider } from '@/components/insights';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const FLAG_LABEL: Record<string, string> = {
  pace: 'Whole target: deal pace', cash_plan: 'Whole target: cash vs plan [S]', payment_terms: 'Bet 1 Payment terms [S]',
  seven_day: 'Bet 2 7-day rule (proposal)', idle_qualified: 'Bet 2 Idle qualified', warm_intros: 'Bet 3 Warm intros',
  addons: 'Bet 4 Outcome add-ons', inbound_page: 'Bet 5 Inbound data room',
};

export default async function Replay({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  let d;
  try {
    // The replay is precomputed per data version (sql/09_ops.sql: refresh_replay_store), so this page runs no heavy SQL.
    // After an edit the stored copy is stale: it is shown with a note while a background refresh rebuilds it.
    const scope = await visitorScope(); // read now: cookies cannot be read inside after() on a page
    let store = await rpcOne<R>('get_replay_store');
    if (!store) { await rpc('refresh_replay_store'); store = await rpcOne<R>('get_replay_store'); }
    if (!store) throw new Error('No replay data');
    if (store.stale) after(async () => { try { await rpc('refresh_replay_store', {}, { sid: scope.sid ?? undefined, copy: scope.copy }); } catch { /* next view retries */ } });
    const p = store.payload as R;
    const weeks = (p.weeks as string[]).map(String);
    const wanted = Array.isArray(sp.week) ? sp.week[0] : sp.week;
    const week = wanted && weeks.includes(wanted) ? wanted : (weeks.find((w) => w >= '2025-03-15') ?? weeks[0]);
    d = { weeks, week, rw: (p.week_rows as R)[week] as R, backtest: p.backtest as R[], fcBack: p.forecast_backtest as R[], stale: !!store.stale, refreshedAt: String(store.refreshed_at) };
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  const { weeks, week, rw, backtest, fcBack, stale } = d;
  if (!rw) return <ErrorBox error="No replay data" />;
  const flags = (rw.flags ?? {}) as Record<string, string>;
  const cold = backtest.find((b) => b.rule_key === 'cold_follow_ups');
  return (
    <div className="space-y-5">
      <PageHeader title="SponsorOS Analytics: replay and backtest" subtitle="Step through 2025 week by week (20 Jan – 12 Apr): what the flags said, the top action they recommended, and what actually happened the next week." />
      {stale && <Note tone="warn">Showing the replay as of the last refresh; it is being recalculated in the background for your latest edits. Reload in a few seconds.</Note>}

      <Card title={`Week ending ${istDate(week)}`}><WeekSlider weeks={weeks} current={week} /></Card>
      <Card title="Forecast backtest: each week's forecast vs the final result" subtitle="Forecast = confirmed + open deals × close rate for their stage and channel, using only deals closed before that date. Final = 24 confirmed. Error = forecast − final.">
        {(() => { const d15 = fcBack.find((r) => String(r.week_end) === '2025-03-15'); return d15 ? <p className="mb-2 text-sm">At <b>15 Mar 2025</b> the forecast was <b>{Number(d15.forecast).toFixed(1)}</b> against a final <b>{d15.actual_final}</b>: error <b>{Number(d15.error) > 0 ? '+' : ''}{Number(d15.error).toFixed(1)}</b> deals ({(Number(d15.error_pct) * 100).toFixed(1)}%).</p> : null; })()}
        <TableWrap maxH="max-h-72"><table className="data"><thead><tr><th>Week ending</th><th className="r">Confirmed</th><th className="r">Expected from open deals</th><th className="r">Forecast</th><th className="r">Error vs final</th></tr></thead>
          <tbody>{fcBack.map((r) => <tr key={String(r.week_end)} className={String(r.week_end) === '2025-03-15' ? 'font-semibold' : ''}><td>{istDate(String(r.week_end))}</td><td className="r">{r.confirmed}</td><td className="r">{Number(r.expected_new).toFixed(1)}</td><td className="r">{Number(r.forecast).toFixed(1)}</td><td className="r">{Number(r.error) > 0 ? '+' : ''}{Number(r.error).toFixed(1)}</td></tr>)}</tbody></table></TableWrap>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Pace vs target">
          <div className="num text-3xl font-semibold">{rw.confirmed} <span className="text-base font-normal text-muted">confirmed</span></div>
          <div className="mt-1 text-sm">needed by now: <b>{rw.pace_needed}</b> ({pct(rw.pace_ratio)} of pace) · target {rw.target}</div>
        </Card>
        <Card title="Top recommended action"><div className="text-sm">{rw.top_action}</div></Card>
        <Card title="What actually happened next (7 days)">
          <ul className="space-y-1 text-sm">
            <li>Confirmed partnerships: <b>{Number(rw.next_week_confirmed_change) >= 0 ? '+' : ''}{rw.next_week_confirmed_change}</b> ({lakh(rw.next_week_value_change)})</li>
            <li>New qualified brands: <b>{rw.next_week_new_qualified}</b></li>
            <li>Withdrawals: <b>{rw.next_week_withdrawals}</b> · Lost: <b>{rw.next_week_lost}</b></li>
          </ul>
          {rw.next_week_summary && <p className="mt-2 text-[11px] text-muted">{rw.next_week_summary}</p>}
        </Card>
      </div>

      <Card title="Every flag that week">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {Object.entries(FLAG_LABEL).map(([k, l]) => (
            <div key={k} className="flex items-center justify-between rounded-lg bg-surface-2 px-3 py-2 text-sm"><span>{l}</span><Flag flag={flags[k] ?? 'no data'} /></div>
          ))}
        </div>
      </Card>

      <Card title="Backtest: first week each rule would have fired" subtitle="Amber = change/watch-level flag; red = stop or escalate. Weekly snapshots from 20 Jan to 12 Apr 2025.">
        <TableWrap>
          <table className="data">
            <thead><tr><th>Rule</th><th>First amber or red</th><th>Flag then</th><th>First red</th><th className="r">Team-hours saved (est.)</th></tr></thead>
            <tbody>
              {backtest.map((b) => (
                <tr key={b.rule_key}>
                  <td>{b.rule}</td><td>{b.first_fired ? istDate(b.first_fired) : 'never'}</td><td>{b.flag_then ? <Flag flag={b.flag_then} /> : '–'}</td>
                  <td>{b.first_red ? istDate(b.first_red) : '–'}</td><td className="r font-semibold">{b.hours_saved !== null ? `${b.hours_saved} h` : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        {cold && <div className="mt-3"><Note>Hours saved (GHC effort model [G], from the author’s 2025 sponsorship records: 1 h per brand touched + 7.5 h per lost deal): {cold.how}.
          The other rules add work (more proposals, more intros) rather than save it, so no saving is claimed for them.</Note></div>}
      </Card>
    </div>
  );
}
