// Milestone 1 tests: seed + SQL metric functions against the expected values.
// Default: fresh in-memory PGlite seeded from data/Sponsor_Dataset.xlsx.
// TEST_TARGET=remote runs the same assertions against Supabase (edits are wrapped in a transaction and rolled back).
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local', quiet: true });
import { connect, seedDatabase } from '../scripts/lib/db.mjs';

const TARGET = process.env.TEST_TARGET || 'local';
const D = '2025-04-20';
let db;
let seedReport;

const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const all = async (sql, params) => (await db.query(sql, params)).rows;
const num = (v) => Number(v);

before(async () => {
  db = await connect(TARGET);
  if (TARGET === 'local') seedReport = await seedDatabase(db);
});
after(async () => db && (await db.close()));

describe('seed: blank rows dropped, duplicates removed on stable IDs', () => {
  const expected = {
    sponsor_interactions: 950, brand_qualification: 433, opportunity_history: 228,
    brands: 180, sponsor_contacts: 270, sponsor_campaigns: 6, partner_opportunities: 58,
    sponsor_activations: 3, targets: 2, event: 1,
  };
  test('raw -> deduplicated counts (953->950, 434->433, 230->228)', { skip: TARGET !== 'local' }, () => {
    const r = Object.fromEntries(seedReport.map((x) => [x.table, x]));
    assert.equal(r.sponsor_interactions.rows_with_id, 953);
    assert.equal(r.sponsor_interactions.after_dedupe, 950);
    assert.equal(r.brand_qualification.rows_with_id, 434);
    assert.equal(r.brand_qualification.after_dedupe, 433);
    assert.equal(r.opportunity_history.rows_with_id, 230);
    assert.equal(r.opportunity_history.after_dedupe, 228);
  });
  for (const [t, n] of Object.entries(expected)) {
    test(`${t} has ${n} source rows`, async () => {
      const where = ['brand_qualification', 'opportunity_history'].includes(t) ? `where recorded_by = 'dataset'` : '';
      assert.equal(num((await one(`select count(*) n from ${t} ${where}`)).n), n);
    });
  }
  test('all 12 sheets imported', async () => {
    assert.equal(num((await one('select count(*) n from read_me')).n), 8);
    assert.equal(num((await one('select count(*) n from field_guide')).n), 87);
  });
});

describe(`expected values as of ${D}`, () => {
  test('targets: revised plan 55 / 28; actual 60 qualified, 24 confirmed', async () => {
    const t = await one('select * from get_targets($1)', [D]);
    assert.equal(t.target_version, 'Sponsor revised plan');
    assert.equal(num(t.qualified_goal), 55);
    assert.equal(num(t.partnerships_goal), 28);
    assert.equal(num(t.qualified_actual), 60);
    assert.equal(num(t.partnerships_actual), 24);
  });
  test('funnel: 180 prospects, 74 positive, 60 qualified, 58 opps, 24 confirmed, Rs 22.4L (20L cash, 2.4L in-kind)', async () => {
    const f = await one('select * from get_funnel($1)', [D]);
    assert.equal(num(f.prospects), 180);
    assert.equal(num(f.positive_reply_brands), 74);
    assert.equal(num(f.qualified_brands), 60);
    assert.equal(num(f.opportunities), 58);
    assert.equal(num(f.confirmed), 24);
    assert.equal(num(f.confirmed_value_inr), 2240000);
    assert.equal(num(f.confirmed_cash_inr), 2000000);
    assert.equal(num(f.confirmed_in_kind_inr), 240000);
    assert.equal(num(f.proposals), 46);
    assert.equal(num(f.meeting_held_brands), 60);
  });
  test('18 qualified brands have no opportunity; 12 from SC02/SC04/SC05', async () => {
    const rows = await all('select * from list_idle_qualified($1)', [D]);
    assert.equal(rows.length, 18);
    assert.equal(rows.filter((r) => ['SC02', 'SC04', 'SC05'].includes(r.sponsor_campaign_id)).length, 12);
    assert.equal(rows.filter((r) => r.kind === 'warm').length, 12);
  });
  test('0 confirmed from SC01, SC03, SC06', async () => {
    for (const c of ['SC01', 'SC03', 'SC06']) {
      assert.equal(num((await one('select confirmed from get_funnel($1, $2)', [D, c])).confirmed), 0, c);
    }
  });
  test('166 follow-up touches (2nd+ outreach to same contact), 0 positive replies', async () => {
    const f = await one('select * from get_follow_up_summary($1)', [D]);
    assert.equal(num(f.follow_up_sends), 166);
    assert.equal(num(f.follow_up_positive), 0);
  });
  test('reply rate by touch: 2 and 3+ have 0 positive replies', async () => {
    const rows = await all('select * from get_reply_rates_by_touch($1)', [D]);
    const by = Object.fromEntries(rows.map((r) => [r.touch, r]));
    assert.equal(num(by['1'].sends), 156);
    assert.equal(num(by['2'].sends) + num(by['3+'].sends), 166);
    assert.equal(num(by['2'].positive_replies) + num(by['3+'].positive_replies), 0);
  });
  test('6 of 7 lost opportunities had the ask raised from Rs 1,25,000 to Rs 1,35,000', async () => {
    const rows = await all('select * from get_lost_deal_pricing($1)', [D]);
    assert.equal(rows.length, 7);
    const raised = rows.filter((r) => r.ask_raised && num(r.first_ask_inr) === 125000 && num(r.peak_ask_inr) === 135000);
    assert.equal(raised.length, 6);
  });
  test('Food and beverage average confirmed deal Rs 91,667 (6 deals, Rs 5.5L)', async () => {
    const rows = await all(`select * from get_deal_stats($1, 'industry')`, [D]);
    const fb = rows.find((r) => r.group_key === 'Food and beverage');
    assert.equal(num(fb.deals), 6);
    assert.equal(num(fb.total_value_inr), 550000);
    assert.equal(Math.round(num(fb.avg_deal_inr)), 91667);
  });
  test('deal stats overall: avg Rs 93,333, median Rs 92,500, cash 20 deals', async () => {
    const a = await one('select * from get_deal_stats($1)', [D]);
    assert.equal(num(a.deals), 24);
    assert.equal(Math.round(num(a.avg_deal_inr)), 93333);
    assert.equal(num(a.median_deal_inr), 92500);
    const st = await all(`select * from get_deal_stats($1, 'support_type')`, [D]);
    assert.equal(num(st.find((r) => r.group_key === 'cash').deals), 20);
  });
  test('campaign comparison has one row per campaign; cold campaigns flagged stop/change', async () => {
    const rows = await all('select * from compare_campaigns($1)', [D]);
    assert.equal(rows.length, 6);
    assert.equal(rows.find((r) => r.sponsor_campaign_id === 'SC01').flag, 'stop');
    for (const c of ['SC03', 'SC06']) assert.equal(rows.find((r) => r.sponsor_campaign_id === c).flag, 'change');
    assert.equal(rows.reduce((s, r) => s + num(r.prospects), 0) >= 180, true);
  });
  test('stale opportunities: all 26 open opportunities unchanged for 14+ days', async () => {
    const rows = await all('select * from list_stale_opportunities($1, 14)', [D]);
    assert.equal(rows.length, 26);
  });
  test('cash position uses simulated payments (20 invoices, ₹20L invoiced)', async () => {
    const c = await one('select * from get_cash_position($1)', [D]);
    assert.equal(c.simulated, true);
    assert.equal(num(c.invoices), 20);
    assert.equal(num(c.invoiced_inr), 2000000);
    assert.equal(num(c.signed_cash_inr), 2000000);
    assert.ok(num(c.received_before_event_inr) <= num(c.invoiced_inr));
  });
});

describe('as-of snapshots never leak later data', () => {
  test('targets switch on 15 Mar 2025 (40/20 before, 55/28 from)', async () => {
    const a = await one('select * from get_targets($1)', ['2025-03-14']);
    const b = await one('select * from get_targets($1)', ['2025-03-15']);
    assert.equal(num(a.qualified_goal), 40);
    assert.equal(num(a.partnerships_goal), 20);
    assert.equal(num(b.qualified_goal), 55);
    assert.equal(num(b.partnerships_goal), 28);
  });
  test('confirmed partnerships grow over time and never exceed the later value', async () => {
    const dates = ['2025-02-15', '2025-02-28', '2025-03-15', '2025-03-31', '2025-04-11', D];
    let prev = -1;
    for (const d of dates) {
      const n = num((await one('select confirmed from get_funnel($1)', [d])).confirmed);
      assert.ok(n >= prev || d === D, `${d}: ${n} < ${prev}`);
      prev = n;
    }
    assert.equal(num((await one('select confirmed from get_funnel($1)', ['2025-01-31'])).confirmed), 0);
  });
  test('no interaction or history row after the cutoff is used', async () => {
    const d = '2025-02-28';
    const f = await one('select * from get_funnel($1)', [d]);
    const direct = await one(
      `select count(distinct brand_id) n from sponsor_interactions
       where outcome = 'positive' and occurred_at <= '2025-02-28 23:59:59+05:30'`);
    assert.equal(num(f.positive_reply_brands), num(direct.n));
    assert.ok(num(f.prospects) < 180);
    const late = await one(
      `select count(*) n from opportunities_asof($1) where last_change_at > '2025-02-28 23:59:59+05:30'`, [d]);
    assert.equal(num(late.n), 0);
  });
});

describe('edits insert history rows; dashboards move; earlier snapshots stay', () => {
  test('stage change to partner_confirmed', async () => {
    await db.query('begin');
    try {
      const before20 = num((await one('select confirmed from get_funnel($1)', [D])).confirmed);
      const before11 = await one('select * from get_funnel($1)', ['2025-04-11']);
      const rowsBefore = num((await one('select count(*) n from opportunity_history')).n);
      const opp = await one(`select opportunity_id, proposed_value_inr from opportunities_asof($1)
                             where stage = 'negotiating' and support_type = 'cash' order by opportunity_id limit 1`, [D]);
      await db.query(`select change_opportunity_stage($1, 'partner_confirmed', '2025-04-20 18:00:00+05:30')`, [opp.opportunity_id]);
      const after20 = await one('select * from get_funnel($1)', [D]);
      const after11 = await one('select * from get_funnel($1)', ['2025-04-11']);
      assert.equal(num(after20.confirmed), before20 + 1);
      assert.equal(num(after20.confirmed_value_inr), 2240000 + num(opp.proposed_value_inr));
      assert.equal(num((await one('select partnerships_actual from get_targets($1)', [D])).partnerships_actual), 25);
      assert.deepEqual(after11, before11);
      assert.equal(num((await one('select count(*) n from opportunity_history')).n), rowsBefore + 1);
      const pay = await one('select * from payments where opportunity_id = $1', [opp.opportunity_id]);
      assert.ok(pay, 'simulated invoice created for the new cash confirmation');
      assert.equal(pay.due_date, '2025-05-11'); // invoice 20 Apr + 21 days
      assert.equal(pay.received_at, '2025-05-11T06:30:00.000Z'); // received on the due date, 12:00 IST
      // the original dataset rows are untouched
      assert.equal(num((await one(`select count(*) n from opportunity_history where recorded_by = 'dataset'`)).n), 228);
    } finally {
      await db.query('rollback');
    }
  });
  test('qualification change', async () => {
    await db.query('begin');
    try {
      const idle = await one('select brand_id from list_idle_qualified($1) order by brand_id limit 1', [D]);
      await db.query(`select change_qualification($1, 'dormant', 'test', '2025-04-20 12:00:00+05:30')`, [idle.brand_id]);
      assert.equal(num((await one('select qualified_brands from get_funnel($1)', [D])).qualified_brands), 59);
      assert.equal(num((await one('select qualified_brands from get_funnel($1)', ['2025-04-19'])).qualified_brands), 60);
      assert.equal((await all('select * from list_idle_qualified($1)', [D])).length, 17);
    } finally {
      await db.query('rollback');
    }
  });
  test('back-dated edits are rejected (history is append-only)', async () => {
    await db.query('begin');
    try {
      await assert.rejects(db.query(`select change_opportunity_stage('O001', 'lost', '2025-01-01 00:00:00+05:30')`));
    } finally {
      await db.query('rollback');
    }
  });
});

