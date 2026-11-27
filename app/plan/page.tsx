import { rpc } from '@/lib/server/db';
import { inr } from '@/lib/format';
import { Card, ErrorBox, Note, PageHeader, Pill, TableWrap } from '@/components/ui';
import { ScenarioBars } from '@/components/charts';
import { AssumptionRow } from '@/components/editors';
import WhatIf from '@/components/WhatIf';

export const dynamic = 'force-dynamic';
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const f1 = (v: unknown) => Number(v).toFixed(1);
const h0 = (v: unknown) => Math.round(Number(v)).toLocaleString('en-IN');

export default async function Plan({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const wRaw = Number(Array.isArray(sp.weeks) ? sp.weeks[0] : sp.weeks);
  const weeks = Number.isFinite(wRaw) && wRaw >= 1 && wRaw <= 30 ? Math.round(wRaw) : null;
  let d;
  try {
    const [plan, assumptions, bets, cap, cap8] = await Promise.all([
      rpc<R>('plan_2026'), rpc<R>('get_assumptions'), rpc<R>('plan_bets'),
      rpc<R>('plan_capacity', weeks ? { p_weeks: weeks } : {}), rpc<R>('plan_capacity', { p_weeks: 8 }),
    ]);
    d = { plan, assumptions, bets, cap: cap[0], cap8: cap8[0] };
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  const { plan, assumptions, bets, cap, cap8 } = d;
  const pick = (step: number) => plan.find((p) => Number(p.step) === step);
  const cols = [pick(1), pick(2), pick(6)];
  const closeRate = Number(assumptions.find((a) => a.key === 'close_rate_existing')?.value ?? 0.96);
  const chosen = bets.filter((b) => b.chosen);
  const totalBudget = chosen.reduce((s, b) => s + Number(b.budget_inr), 0);
  const over = cap.over_capacity === true;
  return (
    <div className="space-y-5">
      <PageHeader title="2026 plan: cash received before the fest"
        subtitle="Computed live in SQL (plan_2026, plan_bets, plan_capacity) from the assumptions table: an exact port of sponsor_model_v4.py. Every number here is a plan figure [A], not data." />

      <div className="grid gap-4 lg:grid-cols-[1fr_1.1fr]">
        <Card title="₹ lakh received before the fest [A]" subtitle="Each bet is stacked on the one before it; the bar label is the running total.">
          <ScenarioBars rows={plan.map((p) => ({
            label: `${p.scenario}${p.contribution_lakh !== null ? `  (+${f1(p.contribution_lakh)})` : ''}`,
            value: Number(p.collected_lakh), highlight: [1, 2, 6].includes(Number(p.step)),
            detail: `${f1(p.deals)} deals → ${f1(p.cash_deals)} cash deals × ${inr(p.avg_cash_deal_inr)} avg = signed ₹${f1(p.signed_cash_lakh)}L × ${p.prefest_rate} received before the fest. Uses ${p.assumptions_used}`,
          }))} />
          <table className="data mt-3">
            <thead><tr><th>Bet (stacked)</th><th className="r">Adds (₹ lakh)</th><th className="r">Running total</th></tr></thead>
            <tbody>
              {plan.filter((p) => p.contribution_lakh !== null).map((p) => (
                <tr key={p.step}><td>{p.scenario.replace('+ ', '').replace('Base: ', '').replace('Stretch: + ', '')}</td>
                  <td className="r font-semibold">+{f1(p.contribution_lakh)}</td><td className="r">₹{f1(p.collected_lakh)}L</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title="2025 vs base vs stretch [A]">
          <TableWrap>
            <table className="data">
              <thead><tr><th>Stage</th>{cols.map((c) => <th key={c?.step} className="r">{c?.scenario}</th>)}</tr></thead>
              <tbody>
                <tr><td>Warm brands worked</td>{cols.map((c) => <td key={c?.step} className="r">{f1(c?.warm_brands)}</td>)}</tr>
                <tr><td>Inbound brands (sponsor page)</td>{cols.map((c) => <td key={c?.step} className="r">{f1(c?.inbound_brands)}</td>)}</tr>
                <tr><td>Qualified</td>{cols.map((c) => <td key={c?.step} className="r">{f1(c?.qualified)}</td>)}</tr>
                <tr><td>Opportunities</td>{cols.map((c) => <td key={c?.step} className="r">{f1(c?.opportunities)}</td>)}</tr>
                <tr><td>Signed deals</td>{cols.map((c) => <td key={c?.step} className="r">{f1(c?.deals)}</td>)}</tr>
                <tr><td>Cash deals</td>{cols.map((c) => <td key={c?.step} className="r">{f1(c?.cash_deals)}</td>)}</tr>
                <tr><td>Average cash deal</td>{cols.map((c) => <td key={c?.step} className="r">{inr(c?.avg_cash_deal_inr)}</td>)}</tr>
                <tr><td>Signed cash</td>{cols.map((c) => <td key={c?.step} className="r">₹{f1(c?.signed_cash_lakh)}L</td>)}</tr>
                <tr><td>Received before fest (rate)</td>{cols.map((c) => <td key={c?.step} className="r">{c?.prefest_rate}</td>)}</tr>
                <tr className="font-semibold"><td>Cash before fest</td>{cols.map((c) => <td key={c?.step} className="r">₹{f1(c?.collected_lakh)}L</td>)}</tr>
              </tbody>
            </table>
          </TableWrap>
        </Card>
      </div>

      <Card title="The bets one at a time [A]" subtitle="Standalone value vs the base plan (the 7-day rule vs 2025). Score = ₹ lakh added × confidence. Budgets are assumptions from the model and editable on the Budgets page.">
        <TableWrap>
          <table className="data">
            <thead><tr><th>Bet</th><th className="r">Adds</th><th className="r">Hours</th><th className="r">Confidence</th><th className="r">Score</th><th className="r">Budget</th><th className="r">₹ raised per ₹ spent</th></tr></thead>
            <tbody>
              {bets.map((b) => (
                <tr key={b.id} className={b.chosen ? '' : 'text-muted'}>
                  <td>{b.name} {!b.chosen && <Pill>not chosen</Pill>}<div className="text-[11px] text-muted">vs {b.compared_with}</div></td>
                  <td className="r font-semibold">+₹{f1(b.adds_lakh)}L</td>
                  <td className="r">{h0(b.hours)} h</td>
                  <td className="r">{Number(b.confidence).toFixed(1)}</td>
                  <td className="r">{Number(b.score).toFixed(2)}</td>
                  <td className="r">{inr(b.budget_inr)} <Pill>{b.budget_source === 'app' ? 'edited' : '[A]'}</Pill></td>
                  <td className="r">{b.raised_per_rupee ?? '–'}</td>
                </tr>
              ))}
              <tr className="font-semibold"><td>Chosen bets total</td><td /><td className="r">{h0(chosen.reduce((s, b) => s + Number(b.hours), 0))} h</td><td /><td /><td className="r">{inr(totalBudget)}</td><td /></tr>
            </tbody>
          </table>
        </TableWrap>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Team hours vs capacity [A]" subtitle="Capacity = weeks × people × hours per week. Base pipeline = warm brands × 1 h + 24 signed deals × 15.5 h + 1 lost × 7.5 h (2025 counts).">
          <form className="mb-3 flex flex-wrap items-center gap-2 text-sm" method="get">
            <label htmlFor="weeks">Weeks of selling</label>
            <input id="weeks" name="weeks" className="w-16 text-right" inputMode="numeric" defaultValue={String(cap.weeks)} />
            <button className="rounded-md bg-accent-strong px-3 py-1.5 text-xs font-semibold text-white">Recalculate</button>
            {[12, 8].map((w) => <a key={w} className="rounded-md border border-line px-2 py-1 text-xs" href={`?weeks=${w}`}>{w} weeks</a>)}
          </form>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-surface-2 p-2"><div className="num text-xl font-semibold">{h0(cap.plan_hours)} h</div><div className="text-[11px] text-muted">plan ({h0(cap.base_hours)} base + {h0(cap.bet_hours)} bets)</div></div>
            <div className="rounded-lg bg-surface-2 p-2"><div className="num text-xl font-semibold">{h0(cap.capacity_hours)} h</div><div className="text-[11px] text-muted">{cap.weeks} wk × {cap.people} people × {cap.hours_per_week} h</div></div>
            <div className={`rounded-lg p-2 ${over ? 'bg-bad-bg' : 'bg-surface-2'}`}>
              <div className={`num text-xl font-semibold ${over ? 'text-bad' : ''}`}>{over ? '⚠ ' : ''}{h0(Math.abs(Number(cap.spare_hours)))} h</div>
              <div className="text-[11px] text-muted">{over ? 'over capacity' : 'spare (within capacity)'}</div>
            </div>
          </div>
          <p className="mt-2 text-xs text-muted">At 8 weeks: {h0(cap8.capacity_hours)} h against {h0(cap8.plan_hours)} h, <b className="text-bad">{cap8.status}</b> by {h0(-Number(cap8.spare_hours))} h.</p>
        </Card>
        <Card title="Ceiling: spend spare hours on more warm brands [A]" subtitle={`Each extra warm brand costs ${Number(cap.hours_per_extra_warm_brand).toFixed(1)} h (2 h ask + 1 h touch + its share of deal work).`}>
          {over ? <p className="text-sm">No spare hours at {cap.weeks} weeks: the plan is already over capacity, so there is no room for extra warm brands.</p> : (
            <div className="grid grid-cols-2 gap-2 text-center">
              <div className="rounded-lg bg-surface-2 p-2"><div className="num text-xl font-semibold">{Math.round(Number(cap.ceiling_warm_brands))}</div><div className="text-[11px] text-muted">warm brands at {cap.weeks} weeks</div></div>
              <div className="rounded-lg bg-surface-2 p-2"><div className="num text-xl font-semibold">₹{f1(cap.ceiling_cash_lakh)}L</div><div className="text-[11px] text-muted">cash before fest at the ceiling</div></div>
            </div>
          )}
        </Card>
      </div>

      <Card title="Close-rate stress test" subtitle="Runs the same SQL model with the warm close rate changed for all warm opportunities. Nothing is saved.">
        <WhatIf current={closeRate} />
      </Card>

      <Card title="Formula (sponsor_model_v4.py)">
        <pre className="overflow-x-auto rounded-md bg-surface-2 p-3 text-xs leading-relaxed">{`extra qualified = (warm − 44) × 36/44 + inbound × 13/17
opportunities   = 25 + extra × 25/36                 (2025 rate)
                = (36 + extra) × 0.90                 (7-day rule)
old = min(opportunities, 25) ; new = opportunities − old
deals           = old × warm close rate + new × min(0.50, warm close rate) × (1 − 1/25 withdrawal)
avg cash deal   = ₹1,00,000 + (0.25 Gold share × ₹50,000 with the tier ladder)
signed cash     = deals × 20/24 cash share × avg cash deal ; cash before fest = signed cash × pre-fest rate (0.70; 0.85 with upfront terms)
hours (new opportunities) = won × 15.5 h + lost × 7.5 h, won = new × 0.50 × (1 − 1/25)`}</pre>
      </Card>

      <Card title="Assumptions" subtitle="Source: dataset (2025 records) [D], GHC experience, or assumption [A]. Apply writes to the assumptions table (logged in the edit log).">
        <TableWrap>
          <table className="data">
            <thead><tr><th>Assumption</th><th>Value</th><th>Derived from</th><th>Source</th><th>Note</th></tr></thead>
            <tbody>{assumptions.map((a) => <AssumptionRow key={a.key} a={a as never} />)}</tbody>
          </table>
        </TableWrap>
        <div className="mt-3"><Note>The tier-ladder uplift rests on an association in 2025 data (activated deals were larger), not on proof that a Gold tier causes bigger deals.</Note></div>
      </Card>
    </div>
  );
}
