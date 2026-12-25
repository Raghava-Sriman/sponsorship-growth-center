import { rpc } from '@/lib/server/db';
import { parseAsOf, inr, istDate } from '@/lib/format';
import { Card, ErrorBox, Note, PageHeader, SimulatedBadge, Sim, TableWrap } from '@/components/ui';
import { BudgetEdit, CostRow, NewCost } from '@/components/insights';
import { initiativeName } from '@/lib/names';

export const dynamic = 'force-dynamic';
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export default async function Budgets({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const asOf = parseAsOf((await searchParams).asof);
  let d;
  try {
    const [summary, costs, findings] = await Promise.all([rpc<R>('get_budget_summary', { as_of: asOf }), rpc<R>('list_costs'), rpc<R>('get_findings', { as_of: asOf })]);
    d = { summary, costs, coldRaised: String(findings.find((f) => f.key === 'cold_raised')?.text ?? '') };
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  const { summary, costs, coldRaised } = d;
  const camps = summary.filter((s) => s.scope === 'campaign');
  const inits = summary.filter((s) => s.scope === 'initiative');
  const table = (rows: R[], showRaised: boolean) => (
    <TableWrap>
      <table className="data">
        <thead><tr><th>{showRaised ? 'Campaign' : 'Initiative'}</th><th className="r">Budget</th><th className="r">Collateral</th><th className="r">Activation delivery</th>
          <th className="r">Stall</th><th className="r">Travel</th><th className="r">Total cost</th><th className="r">Remaining</th>
          {showRaised && <><th className="r">Raised (confirmed)</th><th className="r">Cost per ₹ confirmed</th><th className="r">Collected before fest [S]</th><th className="r">Cost per ₹ collected [S]</th><th className="r">Fulfilment cost [S]</th><th className="r">Net cash contribution [S]</th></>}<th>Basis</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.scope_id}>
              <td className="font-medium">{r.scope === 'initiative' ? initiativeName(r.scope_id, r.name) : `${r.scope_id} ${r.name}`}</td>
              <td className="r"><BudgetEdit scope={r.scope} scopeId={r.scope_id} value={r.budget_inr} /></td>
              <td className="r">{inr(r.collateral_inr)}</td><td className="r">{inr(r.activation_inr)}</td><td className="r">{inr(r.stall_inr)}</td><td className="r">{inr(r.travel_inr)}</td>
              <td className="r font-semibold">{inr(r.total_cost_inr)}{Number(r.total_cost_inr) > 0 && <Sim />}</td>
              <td className={`r ${Number(r.remaining_inr) < 0 ? 'font-semibold text-bad' : ''}`}>{r.remaining_inr !== null ? inr(r.remaining_inr) : '–'}</td>
              {showRaised && <><td className="r">{inr(r.raised_inr)}</td>
                <td className="r font-semibold">{r.cost_per_rupee_raised !== null ? `₹${Number(r.cost_per_rupee_raised).toFixed(3)}` : Number(r.total_cost_inr) === 0 ? 'unknown (no costs recorded)' : 'nothing raised'}</td>
                <td className="r">{inr(r.collected_inr)}<Sim /></td>
                <td className="r">{r.cost_per_rupee_collected !== null ? `₹${Number(r.cost_per_rupee_collected).toFixed(3)}` : Number(r.total_cost_inr) === 0 ? 'unknown (no costs recorded)' : 'nothing collected'}</td>
                <td className="r">{inr(r.fulfilment_cost_inr)}</td>
                <td className={`r font-semibold ${Number(r.net_cash_contribution_inr) < 0 ? 'text-bad' : ''}`}>{r.net_cash_contribution_inr === null ? 'unknown' : inr(r.net_cash_contribution_inr)}</td></>}
              <td className="text-xs">{r.budget_source === 'assumption' ? <span className="font-semibold text-info">budget [A] model</span> : r.budget_source === 'app' ? 'budget entered' : <span className="font-semibold text-warn">budget simulated</span>}
                {Number(r.total_cost_inr) > 0 && <> · costs <span className="font-semibold text-warn">simulated</span></>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
  return (
    <div className="space-y-5">
      <PageHeader title="Budgets" subtitle={<>Costs in ₹ per campaign and per initiative, as of {istDate(asOf)}. Raised = confirmed value (reported, not cash).</>}><SimulatedBadge /></PageHeader>
      <Note tone="warn">The dataset has no costs or budgets. Seeded amounts are <b>simulated placeholders</b> and labelled so; replace them with real figures below. An edited or added row becomes &ldquo;entered&rdquo;.</Note>
      <Card title="By campaign" subtitle={`Cost per ₹ confirmed = total cost ÷ confirmed value; cost per ₹ collected = total cost ÷ verified cash received before the fest (simulated payments). Net cash contribution = cash collected minus total cost. ${coldRaised}`}>{table(camps, true)}
        <p className="mt-2 text-xs text-muted">Historical ROI: <b>unknown</b>. The dataset has no historical spend, so no 2025 return can be computed. The costs above are simulated [S] placeholders you can replace.</p></Card>
      <Card title="By initiative (2026 bets)" subtitle="Bet budgets are assumptions [A] from the deck: acquisition ₹15,000 = warm intros ₹10,000 + inbound data room ₹5,000; payment terms, 7-day rule and add-ons ₹0. Add-on delivery (~₹10,000 each [A]) is charged against add-on revenue, not this budget.">{table(inits, false)}</Card>
      <Card title="Cost lines" subtitle="Categories: collateral, activation delivery, stall, travel.">
        <TableWrap>
          <table className="data">
            <thead><tr><th>For</th><th>Category</th><th className="r">Amount (₹)</th><th>Basis</th><th>Note</th><th></th></tr></thead>
            <tbody>{costs.map((c) => <CostRow key={c.id} c={c as never} />)}</tbody>
          </table>
        </TableWrap>
        <div className="mt-3 border-t border-line pt-3"><NewCost scopes={summary.map((s) => ({ scope: s.scope, scope_id: s.scope_id, name: s.name }))} /></div>
      </Card>
    </div>
  );
}