describe('2026 plan (exact port of sponsor_model_v5.py)', () => {
  test('scenarios: 2025 14.0 (20.0), Low 6.2 (10.4), Base 16.4 (23.5), Stretch 28.3 (33.3)', async () => {
    const rows = await all('select * from plan_scenarios() order by sort');
    assert.deepEqual(rows.map((r) => r.scenario), ['2025', 'Low', 'Base', 'Stretch']);
    assert.deepEqual(rows.map((r) => num(r.collected_lakh)), [14.0, 6.2, 16.4, 28.3]);
    assert.deepEqual(rows.map((r) => num(r.signed_cash_lakh)), [20.0, 10.4, 23.5, 33.3]);
    assert.match(rows[0].label, /modelled, no payment data/);
    assert.match(rows[1].close_rule, /40% close, 60% collected/);
    assert.match(rows[2].close_rule, /60% close, 70% collected/);
    assert.match(rows[3].close_rule, /96% repeat-type \/ 50% new\), 85% collected, add-ons/);
  });
  test('stacked contributions: 7-day +2.1, warm +3.1, inbound +1.5, add-ons +2.6, payment terms +5.0', async () => {
    const rows = await all('select step, scenario, contribution_lakh, collected_lakh from plan_2026() order by step');
    assert.deepEqual(rows.slice(1).map((r) => num(r.contribution_lakh)), [2.1, 3.1, 1.5, 2.6, 5.0]);
    assert.match(rows[4].scenario, /add-ons/);
    assert.match(rows[5].scenario, /payment terms/);
    assert.equal(num(rows[5].collected_lakh), 28.3);
  });
  test('what-if: Base close rate 40% -> ₹11.0L; stretch renewal rate 60% -> ₹21.1L; nothing saved', async () => {
    const b = await one(`select collected_lakh from plan_scenarios($1::jsonb) where scenario = 'Base'`, [JSON.stringify({ close_rate_base: 0.4 })]);
    assert.equal(num(b.collected_lakh), 11.0);
    const s = await one(`select collected_lakh from plan_scenarios($1::jsonb) where scenario = 'Stretch'`, [JSON.stringify({ close_rate_existing: 0.6 })]);
    assert.equal(num(s.collected_lakh), 21.1);
    assert.equal(num((await one(`select collected_lakh from plan_scenarios() where scenario = 'Base'`)).collected_lakh), 16.4);
  });
  test('hours: 424 pipeline + 394 bets = 818 of 1,200 h; 8 weeks = 800 h is over capacity', async () => {
    const c12 = await one('select * from plan_capacity()');
    assert.deepEqual([Math.round(num(c12.base_hours)), num(c12.bet_hours), Math.round(num(c12.plan_hours))], [424, 394, 818]);
    assert.equal(num(c12.capacity_hours), 1200);
    assert.equal(c12.over_capacity, false);
    const c8 = await one('select * from plan_capacity(8)');
    assert.equal(num(c8.capacity_hours), 800);
    assert.equal(c8.over_capacity, true);
    assert.equal(c8.status, 'over capacity');
  });
  test('ceiling = min(inventory 31.9, hours 37.7) = 31.9 (92 warm brands at the hours ceiling; 40 slots)', async () => {
    const c = await one('select * from plan_capacity()');
    assert.equal(Math.round(num(c.ceiling_warm_brands)), 92);
    assert.equal(num(c.ceiling_cash_lakh), 37.7);
    assert.equal(num(c.inventory_ceiling_lakh), 31.9);
    assert.equal(num(c.ceiling_lakh), 31.9);
    assert.equal(c.binding, 'inventory');
  });
  test('bets: standalone 3.4 / 2.1 / 3.1 / 2.0 / 1.5; scores 2.38 / 2.1 / 3.1 / 0.8 / 0.75; acquisition budget ₹15,000', async () => {
    const b = await all('select * from plan_bets()');
    const by = Object.fromEntries(b.map((r) => [r.id, r]));
    const ids = ['B1', 'B2', 'B3', 'B4', 'B5'];
    assert.deepEqual(ids.map((k) => by[k].name), ['Payment terms', '7-day rule', 'Warm-intro engine', 'Outcome add-ons', 'Inbound data room']);
    assert.deepEqual(ids.map((k) => num(by[k].adds_lakh)), [3.4, 2.1, 3.1, 2.0, 1.5]);
    assert.deepEqual(ids.map((k) => Math.round(num(by[k].hours))), [30, 84, 170, 25, 85]);
    assert.deepEqual(ids.map((k) => num(by[k].confidence)), [0.7, 1.0, 1.0, 0.4, 0.5]);
    assert.deepEqual(ids.map((k) => num(by[k].score)), [2.38, 2.1, 3.1, 0.8, 0.75]);
    assert.deepEqual(ids.map((k) => num(by[k].budget_inr)), [0, 0, 10000, 0, 5000]);
    assert.equal(b.filter((r) => r.chosen).reduce((s, r) => s + num(r.budget_inr), 0), 15000);
    assert.equal(num(by.X1.score), 0.4);
    assert.equal(by.X1.chosen, false);
  });
  test('payment terms test on 2025 signing dates: 14 days ₹17.45L (87%), 21 days ₹14.2L (71%), 30 days ₹11.8L', async () => {
    const r = await all('select * from get_payment_terms_test() order by terms_days');
    assert.deepEqual(r.map((x) => num(x.received_before_event_inr)), [1745000, 1420000, 1180000]);
    assert.deepEqual(r.map((x) => Math.round(num(x.share) * 100)), [87, 71, 59]);
    const a = Object.fromEntries((await all('select key, value from assumptions')).map((x) => [x.key, num(x.value)]));
    assert.equal(a.payment_terms_2026_days, 14);
    assert.equal(a.sign_by_days_before, 35);
    assert.equal(num((await one('select setting_num($1, 0) v', ['payment_terms_days'])).v), 21); // 2025 history
  });
  test('payment policy (sign by T-35, net-14, net-7 after T-35): 100% of 2025 cash value due before the fest; flat 14 = 87%, flat 21 = 71%; 12 of 24 deals (Rs 11.75L) signed after T-35', async () => {
    const r = await one('select * from get_payment_policy_test()');
    assert.deepEqual([num(r.share), num(r.flat14_share), num(r.flat21_share)], [1, 0.8725, 0.71]);
    assert.deepEqual([r.deals, r.late_deals, num(r.late_value_inr)], [20, 10, 1070000]);
    const all24 = await one(`select count(*) filter (where first_confirmed_at > event_start() - interval '35 days')::int n, sum(confirmed_value_inr) filter (where first_confirmed_at > event_start() - interval '35 days') v, count(*)::int total from opportunities_asof(data_end_date()) where stage = 'partner_confirmed'`);
    assert.deepEqual([all24.n, num(all24.v), all24.total], [12, 1175000, 24]);
  });
  test('tiers: Associate 60k, Partner 95k, Gold 1.5L, Title 2.5L (1 slot); Gold/Title category exclusivity; 40 slots', async () => {
    const t = await all('select * from get_tier_inventory()');
    assert.deepEqual(t.map((x) => [x.tier, num(x.price_inr)]), [['Associate', 60000], ['Partner', 95000], ['Gold', 150000], ['Title', 250000]]);
    assert.equal(t.find((x) => x.tier === 'Title').pool_slots, 1);
    assert.equal(num(t[0].total_slots), 40);
    await db.query('begin');
    try {
      // Two live (not lost/withdrawn) Education deals at the data end, then two from other industries for the single Title slot.
      const live = `select opportunity_id, industry from opportunities_asof('2025-04-20') where stage not in ('lost', 'withdrawn')`;
      const ed = await all(`${live} and industry = 'Education' order by opportunity_id limit 2`);
      await db.query(`select assign_tier($1, 'Gold')`, [ed[0].opportunity_id]);
      const fails = async (sql, args, re) => {
        await db.query('savepoint t');
        await assert.rejects(db.query(sql, args), re);
        await db.query('rollback to savepoint t');
      };
      await fails(`select assign_tier($1, 'Title')`, [ed[1].opportunity_id], /Category exclusivity/);
      await db.query(`select assign_tier($1, 'Partner')`, [ed[1].opportunity_id]); // non-exclusive tier is fine
      const others = await all(`${live} and industry not in ('Education') order by industry, opportunity_id`);
      const a = others[0], b = others.find((x) => x.industry !== a.industry);
      await db.query(`select assign_tier($1, 'Title')`, [a.opportunity_id]);
      await fails(`select assign_tier($1, 'Title')`, [b.opportunity_id], /Title slots are full/);
      const inv = await all('select * from get_tier_inventory()');
      assert.equal(inv[0].total_used, 3);
    } finally {
      await db.query('rollback');
    }
  });
  test('team of 10 [A]: 3 owners, 4 warm intros, 1 inbound and add-ons, 1 contracts, 1 head', async () => {
    const r = await all('select * from get_team_roles()');
    assert.equal(r.reduce((s, x) => s + x.people, 0), 10);
    assert.deepEqual(r.map((x) => x.people), [1, 3, 4, 1, 1]);
  });
  test('editing an assumption updates the plan (renewal rate 60% -> stretch ₹21.1L)', async () => {
    await db.query('begin');
    try {
      await db.query(`select update_assumption('close_rate_existing', 0.60)`);
      assert.equal(num((await one(`select collected_lakh from plan_scenarios() where scenario = 'Stretch'`)).collected_lakh), 21.1);
    } finally {
      await db.query('rollback');
    }
  });
  test('dataset-sourced assumptions match the data', async () => {
    const a = Object.fromEntries((await all('select key, value from assumptions')).map((r) => [r.key, num(r.value)]));
    const warm = await one(`select * from get_funnel($1, null, null, 'warm')`, [D]);
    assert.equal(a.warm_brands_base, num(warm.prospects)); // 44
    assert.ok(Math.abs(a.qualified_rate - num(warm.qualified_brands) / num(warm.prospects)) < 1e-9); // 36/44
    assert.ok(Math.abs(a.q_to_opp_2025 - num(warm.opportunities) / num(warm.qualified_brands)) < 1e-9); // 25/36
    assert.ok(Math.abs(a.cash_share - 20 / 24) < 1e-9);
    assert.equal(a.avg_cash_deal, 2000000 / 20);
    const fnb = await one(`select count(*) n from qualification_asof($1) where industry = 'Food and beverage' and qualification_status = 'engaged'`, [D]);
    assert.equal(a.fnb_engaged_brands, num(fnb.n)); // 16
    const inb = await one(`select count(*) filter (where q.qualification_status = 'qualified') q, count(*) n from qualification_asof($1) q
      where q.brand_id in (select brand_id from sponsor_interactions where event_type = 'web_inbound')`, [D]);
    assert.ok(Math.abs(a.inbound_qualify_rate - num(inb.q) / num(inb.n)) < 1e-9); // 13/17
    for (const k of ['warm_brands_base', 'qualified_rate', 'q_to_opp_2025', 'close_rate_existing', 'withdrawal_rate', 'cash_share', 'avg_cash_deal', 'fnb_engaged_brands', 'inbound_qualify_rate']) {
      assert.equal((await one('select source from assumptions where key = $1', [k])).source, 'dataset', k);
    }
    assert.equal((await one(`select source from assumptions where key = 'prefest_collection_base'`)).source, 'GHC experience');
    assert.match((await one(`select label from assumptions where key = 'close_rate_existing'`)).label, /renewal-rate assumption/);
  });
});

