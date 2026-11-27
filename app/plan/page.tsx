import { rpc } from '@/lib/server/db';
import { inr } from '@/lib/format';
import { Card, ErrorBox, Note, PageHeader, TableWrap } from '@/components/ui';
import { ScenarioBars } from '@/components/charts';
import { AssumptionRow } from '@/components/editors';

export const dynamic = 'force-dynamic';
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const fmt1 = (v: unknown) => Number(v).toFixed(1);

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
  return (
    <div className="space-y-5">
      <PageHeader title="2026 plan: cash collected before the fest"
        subtitle="Computed live in SQL (plan_2026) from the assumptions table, a line-for-line port of sponsor_model_2026.py. Edit an assumption and the plan recalculates." />

      <div className="grid gap-4 lg:grid-cols-[1fr_1.1fr]">
        <Card title="Rs lakh collected before the fest" subtitle="Each bet is stacked on the one before it.">
          <ScenarioBars rows={plan.map((p) => ({
            label: p.scenario, value: Number(p.collected_lakh), highlight: [1, 2, 6].includes(Number(p.step)),
            detail: `${fmt1(p.deals)} deals → ${fmt1(p.cash_deals)} cash deals × ${inr(p.avg_cash_deal_inr)} avg × ${p.prefest_rate} collected before the fest. Uses ${p.assumptions_used}`,
          }))} />
        </Card>
        <Card title="2025 vs base vs stretch">
          <TableWrap>
            <table className="data">
              <thead><tr><th>Stage</th>{cols.map((c) => <th key={c?.step} className="r">{c?.scenario}</th>)}</tr></thead>
              <tbody>
                <tr><td>Warm brands worked</td>{cols.map((c) => <td key={c?.step} className="r">{fmt1(c?.warm_brands)}</td>)}</tr>
                <tr><td>Qualified</td>{cols.map((c) => <td key={c?.step} className="r">{fmt1(c?.qualified)}</td>)}</tr>
                <tr><td>Opportunities</td>{cols.map((c) => <td key={c?.step} className="r">{fmt1(c?.opportunities)}</td>)}</tr>
                <tr><td>Signed deals</td>{cols.map((c) => <td key={c?.step} className="r">{fmt1(c?.deals)}</td>)}</tr>
                <tr><td>Cash deals</td>{cols.map((c) => <td key={c?.step} className="r">{fmt1(c?.cash_deals)}</td>)}</tr>
                <tr><td>Average cash deal</td>{cols.map((c) => <td key={c?.step} className="r">{inr(c?.avg_cash_deal_inr)}</td>)}</tr>
                <tr><td>Signed cash</td>{cols.map((c) => <td key={c?.step} className="r">Rs {(Number(c?.signed_cash_inr) / 1e5).toFixed(1)}L</td>)}</tr>
                <tr><td>Collected before fest (rate)</td>{cols.map((c) => <td key={c?.step} className="r">{c?.prefest_rate}</td>)}</tr>
                <tr className="font-semibold"><td>Cash before fest</td>{cols.map((c) => <td key={c?.step} className="r">Rs {fmt1(c?.collected_lakh)}L</td>)}</tr>
              </tbody>
            </table>
          </TableWrap>
        </Card>
      </div>

      <Card title="Formula">
        <pre className="overflow-x-auto rounded-md bg-surface-2 p-3 text-xs leading-relaxed">{`qualified     = warm_brands × qualified_rate
opportunities = qualified × q_to_opp            (2025 rate for the 2025 estimate, plan rate otherwise)
existing      = min(opportunities, existing_opportunities) × close_rate_existing
new           = (max(opportunities − existing_opportunities, 0) × close_rate_new + extra CSR deals) × (1 − withdrawal_rate)
deals         = existing + new                  (withdrawal applies to NEW deals only)
cash deals    = deals × cash_share
avg cash deal = avg_cash_deal + upsell_share × upsell_amount
collected     = cash deals × avg cash deal × pre-fest collection rate`}</pre>
      </Card>

      <Card title="Assumptions" subtitle="Source: dataset (2025 records), GHC experience, or assumption. Apply writes to the assumptions table.">
        <TableWrap>
          <table className="data">
            <thead><tr><th>Assumption</th><th>Value</th><th>Derived from</th><th>Source</th><th>Note</th></tr></thead>
            <tbody>{assumptions.map((a) => <AssumptionRow key={a.key} a={a as never} />)}</tbody>
          </table>
        </TableWrap>
        <div className="mt-3"><Note>The activation-bundle uplift rests on an association in 2025 data (activated deals were larger), not on proof that bundles cause bigger deals.</Note></div>
      </Card>
    </div>
  );
}
