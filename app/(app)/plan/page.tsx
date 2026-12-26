import { rpc } from '@/lib/server/db';
import { inr, lakh, pct, CASH_DEFINITION } from '@/lib/format';
import { Card, ErrorBox, Note, PageHeader, Pill, SimulatedBadge, TableWrap } from '@/components/ui';
import { ScenarioBars } from '@/components/charts';
import { AssumptionRow } from '@/components/editors';
import WhatIf from '@/components/WhatIf';

export const dynamic = 'force-dynamic';
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const f1 = (v: unknown) => Number(v).toFixed(1);
const h0 = (v: unknown) => Math.round(Number(v)).toLocaleString('en-IN');
const score = (v: unknown) => String(Number(Number(v).toPrecision(2)));
const L = (v: unknown) => `₹${f1(v)}L`;
const TAG: Record<string, string> = { dataset: '[D]', 'GHC experience': '[G]', 'previous fest sponsorship experience': '[G]', assumption: '[A]' };

const FUNNEL_COLS = ['2025', 'Low', 'Base', 'Stretch'];
const NORTH_STAR = CASH_DEFINITION;

export default async function Plan({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]?.[0] : sp[k]) as string | undefined;
  const wRaw = Number(one('weeks'));
  const weeks = Number.isFinite(wRaw) && wRaw >= 1 && wRaw <= 30 ? Math.round(wRaw) : null;
  const tRaw = Number(one('terms'));
  const terms = Number.isFinite(tRaw) && tRaw >= 0 && tRaw <= 90 ? Math.round(tRaw) : null;
  let d;
  try {
    const [scen, plan, assumptions, bets, cap, cap8, tiers, termsTest, termsCustom, roles, renewal60, policy] = await Promise.all([
      rpc<R>('plan_scenarios'), rpc<R>('plan_2026'), rpc<R>('get_assumptions'), rpc<R>('plan_bets'),
      rpc<R>('plan_capacity', weeks ? { p_weeks: weeks } : {}), rpc<R>('plan_capacity', { p_weeks: 8 }),
      rpc<R>('get_tier_inventory', {}), rpc<R>('get_payment_terms_test', {}),
      terms !== null ? rpc<R>('get_payment_terms_test', { p_days: terms }) : Promise.resolve([] as R[]),
      rpc<R>('get_team_roles'), rpc<R>('plan_scenarios', { p_overrides: { close_rate_existing: 0.6 } }),
      rpc<R>('get_payment_policy_test'),
    ]);
    d = { scen, plan, assumptions, bets, cap: cap[0], cap8: cap8[0], tiers, termsTest, termsCustom, roles, renewal60, policy: policy[0] };
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  const { scen, plan, assumptions, bets, cap, cap8, tiers, termsTest, termsCustom, roles, renewal60, policy } = d;
  const a = Object.fromEntries(assumptions.map((x) => [x.key, x]));
  const av = (k: string) => Number(a[k]?.value);
  const sc = (k: string) => scen.find((s) => s.scenario === k) ?? {};
  const chosen = bets.filter((b) => b.chosen);
  const over = cap.over_capacity === true;
  const stretch = sc('Stretch');
  const addons = Number(stretch.deals) * av('addon_attach_rate');
  const terms2026 = termsTest.find((t) => Number(t.terms_days) === av('payment_terms_2026_days'));
  const stretchAt60 = renewal60.find((s) => s.scenario === 'Stretch');
  const byScen = (name: string) => sc(name);
  return (
    <div className="space-y-5">
      <PageHeader title="2026 plan: cash received before the fest"
        subtitle={<>Next year&rsquo;s plan, recalculated from editable assumptions. Every number is a plan figure. Tags: [D] dataset, [G] previous fest sponsorship experience, [A] assumption, [S] simulated.</>} />

      <section className="border-b border-line pb-4" aria-label="Recommendation">
        <h2 className="text-lg font-semibold">Plan on the Base case: {L(sc('Base').collected_lakh)} in the bank before the fest.</h2>
        <p className="mt-1 max-w-3xl text-sm">Treat the Stretch ({L(stretch.collected_lakh)}) as upside, not a budget: it assumes last year&rsquo;s sponsors renew at {pct(av('close_rate_existing'))}. The team should still be able to manage if only the Low case ({L(sc('Low').collected_lakh)}) comes in.</p>
        <dl className="mt-3 grid grid-cols-3 gap-4">
          {['Low', 'Base', 'Stretch'].map((n) => (
            <div key={n}><dt className="text-xs text-muted">{n}</dt><dd className="num text-2xl font-semibold">{L(sc(n).collected_lakh)}</dd><dd className="text-xs text-muted">{f1(sc(n).deals)} deals</dd></div>
          ))}
        </dl>
      </section>
      <details className="border-t border-line pt-2">
        <summary className="cursor-pointer py-1 text-sm font-semibold">The scenarios and their rules</summary>
        <div className="mt-3 space-y-5">
      <Card tour="plan-scenarios" title="Scenarios: expected cash before the fest (signed cash in brackets)" subtitle="Change any assumption below and every number on this page recalculates.">
        <TableWrap>
          <table className="data">
            <thead><tr><th>Scenario</th><th>Rule</th><th className="r">Proposals</th><th className="r">Signed deals</th><th className="r">Avg cash deal</th><th className="r">Signed cash</th><th className="r">Cash before fest</th></tr></thead>
            <tbody>
              {scen.map((s) => (
                <tr key={s.scenario} className={s.scenario === 'Base' ? 'font-semibold' : ''}>
                  <td>{s.label}{s.scenario === 'Stretch' && <Pill tone="warn">depends on the renewal rate</Pill>}</td>
                  <td className="text-xs">{s.close_rule}{/70% collected/.test(String(s.close_rule)) && <> [G]</>}</td>
                  <td className="r">{f1(s.opportunities)}</td>
                  <td className="r">{f1(s.deals)}</td>
                  <td className="r">{inr(s.avg_cash_deal_inr)}</td>
                  <td className="r">({L(s.signed_cash_lakh)})</td>
                  <td className="r text-base font-semibold">{L(s.collected_lakh)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        <div className="mt-3"><Note tone="warn">
          <b>Renewal-rate assumption.</b> The stretch assumes 2025 rates repeat: the first {av('existing_opportunities')} deals (renewals and repeat-type warm deals)
          close at {pct(av('close_rate_existing'))} {TAG[a.close_rate_existing?.source]} and new ones at {pct(av('close_rate_new'))} {TAG[a.close_rate_new?.source]}.
          If renewals close at 60% instead, the stretch falls from {L(stretch.collected_lakh)} to <b>{L(stretchAt60?.collected_lakh)}</b>. The 2025 row is modelled: 2025 has no payment records.
        </Note></div>
      </Card>

        </div>
      </details>
      <details className="border-t border-line pt-2">
        <summary className="cursor-pointer py-1 text-sm font-semibold">The funnel, stage by stage</summary>
        <div className="mt-3 space-y-5">
      <Card tour="plan-funnel" title="2026 funnel: 2025, low, base and stretch" subtitle="The same model, one row per funnel stage; counts are rounded and the unrounded deals are shown under Signed. Conversations = prospects x 39/44 positive replies [D]; proposals = the model's opportunities.">
        <TableWrap>
          <table className="data" data-testid="plan-funnel">
            <thead><tr><th>Stage</th>{FUNNEL_COLS.map((c) => <th key={c} className="r">{c === '2025' ? '2025 full season (modelled)' : c}</th>)}</tr></thead>
            <tbody>
              {([
                ['Prospects (warm + inbound brands only; cold excluded)', 'prospects', 0], ['Conversations (positive replies)', 'conversations', 0], ['Qualified', 'qualified', 0],
                ['Proposals', 'opportunities', 0], ['Signed', 'deals', 0],
              ] as [string, string, number][]).map(([lbl, k]) => (
                <tr key={lbl}><td>{lbl}</td>{FUNNEL_COLS.map((c) => <td key={c} className="r">{Math.round(Number(byScen(c)?.[k] ?? 0))}{lbl === 'Signed' && <span className="ml-1 text-[10px] font-normal text-muted" title="unrounded">({f1(byScen(c)?.deals)})</span>}</td>)}</tr>
              ))}
              <tr><td>Signed cash</td>{FUNNEL_COLS.map((c) => <td key={c} className="r">{L(byScen(c)?.signed_cash_lakh)}</td>)}</tr>
              <tr className="font-semibold"><td>Cash before fest</td>{FUNNEL_COLS.map((c) => <td key={c} className="r">{L(byScen(c)?.collected_lakh)}</td>)}</tr>
            </tbody>
          </table>
        </TableWrap>
        <p className="mt-2 text-xs text-muted" data-testid="funnel-formulas"><b>Signed:</b> low = {f1(byScen('Low').opportunities)} proposals × 40% × 0.96 = {f1(byScen('Low').deals)}; base = {Math.round(Number(byScen('Base').opportunities))} × 60% × 0.96 = {f1(byScen('Base').deals)}; stretch = 25 × 96% + 24 × 50% × 0.96 = {f1(byScen('Stretch').deals)} (the 0.96 is 1 less the 1-in-25 withdrawal rate [D]).</p>
        <p className="mt-1 text-[11px] text-muted">Cash before fest is the north star: {NORTH_STAR}</p>
      </Card>

        </div>
      </details>
      <details className="border-t border-line pt-2">
        <summary className="cursor-pointer py-1 text-sm font-semibold">Which bets get there</summary>
        <div className="mt-3 space-y-5">
      <div className="grid gap-4 lg:grid-cols-[1fr_1.1fr]">
        <Card title="Stacked contributions to the stretch [A]" subtitle="Each bet stacked on the one before it, in the model's order.">
          <ScenarioBars rows={plan.map((p) => ({
            label: `${p.scenario}${p.contribution_lakh !== null ? `  (+${f1(p.contribution_lakh)})` : ''}`,
            value: Number(p.collected_lakh), highlight: [1, 6].includes(Number(p.step)),
            detail: `${f1(p.deals)} deals → ${f1(p.cash_deals)} cash deals × ${inr(p.avg_cash_deal_inr)} avg = signed ₹${f1(p.signed_cash_lakh)}L × ${p.prefest_rate} before the fest. Uses ${p.assumptions_used}`,
          }))} />
        </Card>
        <Card title="Each bet on its own: score = standalone ₹ lakh × confidence" subtitle="Standalone = the bet alone vs the base pipeline with the 7-day rule (the 7-day rule vs 2025). Confidence: high 1.0, medium 0.7, low-medium 0.5, low 0.4.">
          <TableWrap>
            <table className="data">
              <thead><tr><th>Bet</th><th className="r">Standalone</th><th className="r">Confidence</th><th className="r">Score</th><th className="r">Hours</th><th className="r">Budget [A]</th></tr></thead>
              <tbody>
                {bets.map((b) => (
                  <tr key={b.id} className={b.chosen ? '' : 'text-muted'}>
                    <td>{b.chosen ? `${b.sort}. ` : ''}{b.name} {!b.chosen && <Pill>not chosen</Pill>}</td>
                    <td className="r font-semibold">+{L(b.adds_lakh)}</td>
                    <td className="r">{b.confidence_label} ({Number(b.confidence).toFixed(1)})</td>
                    <td className="r font-semibold">{score(b.score)}</td>
                    <td className="r">{h0(b.hours)} h</td>
                    <td className="r">{inr(b.budget_inr)}</td>
                  </tr>
                ))}
                <tr className="font-semibold"><td>Chosen bets</td><td /><td /><td /><td className="r">{h0(cap.bet_hours)} h</td><td className="r">{inr(chosen.reduce((s, b) => s + Number(b.budget_inr), 0))}</td></tr>
              </tbody>
            </table>
          </TableWrap>
        </Card>
      </div>

        </div>
      </details>
      <details className="border-t border-line pt-2">
        <summary className="cursor-pointer py-1 text-sm font-semibold">Team hours and limits</summary>
        <div className="mt-3 space-y-5">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Team hours vs capacity [A]" subtitle={`Capacity = weeks × ${cap.people} people × ${cap.hours_per_week} h. Pipeline = 44 warm brands × 1 h + 24 signed × 15.5 h [G] + 1 lost × 7.5 h [G] (effort per deal from previous fest sponsorship experience); team of ${cap.people} [A].`}>
          <form className="mb-3 flex flex-wrap items-center gap-2 text-sm" method="get">
            <label htmlFor="weeks">Weeks of selling</label>
            <input id="weeks" name="weeks" className="w-16 text-right" inputMode="numeric" defaultValue={String(cap.weeks)} />
            <button className="rounded-md bg-accent-strong px-3 py-1.5 text-xs font-semibold text-white">Recalculate</button>
            {[12, 8].map((w) => <a key={w} className="rounded-md border border-line px-2 py-1 text-xs" href={`?weeks=${w}`}>{w} weeks</a>)}
          </form>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-surface-2 p-2"><div className="num text-xl font-semibold">{h0(cap.plan_hours)} h</div><div className="text-[11px] text-muted">{h0(cap.base_hours)} pipeline + {h0(cap.bet_hours)} bets</div></div>
            <div className="rounded-lg bg-surface-2 p-2"><div className="num text-xl font-semibold">{h0(cap.capacity_hours)} h</div><div className="text-[11px] text-muted">{cap.weeks} wk × {cap.people} × {cap.hours_per_week} h</div></div>
            <div className={`rounded-lg p-2 ${over ? 'bg-bad-bg' : 'bg-surface-2'}`}>
              <div className={`num text-xl font-semibold ${over ? 'text-bad' : ''}`}>{over ? '⚠ ' : ''}{h0(Math.abs(Number(cap.spare_hours)))} h</div>
              <div className="text-[11px] text-muted">{over ? 'over capacity' : 'spare (within capacity)'}</div>
            </div>
          </div>
          <p className="mt-2 text-xs text-muted">At 8 weeks: {h0(cap8.capacity_hours)} h against {h0(cap8.plan_hours)} h, <b className="text-bad">{cap8.status}</b> by {h0(-Number(cap8.spare_hours))} h.</p>
        </Card>
        <Card title="Ceiling = min(inventory, team hours) [A]" subtitle="Inventory: the stretch with unlimited warm brands, capped at the sponsor slots. Hours: spare hours spent on extra warm brands.">
          {over ? <p className="text-sm">No spare hours at {cap.weeks} weeks: the plan is already over capacity.</p> : (
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className={`rounded-lg p-2 ${cap.binding === 'inventory' ? 'bg-warn-bg' : 'bg-surface-2'}`}><div className="num text-xl font-semibold">{L(cap.inventory_ceiling_lakh)}</div><div className="text-[11px] text-muted">inventory ({h0(cap.inventory_slots)} slots)</div></div>
              <div className={`rounded-lg p-2 ${cap.binding === 'hours' ? 'bg-warn-bg' : 'bg-surface-2'}`}><div className="num text-xl font-semibold">{L(cap.ceiling_cash_lakh)}</div><div className="text-[11px] text-muted">team hours ({Math.round(Number(cap.ceiling_warm_brands))} warm brands)</div></div>
              <div className="rounded-lg border-2 border-accent p-2"><div className="num text-xl font-semibold">{L(cap.ceiling_lakh)}</div><div className="text-[11px] text-muted">ceiling ({cap.binding} binds)</div></div>
            </div>
          )}
          <p className="mt-2 text-xs text-muted">Each extra warm brand costs {Number(cap.hours_per_extra_warm_brand).toFixed(1)} h (2 h ask + 1 h touch + its share of deal work).</p>
        </Card>
      </div>

        </div>
      </details>
      <details className="border-t border-line pt-2">
        <summary className="cursor-pointer py-1 text-sm font-semibold">Offer, budget, team and payment terms</summary>
        <div className="mt-3 space-y-5">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Offer: tiers and inventory [A]" subtitle="Gold and Title carry category exclusivity: the app refuses a second Gold/Title sponsor from the same industry. Assign tiers on the Pipeline page.">
          <TableWrap>
            <table className="data">
              <thead><tr><th>Tier</th><th className="r">Price</th><th>Slots</th><th className="r">Used</th><th>Exclusive</th><th>Industries</th></tr></thead>
              <tbody>
                {tiers.map((t) => (
                  <tr key={t.tier}><td className="font-medium">{t.tier}<div className="text-[11px] text-muted">{t.note}</div></td>
                    <td className="r">{inr(t.price_inr)}</td><td className="text-xs">{t.pool_slots} ({t.slot_pool})</td>
                    <td className="r">{t.assigned}</td><td>{t.exclusive ? 'yes' : 'no'}</td><td className="text-xs">{t.industries ?? '–'}</td></tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <p className="mt-2 text-xs text-muted">{tiers[0]?.total_used ?? 0} of {h0(tiers[0]?.total_slots)} sponsor slots used. Outcome add-on: +{inr(av('addon_price'))} tied to a sponsor goal, bought by {pct(av('addon_attach_rate'))} of deals [A].</p>
        </Card>
        <Card title="Budget [A]" subtitle="Acquisition budget, and add-on delivery charged against add-on revenue.">
          <table className="data">
            <tbody>
              <tr><td>Warm-intro engine (travel)</td><td className="r">{inr(chosen.find((b) => b.id === 'B3')?.budget_inr)}</td></tr>
              <tr><td>Inbound data room</td><td className="r">{inr(chosen.find((b) => b.id === 'B5')?.budget_inr)}</td></tr>
              <tr><td>Payment terms, 7-day rule, add-ons</td><td className="r">₹0</td></tr>
              <tr className="font-semibold"><td>Acquisition budget</td><td className="r">{inr(chosen.reduce((s, b) => s + Number(b.budget_inr), 0))}</td></tr>
            </tbody>
          </table>
          <p className="mt-2 text-xs">Add-ons in the stretch: {f1(addons)} add-ons × {inr(av('addon_price'))} = <b>{inr(addons * av('addon_price'))}</b> gross revenue,
            less ~{inr(av('addon_delivery_cost'))} delivery each = {inr(addons * av('addon_delivery_cost'))}, charged to that revenue (net {inr(addons * (av('addon_price') - av('addon_delivery_cost')))}).
            The model counts add-ons gross, as v5 does. Edit bet budgets on the Campaigns page.</p>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Team of 10 [A]" subtitle="Who owns what in 2026. Initiative owners on the Initiatives page.">
          <table className="data">
            <thead><tr><th>Role</th><th className="r">People</th><th>Owns</th></tr></thead>
            <tbody>{roles.map((r) => <tr key={r.role}><td className="font-medium">{r.role}</td><td className="r">{r.people}</td><td className="text-xs">{r.owns}</td></tr>)}
              <tr className="font-semibold"><td>Total</td><td className="r">{roles.reduce((s, r) => s + Number(r.people), 0)}</td><td /></tr></tbody>
          </table>
        </Card>
        <Card title="Payment terms" right={<SimulatedBadge />}
          subtitle={`2026 default: net-${av('payment_terms_2026_days')} with a sign-by date of T-${av('sign_by_days_before')} [A]. The 2025 history (simulated payments) uses 21 days. Test: 2025 signing dates, invoice on confirmation, paid on the due date.`}>
          <table className="data">
            <thead><tr><th>Terms</th><th className="r">Received before 12 Apr 10:00 [S]</th><th className="r">Share of ₹20.0L signed cash</th><th className="r">Deals paid in time</th></tr></thead>
            <tbody>
              {[...termsTest, ...termsCustom.filter((c) => !termsTest.some((t) => t.terms_days === c.terms_days))].map((t) => (
                <tr key={t.terms_days} className={Number(t.terms_days) === av('payment_terms_2026_days') ? 'font-semibold' : ''}>
                  <td>{t.terms_days} days{Number(t.terms_days) === 21 ? ' (2025 history)' : ''}{Number(t.terms_days) === av('payment_terms_2026_days') ? ' (2026 default)' : ''}</td>
                  <td className="r">{lakh(t.received_before_event_inr, 2).replace(/0L$/, 'L')}</td>
                  <td className="r">{pct(t.share)}</td><td className="r">{t.deals_paid_before} of {t.deals}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <form className="mt-2 flex flex-wrap items-center gap-2 text-sm" method="get">
            <label htmlFor="terms">Try terms (days)</label>
            <input id="terms" name="terms" className="w-16 text-right" inputMode="numeric" defaultValue={terms ?? ''} />
            <button className="rounded-md bg-accent-strong px-3 py-1.5 text-xs font-semibold text-white">Test</button>
          </form>
          <p className="mt-2 text-xs text-muted">At net-{av('payment_terms_2026_days')}, {pct(terms2026?.share)} of 2025 cash would have arrived before the fest. {terms2026?.signed_by_sign_by} of 20 cash deals were signed by T-35 in 2025.
            Change the 2026 terms or sign-by date in the assumptions table.</p>
          {policy && <p className="mt-2 text-xs text-muted"><b>Policy test:</b> sign-by target T-35, invoice on signing, net-14, and deals signed after T-35 move to net-7. On the 2025 signing dates {pct(policy.share)} of cash value falls due before the fest (flat net-14: {pct(policy.flat14_share)}; flat 21 days: {pct(policy.flat21_share)}). {policy.late_deals} of {policy.deals} cash deals ({lakh(policy.late_value_inr, 2).replace(/0L$/, 'L')}) signed after T-35, which is why outreach starts at T-100. <b>The plan counts on 85% received, not 100%</b>, even though 100% falls due: some sponsors refuse net-7 or pay late. Simulated payments.</p>}
        </Card>
      </div>

        </div>
      </details>
      <details id="try" open={sp.try === '1'} className="scroll-mt-4 border-t border-line pt-2">
        <summary className="cursor-pointer py-1 text-sm font-semibold">Try a change (nothing is saved)</summary>
        <div className="mt-3 space-y-5">
      <Card title="What-if (nothing saved)" subtitle="Runs the same SQL model with one input changed.">
        <WhatIf base={av('close_rate_base')} renewal={av('close_rate_existing')} />
      </Card>

        </div>
      </details>
      <details className="border-t border-line pt-2">
        <summary className="cursor-pointer py-1 text-sm font-semibold">Formula and assumptions</summary>
        <div className="mt-3 space-y-5">
      <Card title="Formula">
        <pre className="overflow-x-auto rounded-md bg-surface-2 p-3 text-xs leading-relaxed">{`extra qualified = (warm − 44) × 36/44 + inbound × 13/17
opportunities   = 25 + extra × 25/36                       (2025 rate)
                = (36 + extra) × 0.90                       (7-day rule)
signed deals    = proposals × close × (1 − 1/25)        Low (40%) and Base (60%): one close rate
                = old × 96% + (proposals − old) × 50% × (1 − 1/25), old = min(proposals, 25)   2025 and Stretch
deals           = min(deals, 40 slots)                      inventory ceiling only
avg cash deal   = ₹1,00,000 + (25% × ₹50,000 with outcome add-ons)
signed cash     = deals × 20/24 × avg cash deal ; cash before fest = signed cash × 60% / 70% / 85%`}</pre>
      </Card>

      <Card title="Assumptions" subtitle="Source: dataset [D], previous fest sponsorship experience [G], or assumption [A]. Apply writes to the assumptions table (logged in the edit log).">
        <TableWrap>
          <table className="data">
            <thead><tr><th>Assumption</th><th>Value</th><th>Derived from</th><th>Source</th><th>Note</th></tr></thead>
            <tbody>{assumptions.map((x) => <AssumptionRow key={x.key} a={x as never} />)}</tbody>
          </table>
        </TableWrap>
      </Card>
        </div>
      </details>
    </div>
  );
}