describe('group A: credibility fixes', () => {
  test('15 Mar 2025 (default date): 17 of 28 confirmed, 55 of 55 qualified, 30 open, 28 days to the event', async () => {
    const t = await one(`select * from get_targets('2025-03-15')`);
    assert.deepEqual([num(t.partnerships_actual), num(t.partnerships_goal), num(t.qualified_actual), num(t.qualified_goal)], [17, 28, 55, 55]);
    assert.equal(num((await one(`select open_opportunities from get_funnel('2025-03-15')`)).open_opportunities), 30);
    assert.equal(num((await one(`select days_to_event from get_pace('2025-03-15')`)).days_to_event), 28);
    assert.equal((await one('select default_as_of()::text d')).d, '2025-03-15');
  });
  test('review mode only after 13 Apr; final 24/28 with ₹14.4L never closed', async () => {
    assert.equal((await one(`select is_review_mode('2025-04-13') r`)).r, false);
    assert.equal((await one(`select is_review_mode('2025-04-14') r`)).r, true);
    const r = await one(`select * from get_review_summary('2025-04-20')`);
    assert.deepEqual([num(r.confirmed), num(r.target), num(r.never_closed_inr)], [24, 28, 1440000]);
    const flags = await all(`select * from get_decision_flags('2025-04-20')`);
    assert.ok(flags.every((f) => f.review_mode && f.action === 'Review mode: results only'));
    assert.equal((await all(`select * from get_top_action('2025-04-20')`)).length, 0);
    assert.equal((await all(`select * from get_monday_brief('2025-04-20') where section = 'action'`)).length, 0);
  });
  test('payments: invoice on confirmation, due in 21 days, received on the due date: ₹14.2L of ₹20.0L before the event', async () => {
    const c = await one(`select * from get_cash_position($1)`, [D]);
    assert.equal(num(c.received_before_event_inr), 1420000);
    assert.equal(num(c.signed_cash_inr), 2000000);
    assert.equal(num(c.payment_terms_days), 21);
  });
  test('payment terms are a setting: 14 days moves more cash before the event', async () => {
    await db.query('begin');
    try {
      await db.query(`select update_setting('payment_terms_days', 14)`);
      const c = await one(`select * from get_cash_position($1)`, [D]);
      assert.ok(num(c.received_before_event_inr) > 1420000);
      assert.equal(num(c.payment_terms_days), 14);
    } finally {
      await db.query('rollback');
    }
  });
  test('pace milestones: 8 by T-45, 18 by T-30 (2025 curve x 28/25); 89% = change (80% to under 100% of pace)', async () => {
    const p = await one(`select * from get_pace('2025-03-15')`);
    assert.equal(Math.round(num(p.pace_t45)), 8);
    assert.equal(Math.round(num(p.pace_t30)), 18);
    assert.equal(p.flag, 'change');
    assert.equal(p.action, 'Move add-on time to closing');
  });
  test('7-day rule: proposal within 7 days 1 of 60, median 10 days; 18 idle (12 warm) at 20 Apr; escalate', async () => {
    const s = await one(`select * from get_seven_day_rule($1)`, [D]);
    assert.deepEqual([num(s.proposed_within), num(s.cohort)], [1, 60]);
    assert.equal(num(s.median_days_to_proposal), 10);
    assert.deepEqual([num(s.idle_qualified), num(s.idle_warm)], [18, 12]);
    assert.equal(s.flag, 'stop'); // under 50% for 2 weeks -> head takes the backlog
    assert.equal(s.flag_idle, 'change');
  });
  test('slide-3 flags: one row per KPI, non-overlapping bands, insufficient data under 10 cases', async () => {
    const rows = await all(`select * from get_decision_flags('2025-03-15')`);
    assert.deepEqual(rows.map((r) => r.key).sort(), ['addons', 'cash_plan', 'idle_qualified', 'inbound_page', 'pace', 'payment_on_time', 'payment_terms', 'renewal_check', 'seven_day', 'seven_day_coverage', 'warm_intros']);
    const by = Object.fromEntries(rows.map((r) => [r.key, r]));
    assert.equal(by.addons.flag, 'insufficient data'); // no tiers recorded in 2025
    assert.equal(by.payment_terms.threshold, 'Scale: 85%+ -> keep the terms in every proposal; Change: 70% to under 85% -> escalate to sponsor finance; Stop: under 70% scheduled at T-30 -> ask 50% upfront; minimum evidence: 10 matured invoices');
    for (const r of rows) assert.doesNotMatch(r.threshold, /\d+-\d+%/, `${r.key} uses a band without < / >=`);
    assert.equal((await one(`select flag from get_decision_flags('2025-01-20') where key = 'warm_intros'`)).flag, 'insufficient data'); // week 1
    await db.query('begin');
    try {
      await db.query(`select update_flag_threshold('sla_need', 0.01)`);
      await db.query(`select update_flag_threshold('sla_escalate_below', 0.005)`);
      // the rate now clears the bar, but 18 brands are still idle: scale needs 0 idle (deck slide 3), so change
      assert.equal((await one(`select flag from get_decision_flags($1) where key = 'seven_day'`, [D])).flag, 'change');
    } finally {
      await db.query('rollback');
    }
  });
  test('payment terms KPI: cash signed by T-35, scheduled by T-7 before T-7, received by T-7 after', async () => {
    const a = await one(`select * from get_payment_terms_kpi('2025-03-15')`);
    assert.equal(a.measured, false);
    assert.equal(a.sign_by_date, '2025-03-08');
    assert.equal(a.t7_date, '2025-04-05');
    const b = await one(`select * from get_payment_terms_kpi('2025-04-10')`);
    assert.equal(b.measured, true);
    assert.ok(num(b.received_by_t7_inr) > 0);
    assert.match((await one(`select metric from get_decision_flags('2025-03-15') where key = 'payment_terms'`)).metric, /scheduled \(due\) by T-7/);
  });
  test('rebalance: 11 idle warm brands at 15 Mar go only to account owners (own an opportunity), lowest load first; escalate after 7 days', async () => {
    const r = await all(`select * from get_rebalance_plan('2025-03-15')`);
    assert.equal(r.length, 11);
    const counts = r.reduce((m, x) => ({ ...m, [x.suggested_owner_name]: (m[x.suggested_owner_name] ?? 0) + 1 }), {});
    assert.deepEqual(counts, { 'Meera Iyer': 6, 'Nisha Rao': 3, 'Riya Kapoor': 2 });
    assert.ok(!r.some((x) => x.suggested_owner_id === 'T02'), 'Kabir Shah owns no opportunities, so he is not an assignee');
    const again = await all(`select * from get_rebalance_plan('2025-03-15')`);
    assert.deepEqual(again.map((x) => x.suggested_owner_id), r.map((x) => x.suggested_owner_id)); // deterministic
    assert.ok(r.some((x) => x.escalate));
  });
  test('open an opportunity for an idle brand: idle drops, forecast rises, reset removes it', async () => {
    await db.query('begin');
    try {
      const [idle] = await all(`select * from list_idle_qualified('2025-03-15') where kind = 'warm' limit 1`);
      const f0 = await one(`select * from get_forecast('2025-03-15')`);
      await db.query(`select open_opportunity($1, 'T02', 'proposal_sent', null, 'cash', '2025-03-15 23:59:00+05:30')`, [idle.brand_id]);
      assert.equal((await all(`select * from list_idle_qualified('2025-03-15') where kind = 'warm'`)).length, 10);
      const f1 = await one(`select * from get_forecast('2025-03-15')`);
      assert.ok(num(f1.expected_new_deals) > num(f0.expected_new_deals));
      assert.equal((await all(`select * from list_idle_qualified('2025-03-14') where kind = 'warm'`)).length, 11); // earlier date unchanged
      await db.query('select reset_demo_data()');
      assert.equal((await all(`select * from list_idle_qualified('2025-03-15') where kind = 'warm'`)).length, 11);
    } finally {
      await db.query('rollback');
    }
  });
});

describe('owners and tasks', () => {
  test('owners come from the data, including T03 Meera Iyer', async () => {
    const rows = await all('select * from list_owners()');
    const ids = rows.map((r) => r.owner_id);
    assert.deepEqual(ids, ['T01', 'T02', 'T03', 'T05']);
    assert.equal(rows.find((r) => r.owner_id === 'T03').owner_name, 'Meera Iyer');
  });
  test('create_tasks fills owner names and rejects unknown owners', async () => {
    await db.query('begin');
    try {
      const r = await all(`select * from create_tasks($1::jsonb, 'chatbot')`,
        [JSON.stringify([{ title: 'Send proposal', owner_id: 'T05', related_brand_id: 'A001', due_date: '2025-04-25' }])]);
      assert.equal(r[0].owner_name, 'Nisha Rao');
      assert.equal(r[0].created_by, 'chatbot');
      await assert.rejects(db.query(`select * from create_tasks('[{"title":"x","owner_id":"T99"}]'::jsonb)`));
    } finally {
      await db.query('rollback');
    }
  });
});

describe('idle summary (used by the chatbot instead of counting rows)', () => {
  test('warm 12 (SC04 Kabir Shah 6, SC05 Nisha Rao 6), cold 6', async () => {
    const rows = await all('select * from get_idle_qualified_summary($1)', [D]);
    const kind = Object.fromEntries(rows.filter((r) => r.level === 'kind').map((r) => [r.kind, num(r.idle_brands)]));
    assert.deepEqual(kind, { warm: 12, cold: 6 });
    const sc04 = rows.find((r) => r.sponsor_campaign_id === 'SC04');
    assert.equal(sc04.owner_name, 'Kabir Shah');
    assert.equal(num(sc04.idle_brands), 6);
  });
});

describe('group E: audience (data/Attendee_Dataset.xlsx)', () => {
  test('20 Apr: 2,050 unique visitors, 2,775 visitor-days (1,430 on 12 Apr, 1,345 on 13 Apr), 2,800 registered, visitor target 2,200', async () => {
    const a = await one(`select * from get_audience($1)`, [D]);
    assert.deepEqual([num(a.unique_visitors), num(a.visitor_days), num(a.day1_visitors), num(a.day2_visitors), num(a.registered)],
      [2050, 2775, 1430, 1345, 2800]);
    assert.equal(num(a.visitor_goal), 2200);
    assert.equal(a.target_version, 'Attendee revised plan');
  });
  test('rules: check-ins deduplicated on event_id; external only; admitted AND verified', async () => {
    assert.equal(num((await one('select count(*) n from att_checkins')).n), 3370); // 3,390 rows, 20 repeated event_ids
    const any = await one(`select count(distinct c.person_id) n from att_checkins c where c.result = 'admitted'`);
    assert.ok(num(any.n) > 2050); // internal, staff and test people are excluded
    const pending = await one(`select count(*) n from att_checkins where verification <> 'verified'`);
    assert.ok(num(pending.n) > 0); // unverified scans exist and are excluded
  });
  test('before the event: no visitors yet; launch target 1,800 before 15 Mar, revised 2,200 from 15 Mar', async () => {
    const a = await one(`select * from get_audience('2025-03-15')`);
    assert.equal(num(a.unique_visitors), 0);
    assert.equal(num(a.visitor_goal), 2200);
    assert.equal(num((await one(`select visitor_goal from get_audience('2025-03-14')`)).visitor_goal), 1800);
  });
});

