import Link from 'next/link';
import { rpc, rpcOne } from '@/lib/server/db';
import { parseAsOf, lakh, pct, istDate, withAsOf, label } from '@/lib/format';
import { Card, ErrorBox, PageHeader, Sim, TableWrap } from '@/components/ui';

export const dynamic = 'force-dynamic';

type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const signedPct = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`;

export default async function ForecastPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const asOf = parseAsOf((await searchParams).asof);
  let d;
  try {
    const [fc, stages, assumptions, thresholds, store] = await Promise.all([
      rpcOne<R>('get_forecast', { as_of: asOf }), rpc<R>('get_forecast_stages', { as_of: asOf }),
      rpc<R>('get_assumptions'), rpc<R>('get_flag_thresholds'), rpcOne<R>('get_replay_store'),
    ]);
    d = { fc, stages, assumptions, thresholds, back: ((store?.payload as R | undefined)?.forecast_backtest ?? []) as R[] };
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  const { fc, stages, assumptions, thresholds, back } = d;
  if (!fc) return <ErrorBox error="No data for this date (records start 15 Jan 2025)" />;
  const th = (k: string, fallback: number) => Number(thresholds.find((t) => t.key === k)?.value ?? fallback);
  const closeNew = Number(assumptions.find((a) => a.key === 'close_rate_new')?.value ?? 0.5);
  const k = th('forecast_k', 5), prior = th('forecast_prior', 0.6);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title="How the forecast works" subtitle={<>One method, used by the home page, the deal list, the action ranking and the Copilot. Figures below are for {istDate(asOf)}.</>} />

      <p className="text-sm">On this date it expects <b className="num">{Number(fc.projected_confirmed).toFixed(1)} deals</b> against a target of {fc.target}, and <b className="num">{lakh(fc.projected_cash_before_event_inr)}</b><Sim /> of cash before the fest.</p>

      <Card title="Inputs">
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>Each open deal: its stage, how long it has been there, its value, and whether it came from a warm or a cold source.</li>
          <li>Deals already closed before this date: how often deals at each stage were won, and how many days the wins took.</li>
          <li>Days left to the fest, and the payment terms (invoice due date). Payments are simulated.</li>
        </ul>
      </Card>

      <Card title="The formula">
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          <li><b>Win rate</b> for the stage and source = (wins + {k} × {pct(prior)}) ÷ (closed deals + {k}). With few closed deals it stays near {pct(prior)}.</li>
          <li><b>Stage factor:</b> prospecting {th('stage_factor_prospecting', 0.6)}, contacted {th('stage_factor_contacted', 0.7)}, proposal sent {th('stage_factor_proposal_sent', 0.85)}, negotiating {th('stage_factor_negotiating', 0.95)}.</li>
          <li><b>Time factor:</b> of past wins that took longer than this deal has already waited, the share that landed within the days left.</li>
          <li><b>Chance of closing</b> = win rate × stage factor × time factor. A proposal newly recorded in the app uses {pct(closeNew)} in place of the first two.</li>
          <li><b>Forecast deals</b> = deals already signed + the sum of those chances.</li>
          <li><b>Forecast cash</b> = money received + signed money still due in time + each open cash deal × its chance × the share of past timings that would be paid before the fest. Goods and services given instead of money never count as cash.</li>
        </ol>
        <p className="mt-2 text-xs text-muted">Tasks do not change the forecast. Only recording a new proposal or a change of stage does.</p>
      </Card>

      <Card title="Open deals on this date">
        <TableWrap>
          <table className="data">
            <thead><tr><th>Stage</th><th>Source</th><th className="r">Open</th><th className="r">Chance of closing</th><th className="r">Expected deals</th></tr></thead>
            <tbody>{stages.map((s) => (
              <tr key={s.stage + s.kind} title={s.rate_basis}><td>{label(s.stage)}</td><td>{s.kind}</td><td className="r">{s.open_opportunities}</td><td className="r">{pct(s.close_rate)}</td><td className="r">{Number(s.expected_deals).toFixed(1)}</td></tr>
            ))}</tbody>
          </table>
        </TableWrap>
      </Card>

      <Card title="Assumptions">
        <ul className="space-y-1 text-sm">
          <li>Starting win rate {pct(prior)}, given the weight of {k} closed deals. <span className="text-muted">Taken from the 2026 plan, so it was not chosen blind.</span></li>
          <li>Stage factors above. <span className="text-muted">Judgement, not measured.</span></li>
          <li>{pct(closeNew)} of new proposals close. <span className="text-muted">Judgement, not measured.</span></li>
          <li>Invoices go out on signing and are paid when due, unless changed on the payments page. <span className="text-muted">Simulated: there are no real payment records.</span></li>
        </ul>
        <p className="mt-2 text-xs"><Link href={withAsOf('/initiatives#thresholds', asOf)} className="font-semibold text-accent">Change the factors</Link> · <Link href={withAsOf('/plan', asOf)} className="text-accent">all plan assumptions</Link></p>
      </Card>

      <Card title="Check against last year" subtitle="The forecast re-run on each week of the 2025 season, using only what was known then, against the deals actually signed by the end.">
        {back.length === 0 ? <p className="text-sm text-muted">The weekly replay has not been built yet. Open the replay page once.</p> : (
          <TableWrap>
            <table className="data">
              <thead><tr><th>Week ending</th><th className="r">Signed then</th><th className="r">Forecast</th><th className="r">Signed in the end</th><th className="r">Error</th></tr></thead>
              <tbody>{back.map((r) => (
                <tr key={r.week_end}><td>{istDate(r.week_end)}</td><td className="r">{r.confirmed}</td><td className="r">{Number(r.forecast).toFixed(1)}</td><td className="r">{r.actual_final}</td><td className="r">{signedPct(Number(r.error_pct))}</td></tr>
              ))}</tbody>
            </table>
          </TableWrap>
        )}
      </Card>

      <Card title="Where it is likely to be wrong">
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li><b>Early in the season it is far too low.</b> It counts only deals already open, so deals not yet started are missing. In the check above, early February is out by about 90%.</li>
          <li><b>Late March it runs high,</b> by up to about 15% in the check.</li>
          <li><b>The close match around mid-March is one season of 24 deals.</b> It is not evidence that next year will match.</li>
          <li><b>Cash is not checked at all.</b> Last year has no payment records, so there is nothing real to compare it with.</li>
          <li>It knows nothing about why a brand says no, its budget, or who is chasing it.</li>
        </ul>
      </Card>
    </div>
  );
}
