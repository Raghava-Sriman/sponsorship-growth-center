import { rpc } from '@/lib/server/db';
import { inr } from '@/lib/format';
import { Card, ErrorBox, Note, PageHeader, TableWrap } from '@/components/ui';
import { ScenarioBars } from '@/components/charts';
import { AssumptionRow } from '@/components/editors';
import WhatIf from '@/components/WhatIf';

export const dynamic = 'force-dynamic';
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const f1 = (v: unknown) => Number(v).toFixed(1);

export default async function Plan() {
  let d;
  try {
    const [plan, assumptions] = await Promise.all([rpc<R>('plan_2026'), rpc<R>('get_assumptions')]);
    d = { plan, assumptions };
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  const { plan, assumptions } = d;
  const pick = (step: number) => plan.find((p) => Number(p.step) === step);
  const cols = [pick(1), pick(2), pick(6)];
  const closeRate = Number(assumptions.find((a) => a.key === 'close_rate_existing')?.value ?? 0.96);
  return (
    <div className="space-y-5">
      <PageHeader title="2026 plan: cash collected before the fest"
        subtitle="Computed live in SQL (plan_2026) from the assumptions table: an exact port of sponsor_model_v3.py. Edit an assumption and the plan recalculates." />

      <div className="grid gap-4 lg:grid-cols-[1fr_1.1fr]">
        <Card title="₹ lakh collected before the fest" subtitle="Each bet is stacked on the one before it; the bar label is the running total.">
          <ScenarioBars rows={plan.map((p) => ({
            label: `${p.scenario}${p.contribution_lakh !== null ? `  (+${f1(p.contribution_lakh)})` : ''}`,
            value: Number(p.collected_lakh), highlight: [1, 2, 6].includes(Number(p.step)),
            detail: `${f1(p.deals)} deals → ${f1(p.cash_deals)} cash deals × ${inr(p.avg_cash_deal_inr)} avg = signed ₹${f1(p.signed_cash_lakh)}L × ${p.prefest_rate} collected before the fest. Uses ${p.assumptions_used}`,
          }))} />
          <table className="data mt-3">
            <thead><tr><th>Bet</th><th className="r">Adds (₹ lakh)</th><th className="r">Running total</th></tr></thead>
            <tbody>
              {plan.filter((p) => p.contribution_lakh !== null).map((p) => (
                <tr key={p.step}><td>{p.scenario.replace('+ ', '').replace('Base: ', '').replace('Stretch: + ', '')}</td>
                  <td className="r font-semibold">+{f1(p.contribution_lakh)}</td><td className="r">₹{f1(p.collected_lakh)}L</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title="2025 vs base vs stretch">
          <TableWrap>
            <table className="data">
              <thead><tr><th>Stage</th>{cols.map((c) => <th key={c?.step} className="r">{c?.scenario}</th>)}</tr></thead>
              <tbody>
                <tr><td>Warm brands worked</td>{cols.map((c) => <td key={c?.step} className="r">{f1(c?.warm_brands)}</td>)}</tr>
                <tr><td>Qualified (incl. F&B package)</td>{cols.map((c) => <td key={c?.step} className="r">{f1(c?.qualified)}</td>)}</tr>
                <tr><td>Opportunities</td>{cols.map((c) => <td key={c?.step} className="r">{f1(c?.opportunities)}</td>)}</tr>
                <tr><td>Signed deals</td>{cols.map((c) => <td key={c?.step} className="r">{f1(c?.deals)}</td>)}</tr>
                <tr><td>Cash deals</td>{cols.map((c) => <td key={c?.step} className="r">{f1(c?.cash_deals)}</td>)}</tr>
                <tr><td>Average cash deal</td>{cols.map((c) => <td key={c?.step} className="r">{inr(c?.avg_cash_deal_inr)}</td>)}</tr>
                <tr><td>Signed cash</td>{cols.map((c) => <td key={c?.step} className="r">₹{f1(c?.signed_cash_lakh)}L</td>)}</tr>
                <tr><td>Collected before fest (rate)</td>{cols.map((c) => <td key={c?.step} className="r">{c?.prefest_rate}</td>)}</tr>
                <tr className="font-semibold"><td>Cash before fest</td>{cols.map((c) => <td key={c?.step} className="r">₹{f1(c?.collected_lakh)}L</td>)}</tr>
              </tbody>
            </table>
          </TableWrap>
        </Card>
      </div>

      <Card title="What if the warm close rate is lower?" subtitle="Runs the same SQL model with one assumption changed. Nothing is saved.">
        <WhatIf current={closeRate} />
      </Card>

      <Card title="Formula (sponsor_model_v3.py)">
        <pre className="overflow-x-auto rounded-md bg-surface-2 p-3 text-xs leading-relaxed">{`F&B qualified = engaged F&B brands × F&B qualify rate            (only with the F&B package)
opportunities = 25 + (warm − 44) × QR × q2o + F&B qualified × q2o  (2025 rate)
              = (warm × QR + F&B qualified) × q2o                  (7-day rule rate)
old = min(opportunities, 25) ; new = opportunities − old
deals         = old × warm close rate + new × min(new-brand rate, warm close rate) × (1 − withdrawal)
avg cash deal = ₹1,00,000 + (Gold share × Gold uplift with the tier ladder)
signed cash   = deals × cash share × avg cash deal ; cash before fest = signed cash × pre-fest rate`}</pre>
      </Card>

      <Card title="Assumptions" subtitle="Source: dataset (2025 records), GHC experience, or assumption. Apply writes to the assumptions table (logged in the edit log).">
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