describe('group E: deadlines and team view', () => {
  test('15 Mar: 30 open bars; all 30 red for T-30 (MoU lock 13 Mar), 16 red for T-40 (still prospecting/contacted)', async () => {
    const rows = await all(`select * from get_deadlines('2025-03-15')`);
    const open = rows.filter((r) => r.stage !== 'partner_confirmed');
    assert.equal(open.length, 30);
    assert.equal(open.filter((r) => r.red_t30).length, 30);
    assert.equal(open.filter((r) => r.red_t40).length, 16);
    assert.deepEqual([rows[0].t40_date, rows[0].t30_date, rows[0].t7_date, rows[0].event_date], ['2025-03-03', '2025-03-13', '2025-04-05', '2025-04-12']);
    assert.ok(rows.filter((r) => r.is_red).every((r) => r.reasons));
  });
  test('before T-40 (1 Mar) nothing is red; at-risk deals are flagged', async () => {
    const rows = await all(`select * from get_deadlines('2025-03-01')`);
    assert.equal(rows.filter((r) => r.is_red).length, 0);
    assert.ok(rows.some((r) => r.at_risk_t30));
  });
  test('7 Apr: confirmed cash deals still unpaid after T-7 turn red (simulated payments)', async () => {
    const rows = await all(`select * from get_deadlines('2025-04-07')`);
    const r7 = rows.filter((r) => r.red_t7);
    assert.ok(r7.length > 0);
    assert.ok(r7.every((r) => r.stage === 'partner_confirmed' && !r.received));
  });
  test('team view: per-owner brands, open deals, tasks, overdue and deals at risk of T-30', async () => {
    const t = await all(`select * from get_team('2025-03-15')`);
    assert.equal(t.reduce((s, r) => s + num(r.brands_owned), 0), 180);
    assert.equal(t.reduce((s, r) => s + num(r.open_deals), 0), 30);
    assert.equal(t.reduce((s, r) => s + num(r.at_risk_t30), 0), 30);
    assert.ok(t.every((r) => r.t30_passed));
  });
});

describe('group E: post-launch (renewals, deliverables)', () => {
  test('renewal list: every 2025 confirmed sponsor, starting "not contacted"; edits are logged', async () => {
    const r = await all('select * from get_renewals()');
    const confirmedBrands = await one(`select count(distinct brand_id) n from opportunities_asof('2025-04-20') where stage = 'partner_confirmed'`);
    assert.equal(r.length, num(confirmedBrands.n));
    assert.ok(r.every((x) => x.status === 'not contacted' && x.owner_name));
    await db.query('begin');
    try {
      await db.query(`select update_renewal($1, '{"status":"in talks","note":"wants Gold"}'::jsonb)`, [r[0].brand_id]);
      assert.equal((await one(`select status from renewals where brand_id = $1`, [r[0].brand_id])).status, 'in talks');
      assert.equal((await one(`select entity from edit_log order by id desc limit 1`)).entity, 'renewals');
    } finally {
      await db.query('rollback');
    }
  });
  test('deliverables proof log is simulated; items not yet due show as upcoming', async () => {
    const d = await all(`select * from list_deliverables('2025-03-15')`);
    assert.ok(d.length > 0 && d.every((x) => x.simulated));
    assert.ok(d.filter((x) => x.status !== 'proof logged').every((x) => x.shown_status === 'upcoming'));
    const after = await all(`select * from list_deliverables('2025-04-20')`);
    assert.ok(after.some((x) => x.shown_status === 'pending'));
  });
});

describe('group E: copilot outreach context', () => {
  test('draft_outreach context: segment, contact, last interaction, 2025 deal, renewal status, suggested tier [A]', async () => {
    const c = await one(`select * from get_outreach_context('Cedar Learning', '2025-03-15')`);
    assert.equal(c.brand_name, 'Cedar Learning');
    assert.ok(c.industry && c.contact_name && c.last_interaction_at && c.owner_name);
    assert.ok(['Associate', 'Partner', 'Gold', 'Title'].includes(c.suggested_tier));
    assert.equal(num(c.tier_price_inr), { Associate: 60000, Partner: 95000, Gold: 150000, Title: 250000 }[c.suggested_tier]);
    assert.ok(c.renewal_status);
    const none = await all(`select * from get_outreach_context('No Such Brand Zzz', '2025-03-15')`);
    assert.equal(none.length, 0);
  });
  test('a 2025 sponsor shows its renewal status', async () => {
    const r = await one('select brand_id, brand_name from get_renewals() limit 1');
    const c = await one(`select * from get_outreach_context($1, '2025-04-20')`, [r.brand_name]);
    assert.equal(c.renewal_status, 'not contacted');
    assert.equal(c.deal_2025_stage, 'partner_confirmed');
  });
});

describe('deck sync (H)', () => {
  test('Plan funnel = deck slide 1: 2025 / base / stretch', async () => {
    const rows = await all('select * from plan_scenarios()');
    const by = Object.fromEntries(rows.map((r) => [r.scenario, r]));
    const line = (k, digits = 0) => ['2025', 'Base', 'Stretch'].map((sc) => Number(Number(by[sc][k]).toFixed(digits)));
    assert.deepEqual(line('prospects'), [44, 67, 67]);
    assert.deepEqual(line('conversations'), [39, 59, 59]); // 89% positive replies (39/44 [D])
    assert.deepEqual(line('qualified'), [36, 54, 54]);
    assert.deepEqual(line('opportunities'), [25, 49, 49]); // proposals
    assert.deepEqual(line('deals'), [24, 28, 36]); // stretch = 25 x 96% + 24 x 50% x 0.96 = 35.5
    assert.deepEqual(['2025', 'Base', 'Stretch'].map((sc) => num(by[sc].signed_cash_lakh)), [20.0, 23.5, 33.3]);
    assert.deepEqual(['2025', 'Base', 'Stretch'].map((sc) => num(by[sc].collected_lakh)), [14.0, 16.4, 28.3]);
  });
  test('payment terms: two metrics; on time needs 10 matured invoices and 97% [A]', async () => {
    const k = await one(`select * from get_payment_terms_kpi('2025-04-20')`);
    assert.ok(num(k.matured) >= 10);
    assert.equal(num(k.on_time_share), 1); // simulated: every invoice is received on its due date
    assert.equal(k.flag_on_time, 'scale'); // 100% on time (simulated) >= 85%
    const early = await one(`select * from get_payment_terms_kpi('2025-02-15')`);
    assert.ok(num(early.matured) < 10);
    assert.equal(early.flag_on_time, 'insufficient data');
    assert.equal(num((await one(`select value from assumptions where key = 'on_time_payment_rate'`)).value), 0.97);
    const f = await one(`select * from get_decision_flags('2025-04-12') where key = 'payment_on_time'`);
    assert.equal(f.need, '85%'); // the rules-table band (deck slide 3); 97% stays the plan assumption [A]
  });
  test('7-day rule: primary SLA 80%, coverage 90%; no verdict under 15 qualified brands', async () => {
    const f = Object.fromEntries((await all(`select * from get_decision_flags('2025-03-15')`)).map((r) => [r.key, r]));
    assert.equal(f.seven_day.need, '80% (coverage 90%)');
    assert.match(f.seven_day.threshold, /Change: 50% to under 80%/);
    assert.equal(f.seven_day_coverage.need, '90%');
    assert.match(f.seven_day_coverage.metric, /\d+ of \d+/);
    const early = await one(`select flag, flag_coverage, cohort from get_seven_day_rule('2025-02-10')`);
    assert.ok(num(early.cohort) < 15);
    assert.equal(early.flag, 'insufficient data');
    assert.equal(early.flag_coverage, 'insufficient data');
  });
  test('minimum evidence: warm intros 2 weeks and 10 asks, add-ons 15 offers, inbound 3 weeks', async () => {
    const flags = async (d) => Object.fromEntries((await all(`select key, flag from get_decision_flags($1)`, [d])).map((r) => [r.key, r.flag]));
    const jan = await flags('2025-01-20'); // season week 1
    assert.equal(jan.warm_intros, 'insufficient data');
    assert.equal(jan.inbound_page, 'insufficient data');
    const mar = await flags('2025-03-15');
    assert.notEqual(mar.warm_intros, 'insufficient data');
    assert.equal(mar.addons, 'insufficient data'); // no offers recorded in 2025
    const th = Object.fromEntries((await all('select key, value from flag_thresholds')).map((r) => [r.key, num(r.value)]));
    assert.deepEqual([th.warm_min_weeks, th.warm_min_asks, th.terms_min_matured, th.sla_min_cohort, th.addon_min_offers, th.inbound_min_weeks], [2, 10, 10, 15, 15, 3]);
  });
  test('whole target: scale only when ahead 2 weeks running, and the action is a re-check, never an automatic raise', async () => {
    await db.query('begin');
    try {
      await db.query(`select update_flag_threshold('pace_target_total', 10)`); // make the team well ahead of pace
      const p = await one(`select * from get_pace('2025-03-15')`);
      assert.equal(p.flag, 'scale');
      assert.equal(p.action, 'Re-check the target against slots, hours and the cash forecast');
      assert.equal(num((await one(`select value from flag_thresholds where key = 'pace_target_total'`)).value), 10); // target unchanged by the flag
    } finally {
      await db.query('rollback');
    }
  });
});

describe('closing pass: guardrails, replay store, weekly loop', () => {
  const v = async () => num((await one('select get_data_version() v')).v);
  test('the clean seeded state has a fixed data version (0) that survives every reset; writes get fresh, unique versions', async () => {
    assert.equal(await v(), 0);
    await db.query(`select * from create_tasks('[{"title":"t","owner_id":"T03"}]'::jsonb)`);
    const v1 = await v();
    assert.ok(v1 > 0);
    await db.query('select reset_demo_data()');
    assert.equal(await v(), 0); // back to the clean state: cached answers for version 0 are valid again
    await db.query(`select * from create_tasks('[{"title":"t2","owner_id":"T03"}]'::jsonb)`);
    assert.ok(await v() > v1); // never reuses a post-write version
    await db.query('select reset_demo_data()');
    assert.equal(await v(), 0);
  });
  test('answers about the clean state are permanent in the cache; others expire after 7 days', async () => {
    await db.query(`select put_chat_cache('perm', '{"reply":"a"}'::jsonb, true), put_chat_cache('temp', '{"reply":"b"}'::jsonb, false)`);
    await db.query(`update chat_cache set created_at = now() - interval '30 days' where key in ('perm', 'temp')`);
    await db.query(`select put_chat_cache('other', '{"reply":"c"}'::jsonb)`); // triggers the cleanup
    assert.deepEqual((await all(`select key from chat_cache where key in ('perm', 'temp') order by key`)).map((r) => r.key), ['perm']);
    assert.equal(await v(), 0); // caching never changes the data version
  });
  test('AI budget: a provider stops at 90% of its free limit (Gemini 18 of 20 per model), or once exhausted', async () => {
    let allowed = 0;
    for (let i = 0; i < 25; i++) if ((await one(`select llm_reserve('gemini', 'gemini-test-model') ok`)).ok) allowed++;
    assert.equal(allowed, 18);
    assert.equal((await one(`select llm_reserve('groq', 'llama') ok`)).ok, true);
    await db.query(`select llm_mark_exhausted('groq', 'llama')`);
    assert.equal((await one(`select llm_reserve('groq', 'llama') ok`)).ok, false);
    const u = await one(`select * from get_llm_usage() where provider = 'gemini' and model = 'gemini-test-model'`);
    assert.deepEqual([num(u.calls), num(u.daily_limit), num(u.stop_at)], [18, 20, 18]);
    assert.equal(await v(), 0); // counters never change the data version
  });
  test('AI budget per key alias: gemini-1 and gemini-2 have separate counters, each stops at 18 of 20; exhausting one leaves the other', async () => {
    const take = async (alias) => { let n = 0; for (let i = 0; i < 25; i++) if ((await one(`select llm_reserve($1, 'gemini-alias-model') ok`, [alias])).ok) n++; return n; };
    assert.equal(await take('gemini-1'), 18);
    assert.equal(await take('gemini-2'), 18);
    await db.query(`select llm_mark_exhausted('gemini-1', 'other-model')`);
    assert.equal((await one(`select llm_reserve('gemini-1', 'other-model') ok`)).ok, false);
    assert.equal((await one(`select llm_reserve('gemini-2', 'other-model') ok`)).ok, true);
    const rows = await all(`select provider, calls, stop_at from get_llm_usage() where model = 'gemini-alias-model' order by provider`);
    assert.deepEqual(rows.map((x) => [x.provider, num(x.calls), num(x.stop_at)]), [['gemini-1', 18, 18], ['gemini-2', 18, 18]]);
    assert.equal(await v(), 0);
  });
  test('per-visitor counter (20 AI questions per hour is enforced by the chat server)', async () => {
    const n = [];
    for (let i = 0; i < 3; i++) n.push(num((await one(`select visitor_take('sid-a') n`)).n));
    assert.deepEqual(n, [1, 2, 3]);
    assert.equal(num((await one(`select visitor_take('sid-b') n`)).n), 1);
  });
  test('Replay is precomputed per data version: fresh after seed, stale after a write, fresh again after refresh', async () => {
    const r0 = await one('select * from get_replay_store()');
    assert.equal(r0.stale, false);
    assert.ok(r0.payload.weeks.length >= 12 && r0.payload.backtest.length > 0 && Object.keys(r0.payload.week_rows).length === r0.payload.weeks.length);
    await db.query(`select * from create_tasks('[{"title":"t3","owner_id":"T03"}]'::jsonb)`);
    assert.equal((await one('select stale from get_replay_store()')).stale, true);
    await db.query('select refresh_replay_store()');
    assert.equal((await one('select stale from get_replay_store()')).stale, false);
    await db.query('select reset_demo_data()');
  });
  test('weekly loop: checklist per week; Execute ticks when the week has tasks; marks are stored per week; reset clears them', async () => {
    const st = async (w) => Object.fromEntries((await all(`select * from get_loop_status($1)`, [w])).map((r) => [r.step, r]));
    let s = await st('2025-03-15');
    assert.deepEqual(Object.keys(s), ['Measure', 'Diagnose', 'Decide', 'Execute', 'Verify']);
    assert.deepEqual([s.Measure.done, s.Decide.done, s.Verify.done], [false, false, false]);
    assert.ok(s.Diagnose.items.length >= 2); // one item per red flag that week
    await db.query(`select loop_mark('2025-03-15', 'Measure', 'viewed')`);
    for (const it of s.Diagnose.items) await db.query(`select loop_mark('2025-03-15', 'Diagnose', $1)`, [it.item]);
    await db.query(`select loop_mark('2025-03-15', 'Decide', 'decided')`);
    await db.query(`select * from create_tasks('[{"title":"send proposal","owner_id":"T03","due_date":"2025-03-18"}]'::jsonb)`);
    s = await st('2025-03-15');
    assert.ok(s.Measure.done && s.Diagnose.done && s.Decide.done && s.Execute.done && !s.Verify.done);
    assert.equal((await st('2025-03-22')).Measure.done, false); // progress is per week
    await db.query('select reset_demo_data()');
    assert.equal((await st('2025-03-15')).Measure.done, false);
  });
});

describe('consistency pass: one forecast engine, one rules table, date-correct findings', () => {
  test('forecast engine: no prospecting deal above 0.90; in-kind never counts toward cash; totals equal the per-deal sum', async () => {
    for (const d of ['2025-02-15', '2025-03-01', '2025-03-15', '2025-04-01']) {
      const deals = await all(`select * from get_forecast_deals($1)`, [d]);
      assert.ok(deals.filter((x) => x.stage === 'prospecting').every((x) => num(x.p_close_by_event) <= 0.9), d);
      assert.ok(deals.filter((x) => x.support_type === 'in_kind').every((x) => num(x.expected_cash_before_event_inr) === 0), d);
      const f = await one(`select * from get_forecast($1)`, [d]);
      const sum = deals.reduce((s, x) => s + num(x.p_close_by_event), 0);
      assert.ok(Math.abs(num(f.expected_new_deals) - sum) < 0.01, d);
      const stages = await all(`select * from get_forecast_stages($1)`, [d]);
      assert.ok(Math.abs(stages.reduce((s, x) => s + num(x.expected_deals), 0) - sum) < 0.05, d);
    }
  });
  test('the forecast cash = scheduled cash + expected cash of open deals; gaps vs Base and Stretch', async () => {
    const f = await one(`select * from get_forecast('2025-03-15')`);
    assert.equal(num(f.projected_cash_before_event_inr), num(f.cash_due_before_event_inr) + num(f.expected_new_cash_inr));
    const base = await one(`select collected_inr from plan_scenarios() where scenario = 'Base'`);
    assert.equal(num(f.gap_vs_base_inr), Math.round(num(base.collected_inr) - num(f.projected_cash_before_event_inr)));
    assert.ok(num(f.gap_vs_stretch_inr) > num(f.gap_vs_base_inr));
  });
  test('one rules table: every flag action and band text comes from decision_rules (deck slide 3)', async () => {
    const rules = Object.fromEntries((await all('select * from decision_rules')).map((r) => [r.key, r]));
    assert.deepEqual(Object.keys(rules).sort(), ['addons', 'inbound_page', 'payment_terms', 'renewal_check', 'seven_day', 'warm_intros', 'whole_target']);
    assert.equal(rules.inbound_page.stop_rule, 'under 1 for 3 weeks');
    assert.equal(rules.warm_intros.stop_action, 'move people to closing');
    for (const d of ['2025-02-01', '2025-03-01', '2025-03-15', '2025-04-05']) {
      for (const f of await all(`select * from get_decision_flags($1)`, [d])) {
        const keyMap = { pace: 'whole_target', cash_plan: 'whole_target', payment_on_time: 'payment_terms', seven_day_coverage: 'seven_day', idle_qualified: 'seven_day' };
        const r = rules[keyMap[f.key] ?? f.key];
        const allowed = [r.scale_action, r.change_action, r.stop_action, r.hold_action].map((x) => x[0].toUpperCase() + x.slice(1));
        assert.ok(allowed.includes(f.action) || f.action.startsWith('Not enough evidence yet: needs ' + r.min_evidence), `${d} ${f.key}: ${f.action}`);
      }
    }
  });
  test('no leftover wording anywhere in the UI, prompts or flag output', async () => {
    const fs = await import('node:fs'); const path = await import('node:path');
    const files = [];
    const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (/\.(tsx?|json)$/.test(e.name)) files.push(f); } };
    for (const d of ['app', 'components', 'lib']) walk(d);
    const BAD = [/back to in-kind/i, /people to in-kind/i, /under 60%/i, /3 by week 6/i, /by week 6/i, /10 proposals/i, /under 3 weeks of data/i, /fewer than 10 cases/i];
    for (const f of files) { const t = fs.readFileSync(f, 'utf8'); for (const re of BAD) assert.ok(!re.test(t), `${f} contains ${re}`); }
    for (const d of ['2025-03-01', '2025-03-15']) {
      const out = JSON.stringify(await all(`select * from get_decision_flags($1)`, [d])) + JSON.stringify(await all(`select * from get_initiatives($1)`, [d]));
      for (const re of BAD) assert.ok(!re.test(out), `${d} flags contain ${re}`);
    }
  });
  test('date-correct findings: cold campaigns had 1 confirmed deal on 15 Mar (Cobalt Learning, Brand Leader LinkedIn, ₹80,000); 0 kept on 20 Mar', async () => {
    const f15 = await all(`select * from get_findings('2025-03-15')`);
    const cold15 = f15.find((x) => x.key === 'cold_confirmed');
    assert.match(cold15.text, /1 confirmed deal/);
    assert.match(cold15.text, /Cobalt Learning/);
    assert.match(cold15.text, /Brand Leader LinkedIn/);
    assert.match(cold15.text, /₹80,000/);
    const f20 = await all(`select * from get_findings('2025-03-20')`);
    assert.match(f20.find((x) => x.key === 'cold_confirmed').text, /0 kept|0 confirmed/);
  });
  test('findings sweep: every finding matches its table on 5 dates', async () => {
    for (const d of ['2025-02-15', '2025-03-01', '2025-03-15', '2025-03-20', '2025-04-20']) {
      const fs = Object.fromEntries((await all(`select * from get_findings($1)`, [d])).map((x) => [x.key, x]));
      const camps = await all(`select * from compare_campaigns($1)`, [d]);
      const cold = camps.filter((c) => c.kind === 'cold');
      assert.equal(num(fs.cold_confirmed.value), cold.reduce((s, c) => s + num(c.confirmed), 0), d);
      assert.equal(num(fs.cold_confirmed.value_inr), cold.reduce((s, c) => s + num(c.confirmed_value_inr), 0), d);
      const cu = await one(`select * from get_cold_unqualified($1)`, [d]);
      assert.equal(num(fs.cold_unqualified.value), num(cu.never_qualified), d);
      const b = await all(`select * from get_budget_summary($1)`, [d]);
      const coldRaised = b.filter((x) => x.scope === 'campaign' && ['SC01', 'SC03', 'SC06'].includes(x.scope_id)).reduce((s, x) => s + num(x.raised_inr ?? 0), 0);
      assert.equal(num(fs.cold_raised.value_inr), coldRaised, d);
    }
  });
});

describe('consistency pass: payment controls move the north star and the forecast', () => {
  const NS = async () => num((await one(`select received_before_event_inr v from get_cash_position('2025-04-20')`)).v);
  const FC = async (d) => num((await one(`select projected_cash_before_event_inr v from get_forecast($1)`, [d])).v);
  const tx = async (fn) => { await db.query('begin'); try { await fn(); } finally { await db.query('rollback'); } };
  const pick = async (where) => one(`select * from payments where ${where} order by id limit 1`);
  test('paid early: an invoice paid after the event moves into the north star', async () => tx(async () => {
    const p = await pick(`received_at is null or received_at > event_start()`);
    const before = await NS();
    await db.query(`select update_payment($1, $2)`, [p.id, { received_amount_inr: num(p.invoice_amount_inr), received_at: '2025-04-01T12:00:00+05:30' }]);
    assert.equal(await NS(), before + num(p.invoice_amount_inr));
  }));
  test('partial payment: only the amount received counts; the balance stays open', async () => tx(async () => {
    const p = await pick(`received_at is null or received_at > event_start()`);
    const before = await NS(); const unpaid0 = num((await one(`select invoiced_unpaid_inr v from get_cash_position('2025-04-20')`)).v);
    const half = Math.round(num(p.invoice_amount_inr) / 2);
    await db.query(`select update_payment($1, $2)`, [p.id, { received_amount_inr: half, received_at: '2025-04-01T12:00:00+05:30' }]);
    assert.equal(await NS(), before + half);
    assert.equal(num((await one(`select invoiced_unpaid_inr v from get_cash_position('2025-04-20')`)).v), unpaid0 - half);
    await assert.rejects(db.query(`select update_payment($1, $2)`, [p.id, { received_amount_inr: num(p.invoice_amount_inr) + 1 }]));
  }));
  test('delay and payment after the fest: leave the north star and the scheduled cash in the forecast', async () => tx(async () => {
    const p = await pick(`received_at <= event_start() and invoice_date <= '2025-03-15'`);
    const ns0 = await NS(); const fc0 = await FC('2025-03-15');
    await db.query(`select update_payment($1, $2)`, [p.id, { due_date: '2025-04-14', received_amount_inr: num(p.invoice_amount_inr), received_at: '2025-04-14T12:00:00+05:30' }]);
    assert.equal(await NS(), ns0 - num(p.invoice_amount_inr));
    assert.equal(await FC('2025-03-15'), fc0 - num(p.invoice_amount_inr));
  }));
  test('change payment terms: 14 days raises both the north star and the forecast cash; 30 days lowers them', async () => {
    const ns0 = await NS(); const fc0 = await FC('2025-03-15');
    await tx(async () => { await db.query(`select update_setting('payment_terms_days', 14)`); assert.ok(await NS() > ns0); assert.ok(await FC('2025-03-15') >= fc0); });
    await tx(async () => { await db.query(`select update_setting('payment_terms_days', 30)`); assert.ok(await NS() < ns0); assert.ok(await FC('2025-03-15') <= fc0); });
  });
});

describe('chatbot cache support: data version', () => {
  test('every write bumps the data version; the chat cache itself does not', async () => {
    const v = async () => num((await one('select get_data_version() v')).v);
    await db.query('begin');
    try {
      const v0 = await v();
      await db.query(`select put_chat_cache('k1', '{"reply":"x"}'::jsonb)`);
      assert.equal(await v(), v0); // caching an answer is not a data change
      assert.equal((await one(`select get_chat_cache('k1') c`)).c.reply, 'x');
      await db.query(`select * from create_tasks('[{"title":"t","owner_id":"T03"}]'::jsonb)`);
      const v1 = await v();
      assert.ok(v1 > v0, 'a task write bumps the version');
      await db.query(`select update_assumption('close_rate_new', 0.4)`);
      assert.ok(await v() > v1, 'an assumption edit bumps the version');
    } finally {
      await db.query('rollback');
    }
  });
});

describe('group B: forecast, initiatives, owners, campaigns, edit log, reset', () => {
  test('forecast: 2025 stage-to-confirmed rates shown; projection vs target and plan', async () => {
    const rates = await all(`select * from get_stage_close_rates('2025-03-15')`);
    // Only deals closed by 15 Mar count: warm 16 of 16 confirmed at every stage, cold 1 of 5; each row says which basis it uses.
    assert.deepEqual(rates.map((r) => [r.kind, r.stage, num(r.confirmed_deals), num(r.closed_deals)]).filter((r) => r[1] === 'proposal_sent'), [['cold', 'proposal_sent', 1, 5], ['warm', 'proposal_sent', 16, 16]]);
    assert.ok(rates.every((r) => r.rate_basis && r.rate_basis.length > 5));
    const f = await one(`select * from get_forecast('2025-03-15')`);
    assert.equal(num(f.confirmed), 17);
    assert.equal(num(f.target), 28);
    assert.ok(num(f.projected_confirmed) > 17);
    assert.equal(num(f.projected_confirmed), 24.6); // one engine: shrunk rate x stage factor x time factor
    assert.ok(rates.every((r) => num(r.close_rate) > 0 && num(r.close_rate) < 1));
    assert.equal(num(rates.find((r) => r.kind === 'warm').close_rate), 0.9048); // (16 + 3) / (16 + 5)
    assert.equal(num(rates.find((r) => r.kind === 'cold').close_rate), 0.4); // (1 + 3) / (5 + 5)
    assert.deepEqual([num(f.plan_2025_lakh), num(f.plan_low_lakh), num(f.plan_base_lakh), num(f.plan_stretch_lakh)], [14.0, 6.2, 16.4, 28.3]);
    assert.equal(num(f.coverage), num(f.projected_vs_target)); // (signed + weighted pipeline) / target
  });
  test('initiatives (v5): five bets in order + whole target; owners are roles; KPIs and flags', async () => {
    const rows = await all(`select * from get_initiatives('2025-03-15')`);
    assert.deepEqual(rows.map((r) => r.id), ['TARGET', 'B1', 'B2', 'B3', 'B4', 'B5']);
    const bets = rows.filter((r) => r.id !== 'TARGET');
    assert.deepEqual(bets.map((r) => r.name), ['Payment terms', '7-day rule', 'Warm-intro engine', 'Outcome add-ons', 'Inbound data room']);
    assert.deepEqual(bets.map((r) => num(r.score_lakh)), [2.38, 2.1, 3.1, 0.8, 0.75]);
    assert.deepEqual(bets.map((r) => num(r.hours_budget)), [30, 84, 170, 25, 85]);
    assert.deepEqual(bets.map((r) => r.owner_role), ['Contracts', 'Account owners', 'Intro lead', 'Offer lead', 'Offer lead']);
    assert.ok(rows.every((r) => r.flag));
    assert.equal(rows.find((r) => r.id === 'B4').flag, 'insufficient data');
    assert.match(rows.find((r) => r.id === 'B1').kpi, /At T-30: value of signed cash scheduled \(due\) before T-7/);
    assert.match(rows.find((r) => r.id === 'B1').kpi2, /matured invoices paid on time/);
    const b2 = rows.find((r) => r.id === 'B2');
    assert.match(b2.kpi, /1 of 60/);
    assert.equal(b2.need, '80%'); assert.equal(b2.need2, '90%'); assert.match(b2.kpi2, /Coverage/);
    assert.ok(b2.current_value2 && b2.flag2);
    assert.match(b2.mechanism, /lowest load/);
    assert.match(rows.find((r) => r.id === 'B3').mechanism, /24 sponsors x 2 intro asks x 30%/);
    const t = rows.find((r) => r.id === 'TARGET');
    assert.equal(t.owner_role, 'Head');
    assert.match(t.current_value2, /8 by T-45, 18 by T-30/);
  });
  test('inbound page KPI at 15 Mar: 15 inbound brands, scale; stop when under 1 a week for 3 weeks', async () => {
    const n = await one(`select * from get_inbound_page('2025-03-15')`);
    assert.equal(num(n.total_inbound), 15);
    assert.equal(n.flag, 'scale'); // 2.0 a week (>= 2 scale)
    await db.query('begin');
    try {
      await db.query(`select update_flag_threshold('inbound_need_per_week', 10)`); // every one of the last 3 weeks is under the need
      assert.equal((await one(`select flag from get_decision_flags('2025-03-15') where key = 'inbound_page'`)).flag, 'stop');
    } finally {
      await db.query('rollback');
    }
  });
  test('considered, not chosen: cold mailing (20-brand test), decoy pricing, CSR, F&B (0.40), in-kind as cash', async () => {
    const c = await all('select * from get_considered_bets()');
    assert.deepEqual(c.map((r) => r.name), ['Mass cold mailing', 'Decoy pricing', 'CSR track', 'F&B package', 'In-kind counted as cash']);
    assert.match(c[0].reason, /20-brand test.*0 meetings by week 4/);
    assert.equal(num(c[3].score), 0.4);
    assert.equal(c[2].score, null);
    assert.match(c[2].evidence, /no evidence/i);
  });
  test('whole target (deck slide 3): change = move add-on time to closing; stop under 80% at T-30 = protect the base', async () => {
    const c = await one(`select flag, action from get_decision_flags('2025-03-15') where key = 'pace'`);
    assert.deepEqual([c.flag, c.action], ['change', 'Move add-on time to closing']);
    await db.query('begin');
    try {
      await db.query(`select update_flag_threshold('pace_change_below', 0.95)`);
      const f = await one(`select flag, action from get_decision_flags('2025-03-15') where key = 'pace'`);
      assert.deepEqual([f.flag, f.action], ['stop', 'Protect the base']);
    } finally {
      await db.query('rollback');
    }
  });
  test('owner workload: Kabir Shah owns 126 of 180 brands', async () => {
    const w = await all(`select * from get_owner_workload('2025-03-15')`);
    assert.equal(num(w.find((r) => r.owner_name === 'Kabir Shah').brands_owned), 126);
    assert.equal(w.reduce((s, r) => s + num(r.brands_owned), 0), 180);
  });
  test('tasks link to initiatives', async () => {
    await db.query('begin');
    try {
      await db.query(`select * from create_tasks('[{"title":"Ask alumni for intros","owner_id":"T01","initiative_id":"B3"}]'::jsonb)`);
      const i = await one(`select open_tasks from get_initiatives('2025-03-15') where id = 'B3'`);
      assert.equal(num(i.open_tasks), 1);
      assert.equal((await all(`select * from list_tasks(p_initiative_id => 'B3')`)).length, 1);
    } finally {
      await db.query('rollback');
    }
  });
  test('campaigns: create, reassign owner, set dates; logged; reset restores', async () => {
    await db.query('begin');
    try {
      await db.query(`select set_config('request.headers', '{"x-sgc-actor":"test user","x-sgc-asof":"2025-03-15"}', true)`);
      const c = await one(`select * from upsert_campaign('{"campaign_name":"Alumni intros","channel":"introduction","owner_id":"T05","planned_start":"2025-03-17","planned_end":"2025-04-05"}'::jsonb)`);
      assert.equal(c.sponsor_campaign_id, 'SC07');
      assert.equal(c.owner_name, 'Nisha Rao');
      await db.query(`select upsert_campaign('{"sponsor_campaign_id":"SC01","owner_id":"T03"}'::jsonb)`);
      const log = await all(`select * from edit_log where entity = 'sponsor_campaigns' order by id`);
      assert.ok(log.some((l) => l.action === 'create' && l.entity_id === 'SC07' && l.actor === 'test user'));
      const own = log.find((l) => l.entity_id === 'SC01' && l.field === 'owner_id');
      assert.deepEqual([own.old_value, own.new_value, own.as_of], ['T02', 'T03', '2025-03-15']);
      await db.query('select reset_demo_data()');
      assert.equal((await one(`select owner_id from sponsor_campaigns where sponsor_campaign_id = 'SC01'`)).owner_id, 'T02');
      assert.equal(num((await one(`select count(*) n from sponsor_campaigns`)).n), 6);
    } finally {
      await db.query('rollback');
    }
  });
  test('edit log: stage change shows old and new stage; assumption, setting, threshold, task edits are all logged', async () => {
    await db.query('begin');
    try {
      await db.query(`select set_config('request.headers', '{"x-sgc-actor":"web user","x-sgc-asof":"2025-04-20"}', true)`);
      await db.query(`select change_opportunity_stage('O053', 'partner_confirmed', '2025-04-20 23:59:00+05:30')`);
      await db.query(`select update_assumption('close_rate_new', 0.4)`);
      await db.query(`select update_setting('payment_terms_days', 14)`);
      await db.query(`select update_flag_threshold('pace_change_below', 0.75)`);
      const [t] = (await db.query(`select * from create_tasks('[{"title":"Call Cedar","owner_id":"T01"}]'::jsonb)`)).rows;
      await db.query(`select update_task($1, '{"status":"done"}'::jsonb)`, [t.id]);
      const log = await all('select * from edit_log order by id');
      const stage = log.find((l) => l.action === 'stage change');
      assert.deepEqual([stage.entity_id, stage.old_value, stage.new_value, stage.actor, stage.as_of], ['O053', 'negotiating', 'partner_confirmed', 'web user', '2025-04-20']);
      for (const [entity, field] of [['assumptions', 'value'], ['settings', 'value'], ['flag_thresholds', 'value'], ['tasks', 'status']]) {
        assert.ok(log.some((l) => l.entity === entity && l.field === field), `${entity}.${field} logged`);
      }
      assert.ok(log.some((l) => l.entity === 'tasks' && l.action === 'create'));
      // seed functions do not flood the log (the terms change re-derived 21 invoices silently)
      assert.equal(log.filter((l) => l.entity === 'payments').length, 1); // only the auto-invoice for O053
    } finally {
      await db.query('rollback');
    }
  });
  test('reset demo data removes app edits and tasks, keeps the dataset, logs the reset', async () => {
    await db.query('begin');
    try {
      await db.query(`select change_opportunity_stage('O053', 'partner_confirmed', '2025-04-20 23:59:00+05:30')`);
      await db.query(`select * from create_tasks('[{"title":"x"}]'::jsonb)`);
      await db.query(`select update_assumption('close_rate_existing', 0.5)`);
      await db.query('select reset_demo_data()');
      assert.equal(num((await one(`select partnerships_actual from get_targets('2025-04-20')`)).partnerships_actual), 24);
      assert.equal(num((await one('select count(*) n from tasks')).n), 0);
      assert.equal(num((await one(`select collected_lakh from plan_2026() where step = 2`)).collected_lakh), 16.1);
      assert.equal(num((await one(`select count(*) n from opportunity_history`)).n), 228);
      assert.equal((await one(`select action from edit_log order by id desc limit 1`)).action, 'reset');
    } finally {
      await db.query('rollback');
    }
  });
});

describe('group D: data checks, replay, what changed, budgets, reload, Monday brief', () => {
  test('data checks: every trap passes against hand-verified values', async () => {
    const rows = await all('select * from get_data_checks()');
    assert.ok(rows.length >= 10);
    for (const r of rows) assert.equal(r.pass, true, `${r.trap}: ${r.check_name} -> ${r.actual}`);
    const traps = new Set(rows.map((r) => r.trap));
    for (const t of ['Duplicate IDs', 'Trailing blank rows', 'Version histories read as of a date', 'Target change on 15 Mar',
      'Cobalt Learning withdrawal', 'Post-event dates', 'In-kind vs cash', 'Activations are association only']) assert.ok(traps.has(t), t);
  });
  test('data checks fail when the data changes (Cobalt withdrawal removed)', async () => {
    await db.query('begin');
    try {
      await db.query(`delete from opportunity_history where opportunity_id = 'O006' and stage = 'withdrawn'`);
      const c = await one(`select * from get_data_checks() where trap = 'Cobalt Learning withdrawal'`);
      assert.equal(c.pass, false);
      assert.equal(c.actual, '20 then 20');
    } finally {
      await db.query('rollback');
    }
  });
  test('explain_change 19 -> 20 Mar: 20 then 19, Cobalt Learning withdrew (-₹80,000)', async () => {
    const rows = await all(`select * from explain_change('2025-03-19', '2025-03-20')`);
    const s = rows.find((r) => r.change_type === 'summary' && r.entity === 'Confirmed partnerships');
    assert.deepEqual([s.from_value, s.to_value, num(s.value_inr)], ['20', '19', -1]);
    const w = rows.find((r) => r.change_type === 'withdrawal');
    assert.match(w.entity, /Cobalt Learning/);
    assert.equal(num(w.value_inr), -80000);
    const v = rows.find((r) => r.entity === 'Confirmed value');
    assert.equal(num(v.from_value), 1740000); // ₹17.4L on 19 Mar
  });
  test('explain_change 1 -> 15 Mar: confirmed 10 -> 17, target 20 -> 28', async () => {
    const rows = await all(`select * from explain_change('2025-03-01', '2025-03-15') where change_type = 'summary'`);
    const by = Object.fromEntries(rows.map((r) => [r.entity, [r.from_value, r.to_value]]));
    assert.deepEqual(by['Confirmed partnerships'], ['10', '17']);
    assert.deepEqual(by['Target (partnerships)'], ['20', '28']);
  });
  test('replay week and backtest: first firing weeks and hours saved', async () => {
    const weeks = (await all('select * from replay_weeks()')).map((w) => w.week_end);
    assert.equal(weeks[0], '2025-01-20');
    assert.equal(weeks[weeks.length - 1], '2025-04-12');
    const rw = await one(`select * from get_replay_week('2025-03-17')`);
    assert.ok(rw.flags.pace && rw.top_action);
    const bt = await all('select * from get_backtest()');
    const cold = bt.find((b) => b.rule_key === 'cold_follow_ups');
    assert.equal(cold.first_fired, '2025-02-10');
    assert.ok(num(cold.hours_saved) > 0);
    assert.equal(bt.find((b) => b.rule_key === 'seven_day').first_fired, '2025-02-17'); // needs 15 qualified brands before a verdict
    assert.equal(bt.find((b) => b.rule_key === 'idle_qualified').first_fired, '2025-01-27');
  });
  test('budgets: cost per ₹ raised by campaign; campaign rows simulated; bet budgets are [A] (acquisition ₹15,000)', async () => {
    const rows = await all(`select * from get_budget_summary($1)`, [D]);
    const sc04 = rows.find((r) => r.scope_id === 'SC04');
    assert.equal(num(sc04.cost_per_rupee_raised), 0.0075); // ₹5,000 / ₹6,70,000
    assert.equal(rows.find((r) => r.scope_id === 'SC01').cost_per_rupee_raised, null); // nothing raised
    assert.ok(rows.filter((r) => r.scope === 'campaign').every((r) => r.simulated && r.budget_source === 'simulated'));
    const bets = rows.filter((r) => r.scope === 'initiative');
    assert.ok(bets.every((r) => r.budget_source === 'assumption'));
    assert.equal(bets.reduce((s, r) => s + num(r.budget_inr), 0), 15000);
  });
  test('Monday brief at 15 Mar: pace, amber flags, one action per kind, ranked by rupees, split by owner', async () => {
    const rows = await all(`select * from get_monday_brief('2025-03-15')`);
    assert.equal(rows.filter((r) => r.section === 'pace').length, 1);
    const actions = rows.filter((r) => r.section === 'action');
    assert.equal(actions.length, 3);
    assert.ok(actions.every((a) => a.due_date === '2025-03-22' && a.owner_name));
    const ranked = await all(`select * from get_top_actions('2025-03-15')`);
    assert.deepEqual(ranked.map((a) => a.title), actions.map((a) => a.title));
    assert.equal(new Set(ranked.map((a) => a.kind)).size, ranked.length, 'similar actions are grouped');
    assert.deepEqual(ranked.map((a) => num(a.expected_cash_inr)), ranked.map((a) => num(a.expected_cash_inr)).sort((x, y) => y - x));
    for (const a of ranked) {
      assert.ok(a.owners.every((o) => o.owner_id && o.n > 0), a.title);
      assert.ok(a.owners.map((o) => o.owner_name).every((n) => ['Meera Iyer', 'Nisha Rao', 'Riya Kapoor'].includes(n)), 'account owners only');
    }
  });
  test('the cash shown for sending proposals is exactly what the forecast gains, with no one-day cliff', async () => {
    const forecast = async (d) => num((await one(`select projected_cash_before_event_inr v from get_forecast('${d}')`)).v);
    const shown = {};
    for (const d of ['2025-03-14', '2025-03-15']) {
      shown[d] = num((await one(`select expected_cash_inr v from get_top_actions('${d}') where kind = 'idle'`)).v);
      const before = await forecast(d);
      for (const r of await all(`select * from get_rebalance_plan('${d}')`)) {
        await db.query('select open_opportunity(p_brand_id => $1, p_owner_id => $2, p_effective_at => $3)', [r.brand_id, r.suggested_owner_id, `${d}T23:00:00+05:30`]);
      }
      assert.ok(Math.abs((await forecast(d)) - before - shown[d]) <= 2, `${d}: shown ${shown[d]}, forecast moved ${(await forecast(d)) - before}`);
      await db.query('select reset_demo_data()');
    }
    assert.ok(shown['2025-03-15'] > 0.8 * shown['2025-03-14'], 'one day later the proposals are worth a little less, not nothing');
  });
  test('the what-if with no changes equals the action; fewer, later or lower never gives more', async () => {
    const f = async (args) => num((await one(`select added_cash_inr v from what_if_proposals('2025-03-15'${args})`)).v);
    const all_ = await f('');
    assert.equal(all_, num((await one(`select expected_cash_inr v from get_top_actions('2025-03-15') where kind = 'idle'`)).v));
    for (const args of [', p_brands => 3', ', p_delay_days => 7', ', p_rate => 0.3']) assert.ok(await f(args) < all_, args);
    assert.equal(await f(', p_brands => 0'), 0);
  });
  test('full reload (upload path): clear, reload with the same cleaning rules, checks pass again', async () => {
    const { readDataset } = await import('../scripts/lib/dataset.mjs');
    const fs = await import('node:fs');
    const { tables, report } = await readDataset(fs.readFileSync('data/Sponsor_Dataset.xlsx'));
    await db.query('begin');
    try {
      await db.query('select clear_all_data()');
      assert.equal(num((await one('select count(*) n from brands')).n), 0);
      for (const t of ['read_me', 'field_guide', 'event', 'targets', 'brands', 'sponsor_contacts', 'sponsor_campaigns',
        'sponsor_interactions', 'brand_qualification', 'partner_opportunities', 'opportunity_history', 'sponsor_activations']) {
        const cols = tables[t].columns.map((c) => `"${c}"`).join(', ');
        await db.query(`insert into ${t} (${cols}) select ${cols} from jsonb_populate_recordset(null::${t}, $1::jsonb)`, [JSON.stringify(tables[t].rows)]);
      }
      await db.query('select record_import($1::jsonb, $2)', [JSON.stringify(report), 'upload: test.xlsx']);
      await db.query('select seed_app_data()');
      const checks = await all('select * from get_data_checks()');
      assert.ok(checks.every((c) => c.pass));
      assert.equal((await one(`select action from edit_log order by id desc limit 1`)).action, 'dataset load');
    } finally {
      await db.query('rollback');
    }
  });
});

describe('edits update analytics everywhere (owner requirement 5)', () => {
  const AS = '2025-03-15';
  const snap = async () => ({
    funnel: await one(`select * from get_funnel('${AS}')`),
    targets: await one(`select * from get_targets('${AS}')`), // what the chatbot's get_targets / get_funnel tools return
    forecast: await one(`select * from get_forecast('${AS}')`),
    cash: await one(`select * from get_cash_position('${AS}')`),
    flags: await all(`select key, metric, flag from get_decision_flags('${AS}') order by key`),
    inits: await all(`select id, flag, current_value from get_initiatives('${AS}') order by id`),
    deadlines: await all(`select opportunity_id, stage, value_inr, is_red from get_deadlines('${AS}') order by opportunity_id`),
    strategy: await one(`select * from get_deadline_strategy('${AS}')`),
    brief: await all(`select section, title, detail from get_monday_brief('${AS}') order by ord`),
  });
  test('confirming one opportunity moves the funnel, forecast, cash, flags, deadlines and the chatbot tool answers; reset restores them', async () => {
    await db.query('begin');
    try {
      const before = await snap();
      const prev = await one(`select * from get_targets('2025-03-14')`);
      await db.query(`select change_opportunity_stage('O032', 'partner_confirmed', '${AS} 12:00:00+05:30')`);
      const after = await snap();
      // funnel
      assert.equal(num(after.funnel.confirmed), num(before.funnel.confirmed) + 1);
      assert.equal(num(after.funnel.open_opportunities), num(before.funnel.open_opportunities) - 1);
      assert.equal(num(after.funnel.confirmed_cash_inr), num(before.funnel.confirmed_cash_inr) + 55000);
      // the numbers the chatbot tools return (get_targets / get_funnel run these same functions)
      assert.equal(num(after.targets.partnerships_actual), num(before.targets.partnerships_actual) + 1);
      assert.equal(num(after.targets.partnerships_gap), num(before.targets.partnerships_gap) - 1);
      // forecast
      assert.notEqual(after.forecast.projected_confirmed, before.forecast.projected_confirmed);
      assert.ok(num(after.forecast.projected_confirmed) > num(before.forecast.projected_confirmed) - 0.0001);
      // cash: signed cash rises, and the new invoice appears
      assert.equal(num(after.cash.signed_cash_inr), num(before.cash.signed_cash_inr) + 55000);
      assert.equal(num(after.cash.invoices), num(before.cash.invoices) + 1);
      // initiative flags: the pace metric text and the initiatives' current values are recomputed
      assert.notDeepEqual(after.flags, before.flags);
      assert.notDeepEqual(after.inits, before.inits);
      // deadlines: the deal changes stage (now a confirmed cash deal awaiting payment)
      const d0 = before.deadlines.find((r) => r.opportunity_id === 'O032');
      const d1 = after.deadlines.find((r) => r.opportunity_id === 'O032');
      assert.ok(d0 && d1);
      assert.notEqual(d1.stage, d0.stage);
      assert.equal(d1.stage, 'partner_confirmed');
      // earlier date unchanged (snapshots stay correct)
      assert.equal(num((await one(`select * from get_targets('2025-03-14')`)).partnerships_actual), num(prev.partnerships_actual));
      // reset restores everything
      await db.query('select reset_demo_data()');
      const reset = await snap();
      assert.equal(num(reset.funnel.confirmed), num(before.funnel.confirmed));
      assert.equal(num(reset.cash.signed_cash_inr), num(before.cash.signed_cash_inr));
    } finally {
      await db.query('rollback');
    }
  });
  test('a task edit refreshes owner workload (open and overdue) and the rebalance load', async () => {
    await db.query('begin');
    try {
      const w0 = (await all(`select * from get_owner_workload('${AS}')`)).find((r) => r.owner_id === 'T03');
      await db.query(`select create_tasks('[{"title":"edit propagation","owner_id":"T03","due_date":"2025-03-01"}]'::jsonb, 'user')`);
      const w1 = (await all(`select * from get_owner_workload('${AS}')`)).find((r) => r.owner_id === 'T03');
      assert.equal(num(w1.open_tasks), num(w0.open_tasks) + 1);
      assert.equal(num(w1.overdue_tasks), num(w0.overdue_tasks) + 1);
      // the rebalance counts open tasks in the load, so Meera's batch share shrinks
      const plan = await all(`select suggested_owner_id from get_rebalance_plan('${AS}')`);
      assert.ok(plan.filter((r) => r.suggested_owner_id === 'T03').length <= 6);
    } finally {
      await db.query('rollback');
    }
  });
});

describe('deadline strategy flag', () => {
  for (const d of ['2025-03-01', '2025-03-15', '2025-04-07']) {
    test(`strategy at ${d}: counts match the deadlines, flag follows the 30% / 50% bands, initiative linked`, async () => {
      const rows = await all(`select * from get_deadlines('${d}')`);
      const s = await one(`select * from get_deadline_strategy('${d}')`);
      const red = rows.filter((r) => r.is_red).length;
      assert.equal(num(s.open_deals), rows.length);
      assert.equal(num(s.red_deals), red);
      const share = rows.length ? red / rows.length : 0;
      const expected = rows.length === 0 ? 'insufficient data' : red >= 3 && share >= 0.5 ? 'stop' : red >= 3 && share >= 0.3 ? 'change' : 'on target';
      assert.equal(s.flag, expected);
      if (expected === 'change' || expected === 'stop') {
        assert.ok(['B1', 'B2', 'TARGET'].includes(s.initiative_id));
        assert.ok(s.action && /Review the matching initiative/.test(s.action));
      }
    });
  }
  test('no strategy action in review mode', async () => {
    const s = await one(`select * from get_deadline_strategy('2025-04-20')`);
    assert.equal(s.action, null);
  });
});

describe('forecast: rates by channel, no look-ahead, tasks never move it', () => {
  test('rates use only deals closed before the as-of date: earlier dates have fewer closed deals, 20 Apr more than 15 Mar', async () => {
    const closed = async (d) => num((await one(`select sum(closed_deals) n from get_stage_close_rates('${d}') where stage = 'proposal_sent'`)).n);
    const [a, b, c] = [await closed('2025-02-15'), await closed('2025-03-15'), await closed('2025-04-20')];
    assert.ok(a < b && b < c, `closed deals ${a} < ${b} < ${c}`);
    // a deal confirmed after the date must not be in that date's rates
    const warm = await one(`select closed_deals, confirmed_deals from get_stage_close_rates('2025-03-15') where kind = 'warm' and stage = 'proposal_sent'`);
    assert.equal(num(warm.confirmed_deals), 16);
  });
  test('a small sample shrinks toward the deck\'s 60% (k = 5), and the formula is shown', async () => {
    const r = await one(`select rate_basis, close_rate, closed_deals from get_stage_close_rates('2025-02-15') where kind = 'cold' and stage = 'proposal_sent'`);
    assert.match(r.rate_basis, /\(\d+ wins \+ 5 x 0\.60?\) \/ \(\d+ closed \+ 5\)/);
    assert.ok(Math.abs(num(r.close_rate) - 0.6) < 0.25); // few closed deals: close to the prior
  });
  test('creating tasks never changes the forecast; creating an opportunity does', async () => {
    await db.query('begin');
    try {
      const f0 = await one(`select projected_confirmed, coverage, expected_new_deals from get_forecast('2025-03-15')`);
      await db.query(`select create_tasks('[{"title":"t1","owner_id":"T03","due_date":"2025-03-20"},{"title":"t2","owner_id":"T01","due_date":"2025-03-21"}]'::jsonb, 'user')`);
      await db.query(`select update_task((select max(id) from tasks), '{"status":"done"}'::jsonb)`);
      const f1 = await one(`select projected_confirmed, coverage, expected_new_deals from get_forecast('2025-03-15')`);
      assert.deepEqual(f1, f0);
      const [idle] = await all(`select * from list_idle_qualified('2025-03-15') where kind = 'warm' limit 1`);
      await db.query(`select open_opportunity($1, 'T03', 'proposal_sent', null, 'cash', '2025-03-15 23:59:00+05:30')`, [idle.brand_id]);
      const f2 = await one(`select projected_confirmed from get_forecast('2025-03-15')`);
      assert.ok(num(f2.projected_confirmed) > num(f0.projected_confirmed));
    } finally {
      await db.query('rollback');
    }
  });
  test('new opportunities use the Plan page new-opportunity close rate (0.50 [A]): 11 rebalanced deals move 24.6 -> 30; editing the rate moves it', async () => {
    await db.query('begin');
    try {
      const plan = await all(`select * from get_rebalance_plan('2025-03-15')`);
      assert.equal(plan.length, 11);
      for (const r of plan) await db.query(`select open_opportunity($1, $2, 'proposal_sent', null, 'cash', '2025-03-15T23:59:00+05:30')`, [r.brand_id, r.suggested_owner_id]);
      const f = await one(`select projected_confirmed from get_forecast('2025-03-15')`);
      assert.equal(num(f.projected_confirmed), 30); // 24.6 + 11 x 0.50 x time factor
      const nw = await all(`select * from get_forecast_stages('2025-03-15') where kind = 'new'`);
      assert.equal(nw.reduce((s, r) => s + num(r.open_opportunities), 0), 11);
      assert.ok(nw.every((r) => num(r.close_rate) === 0.5 && /\[A\]/.test(r.rate_basis)));
      await db.query(`select update_assumption('close_rate_new', 0.3)`);
      assert.ok(num((await one(`select projected_confirmed from get_forecast('2025-03-15')`)).projected_confirmed) < 30); // lower rate, lower forecast
    } finally {
      await db.query('rollback');
    }
  });
  test('backtest: weekly forecast vs the final 24; error at 15 Mar is +0.6 (24.6 vs 24); within 0.5 by 12 Apr', async () => {
    const rows = await all('select * from get_forecast_backtest()');
    assert.ok(rows.length >= 13);
    assert.ok(rows.every((r) => num(r.actual_final) === 24));
    const d15 = rows.find((r) => String(r.week_end) === '2025-03-15');
    assert.equal(num(d15.forecast), 24.6);
    assert.equal(num(d15.error), 0.6);
    assert.equal(num(d15.error_pct), 0.0258);
    assert.ok(Math.abs(num(rows.find((r) => String(r.week_end) === '2025-04-12').error)) <= 0.5); // smoothing leaves a small residual on the last open deals
  });
});

describe('final build: forecast = shrunk rate x stage factor x time factor; PRD controlled fixture', () => {
  test('15 Mar: no prospecting deal above 0.65; negotiating above prospecting inside a channel; same deal, same chance', async () => {
    const deals = await all(`select * from get_forecast_deals('2025-03-15') where not is_new`);
    assert.ok(deals.length > 20);
    for (const d of deals.filter((x) => x.stage === 'prospecting')) assert.ok(num(d.p_close) <= 0.65, `${d.opportunity_id} ${d.p_close}`);
    for (const kind of ['warm', 'cold']) {
      const avg = (st) => { const r = deals.filter((x) => x.kind === kind && x.stage === st); return r.length ? r.reduce((a, x) => a + num(x.p_close), 0) / r.length : null; };
      const p = avg('prospecting'); const n = avg('negotiating');
      if (p !== null && n !== null) assert.ok(n > p, `${kind}: negotiating ${n} vs prospecting ${p}`);
    }
    const again = await all(`select opportunity_id, p_close_by_event from get_forecast_deals('2025-03-15') order by 1`);
    const first = await all(`select opportunity_id, p_close_by_event from get_forecast_deals('2025-03-15') order by 1`);
    assert.deepEqual(first, again);
  });
  test('the raw history rate is returned beside the modelled probability', async () => {
    const d = await one(`select * from get_forecast_deals('2025-03-15') where not is_new and kind = 'warm' limit 1`);
    assert.ok(num(d.raw_rate) >= 0 && num(d.shrunk_rate) > 0 && num(d.stage_factor) > 0);
    assert.ok(Math.abs(num(d.p_close) - num(d.shrunk_rate) * num(d.stage_factor)) < 0.0002);
  });
  test('PRD fixture: A 2L (1.5L paid), B 1L (0.3L paid), C 3L negotiating at 40% close and 80% payment: forecast 3.60L, then 3.75L after 0.5L to A', async () => {
    const f = async (recA, recB) => {
      const receipts = recA + recB; const signed = 300000; const outstanding = signed - receipts;
      return { receipts, outstanding, collection: receipts / signed,
        weighted: 300000 * 0.4 * 0.8,
        forecast: num((await one(`select forecast_cash_formula($1,$2,$3,$4,$5,$6) v`, [receipts, outstanding, 0.70, 300000, 0.4, 0.8])).v) };
    };
    const a = await f(150000, 30000);
    assert.equal(a.receipts, 180000); assert.equal(a.outstanding, 120000); assert.equal(a.collection, 0.6);
    assert.equal(Math.round(a.weighted), 96000); assert.equal(Math.round(a.forecast), 360000);
    const b = await f(200000, 30000);
    assert.equal(b.receipts, 230000); assert.equal(b.outstanding, 70000);
    assert.equal(Math.round(b.collection * 10000) / 100, 76.67); assert.equal(Math.round(b.forecast), 375000);
  });
});

describe('the idle-brand action never silently disappears', () => {
  test('every day of the season: present whenever brands are idle, with what it is still worth', async () => {
    const db = await connect('local'); await seedDatabase(db);
    const gone = [];
    for (let t = Date.parse('2025-02-17'); t <= Date.parse('2025-04-11'); t += 86_400_000) {
      const d = new Date(t).toISOString().slice(0, 10);
      const idle = (await db.query('select count(*)::int n from get_rebalance_plan($1::date)', [d])).rows[0].n;
      const review = (await db.query('select is_review_mode($1::date) r', [d])).rows[0].r;
      if (!idle || review) continue;
      const row = (await db.query("select detail from get_top_actions($1::date) where kind = 'idle'", [d])).rows[0];
      if (!row || !/Worth about [0-9.]+ signed deals \(₹[0-9.]+L\)/.test(row.detail) || /₹0\.0L/.test(row.detail)) gone.push(`${d}: ${row?.detail ?? 'missing'}`);
    }
    assert.deepEqual(gone, []);
  });
});

