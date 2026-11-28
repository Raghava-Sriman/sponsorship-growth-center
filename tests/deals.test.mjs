// New deal and mark lost / withdrawn (sql/06_deals.sql). Local PGlite only; every test runs inside begin / rollback.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local', quiet: true });
import { connect, seedDatabase } from '../scripts/lib/db.mjs';

const TARGET = process.env.TEST_TARGET || 'local';
const AS = '2025-03-15';
const EFF = `${AS} 23:59:00+05:30`;
let db;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const all = async (sql, params) => (await db.query(sql, params)).rows;
const num = (v) => Number(v);

before(async () => {
  db = await connect(TARGET);
  if (TARGET === 'local') await seedDatabase(db);
});
after(async () => db && (await db.close()));

const snap = async () => ({
  funnel: await one(`select * from get_funnel('${AS}')`),
  targets: await one(`select * from get_targets('${AS}')`),
  forecast: await one(`select * from get_forecast('${AS}')`),
  cash: await one(`select * from get_cash_position('${AS}')`),
  flags: await all(`select key, metric, flag from get_decision_flags('${AS}') order by key`),
  deadlines: await all(`select opportunity_id, stage, is_red from get_deadlines('${AS}') order by opportunity_id`),
  idle: await all(`select brand_id from list_idle_qualified('${AS}')`),
  pace: await one(`select * from get_pace('${AS}')`),
  workload: await all(`select owner_id, open_opportunities, brands_owned from get_owner_workload('${AS}') order by owner_id`),
});

// a brand-new brand with a 95k Partner-tier deal, cash, account owner Meera Iyer (T03), brand owner Kabir Shah (T02)
const createDeal = (name, stage = 'proposal_sent', extra = {}) => one(
  `select * from new_deal(p_brand_name => $1, p_industry => $2, p_brand_owner_id => $3, p_campaign_id => $4, p_tier => $5,
      p_support_type => $6, p_owner_id => $7, p_stage => $8, p_expected_sign_date => $9, p_effective_at => $10)`,
  [name, extra.industry ?? 'Test industry', 'T02', 'SC02', extra.tier === undefined ? 'Partner' : extra.tier, extra.support ?? 'cash', 'T03', stage, '2025-04-01', EFF]);

describe('new deal', { skip: TARGET !== 'local' }, () => {
  test('a new brand and deal at 15 Mar: U ids, source-shaped rows, funnel / forecast / workload / deadlines move; confirming moves cash, pace and flags', async () => {
    await db.query('begin');
    try {
      const before = await snap();
      const h = await createDeal('Zephyr Foods');
      assert.match(h.history_id, /^UH/);
      assert.match(h.opportunity_id, /^UO/);
      assert.match(h.brand_id, /^UB/);
      assert.equal(h.stage, 'proposal_sent');
      assert.equal(num(h.proposed_value_inr), 95000);
      assert.equal(h.recorded_by, 'app');
      // source-shaped rows
      const brand = await one(`select * from brands where brand_id = $1`, [h.brand_id]);
      assert.equal(brand.brand_name, 'Zephyr Foods');
      assert.equal(brand.owner_id, 'T02');
      const q = await one(`select * from brand_qualification where brand_id = $1`, [h.brand_id]);
      assert.match(q.history_id, /^UQ/);
      assert.equal(q.qualification_status, 'qualified');
      assert.equal(q.recorded_by, 'app');
      const opp = await one(`select * from partner_opportunities where opportunity_id = $1`, [h.opportunity_id]);
      assert.equal(opp.created_in_app, true);
      assert.equal(opp.support_type, 'cash');
      assert.equal(opp.sponsor_campaign_id, 'SC02');
      const det = await one(`select * from list_deal_details() where opportunity_id = $1`, [h.opportunity_id]);
      assert.equal(det.expected_sign_date, '2025-04-01');
      const tier = await one(`select * from list_opportunity_tiers() where opportunity_id = $1`, [h.opportunity_id]);
      assert.equal(tier.tier, 'Partner');
      // analytics after creating (proposal sent)
      const mid = await snap();
      assert.equal(num(mid.funnel.opportunities), num(before.funnel.opportunities) + 1);
      assert.equal(num(mid.funnel.qualified_brands), num(before.funnel.qualified_brands) + 1);
      assert.equal(num(mid.funnel.open_opportunities), num(before.funnel.open_opportunities) + 1);
      assert.equal(num(mid.funnel.proposals), num(before.funnel.proposals) + 1);
      assert.equal(num(mid.funnel.confirmed), num(before.funnel.confirmed));
      assert.ok(num(mid.forecast.projected_confirmed) > num(before.forecast.projected_confirmed));
      assert.equal(mid.idle.length, before.idle.length); // it has an opportunity, so it is not an idle qualified brand
      const w0 = before.workload.find((r) => r.owner_id === 'T03'), w1 = mid.workload.find((r) => r.owner_id === 'T03');
      assert.equal(num(w1.open_opportunities), num(w0.open_opportunities) + 1);
      assert.ok(mid.deadlines.some((r) => r.opportunity_id === h.opportunity_id && r.stage === 'proposal_sent'));
      // confirm it on the same as-of day (same effective time: the later edit must win)
      await db.query(`select change_opportunity_stage($1, 'partner_confirmed', '${EFF}')`, [h.opportunity_id]);
      const after = await snap();
      assert.equal(num(after.funnel.confirmed), num(before.funnel.confirmed) + 1);
      assert.equal(num(after.targets.partnerships_actual), num(before.targets.partnerships_actual) + 1);
      assert.equal(num(after.funnel.confirmed_cash_inr), num(before.funnel.confirmed_cash_inr) + 95000);
      assert.equal(num(after.cash.signed_cash_inr), num(before.cash.signed_cash_inr) + 95000);
      assert.equal(num(after.cash.invoices), num(before.cash.invoices) + 1);
      assert.equal(num(after.cash.invoiced_inr), num(before.cash.invoiced_inr) + 95000);
      assert.ok(after.deadlines.some((r) => r.opportunity_id === h.opportunity_id && r.stage === 'partner_confirmed'));
      // Warm deals close at 100% in the history before 15 Mar, so a warm deal opened at proposal_sent is already counted in full:
      // confirming it moves the confirmed count by one and the open pipeline down by one, while the projected total stays put.
      assert.equal(num(after.forecast.confirmed), num(mid.forecast.confirmed) + 1);
      assert.ok(num(after.forecast.projected_confirmed) >= num(mid.forecast.projected_confirmed) - 0.0001);
      assert.ok(num(mid.forecast.projected_confirmed) > num(before.forecast.projected_confirmed)); // opening the deal is what moved the forecast
      assert.notDeepEqual(after.flags, before.flags);
      assert.match(after.flags.find((r) => r.key === 'pace').metric, /^18 confirmed/);
      assert.equal(num(after.pace.confirmed), 18);
      const inv = await one(`select * from payments where opportunity_id = $1`, [h.opportunity_id]);
      assert.equal(num(inv.invoice_amount_inr), 95000);
      assert.match(inv.note, /SIMULATED/);
      // earlier dates are unchanged
      assert.equal(num((await one(`select * from get_targets('2025-03-14')`)).partnerships_actual), 17 - 0);
      assert.equal((await all(`select * from opportunities_asof('2025-03-14') where opportunity_id = $1`, [h.opportunity_id])).length, 0);
      // edit log: brand creation, opportunity creation and both stage versions
      const log = await all(`select action, entity, entity_id from edit_log`);
      assert.ok(log.some((r) => r.entity === 'brands' && r.entity_id === h.brand_id && r.action === 'create'));
      assert.ok(log.some((r) => r.entity === 'partner_opportunities' && r.entity_id === h.opportunity_id));
      assert.ok(log.filter((r) => r.entity === 'opportunity' && r.entity_id === h.opportunity_id).length >= 2);
      assert.ok(log.some((r) => r.entity === 'brand' && r.entity_id === h.brand_id));
    } finally {
      await db.query('rollback');
    }
  });

  test('a cash deal created directly at partner_confirmed gets its simulated invoice; in-kind does not', async () => {
    await db.query('begin');
    try {
      const a = await createDeal('Cashco', 'partner_confirmed');
      const inv = await all(`select * from payments where opportunity_id = $1`, [a.opportunity_id]);
      assert.equal(inv.length, 1);
      assert.equal(num(inv[0].invoice_amount_inr), 95000);
      assert.equal(num(a.confirmed_value_inr), 95000);
      const k = await createDeal('Kindco', 'partner_confirmed', { support: 'in_kind', tier: 'Associate', industry: 'Other test' });
      assert.equal((await all(`select * from payments where opportunity_id = $1`, [k.opportunity_id])).length, 0);
      const c = await one(`select * from get_cash_position('${AS}')`);
      assert.ok(num(c.signed_in_kind_inr) >= 0);
    } finally {
      await db.query('rollback');
    }
  });

  test('a custom value works without a tier; a value or a tier is required', async () => {
    await db.query('begin');
    try {
      const h = await one(`select * from new_deal(p_brand_name => 'Custom Value Co', p_industry => 'Test industry', p_brand_owner_id => 'T01', p_campaign_id => 'SC04',
        p_value_inr => 73000, p_effective_at => '${EFF}')`);
      assert.equal(num(h.proposed_value_inr), 73000);
      assert.equal(h.owner_id, 'T01'); // account owner defaults to the brand owner
      await db.query('savepoint s');
      await assert.rejects(db.query(`select * from new_deal(p_brand_name => 'No Value Co', p_industry => 'x', p_brand_owner_id => 'T01', p_campaign_id => 'SC04', p_effective_at => '${EFF}')`), /value or choose a tier/);
      await db.query('rollback to savepoint s');
    } finally {
      await db.query('rollback');
    }
  });

  test('an existing idle qualified brand: no new brand or qualification row, idle count drops', async () => {
    await db.query('begin');
    try {
      const [idle] = await all(`select * from list_idle_qualified('${AS}') where kind = 'warm' order by brand_id limit 1`);
      const before = await snap();
      const brands0 = num((await one(`select count(*) n from brands`)).n);
      const h = await one(`select * from new_deal(p_brand_id => $1, p_campaign_id => $2, p_tier => 'Associate', p_effective_at => '${EFF}')`, [idle.brand_id, idle.sponsor_campaign_id]);
      assert.equal(h.brand_id, idle.brand_id);
      assert.equal(num((await one(`select count(*) n from brands`)).n), brands0);
      assert.equal(num((await one(`select count(*) n from brand_qualification where brand_id = $1 and recorded_by = 'app'`, [idle.brand_id])).n), 0);
      const after = await snap();
      assert.equal(after.idle.length, before.idle.length - 1);
      assert.equal(h.owner_id, idle.owner_id); // brand owner by default
      // the same brand cannot get a second open deal
      await db.query('savepoint s');
      await assert.rejects(db.query(`select * from new_deal(p_brand_id => $1, p_campaign_id => 'SC02', p_value_inr => 1000, p_effective_at => '${EFF}')`, [idle.brand_id]), /already has an open opportunity/);
      await db.query('rollback to savepoint s');
    } finally {
      await db.query('rollback');
    }
  });

  test('duplicate brand names are rejected, ignoring case and spaces, also against source brands', async () => {
    await db.query('begin');
    try {
      await createDeal('Zephyr Foods');
      for (const name of ['zephyr foods', '  ZEPHYR    Foods  ']) {
        await db.query('savepoint s');
        await assert.rejects(createDeal(name), /already exists/);
        await db.query('rollback to savepoint s');
      }
      const src = (await one(`select brand_name from brands where brand_id not like 'UB%' order by brand_id limit 1`)).brand_name;
      await db.query('savepoint s');
      await assert.rejects(createDeal(src.toUpperCase()), /already exists/);
      await db.query('rollback to savepoint s');
      assert.equal(num((await one(`select count(*) n from brands where brand_id like 'UB%'`)).n), 1);
    } finally {
      await db.query('rollback');
    }
  });

  test('validation: owner, industry, campaign, stage, review mode', async () => {
    await db.query('begin');
    try {
      const bad = async (sql, re) => { await db.query('savepoint s'); await assert.rejects(db.query(sql), re); await db.query('rollback to savepoint s'); };
      await bad(`select * from new_deal(p_brand_name => 'A1', p_industry => 'x', p_brand_owner_id => 'T99', p_campaign_id => 'SC02', p_value_inr => 1, p_effective_at => '${EFF}')`, /owner/i);
      await bad(`select * from new_deal(p_brand_name => 'A2', p_industry => '', p_brand_owner_id => 'T01', p_campaign_id => 'SC02', p_value_inr => 1, p_effective_at => '${EFF}')`, /Industry/);
      await bad(`select * from new_deal(p_brand_name => 'A3', p_industry => 'x', p_brand_owner_id => 'T01', p_campaign_id => 'NOPE', p_value_inr => 1, p_effective_at => '${EFF}')`, /campaign/);
      await bad(`select * from new_deal(p_brand_name => 'A4', p_industry => 'x', p_brand_owner_id => 'T01', p_campaign_id => 'SC02', p_value_inr => 1, p_stage => 'lost', p_effective_at => '${EFF}')`, /stage/);
      await bad(`select * from new_deal(p_brand_name => 'A5', p_industry => 'x', p_brand_owner_id => 'T01', p_campaign_id => 'SC02', p_value_inr => 1, p_effective_at => '2025-04-20 12:00:00+05:30')`, /Review mode/);
      assert.equal(num((await one(`select count(*) n from brands where brand_id like 'UB%'`)).n), 0); // nothing left behind
    } finally {
      await db.query('rollback');
    }
  });

  test('Gold / Title category exclusivity applies to new deals', async () => {
    await db.query('begin');
    try {
      await createDeal('Gold One', 'proposal_sent', { tier: 'Gold', industry: 'Exclusive test industry' });
      await db.query('savepoint s');
      await assert.rejects(createDeal('Gold Two', 'proposal_sent', { tier: 'Title', industry: 'Exclusive test industry' }), /Category exclusivity/);
      await db.query('rollback to savepoint s');
      assert.equal(num((await one(`select count(*) n from brands where brand_name = 'Gold Two'`)).n), 0); // the failed deal wrote nothing
      // another industry is fine, and a non-exclusive tier in the same industry is fine
      await createDeal('Gold Three', 'proposal_sent', { tier: 'Gold', industry: 'Other exclusive test industry' });
      await createDeal('Assoc Four', 'proposal_sent', { tier: 'Associate', industry: 'Exclusive test industry' });
    } finally {
      await db.query('rollback');
    }
  });

  test('mark lost / withdrawn needs a reason, appends a history row, keeps the reason, never overwrites', async () => {
    await db.query('begin');
    try {
      const h = await createDeal('Closeme Co');
      const hist0 = num((await one(`select count(*) n from opportunity_history where opportunity_id = $1`, [h.opportunity_id])).n);
      for (const reason of ['', '   ', null]) {
        await db.query('savepoint s');
        await assert.rejects(db.query(`select * from close_deal($1, 'lost', $2, '${EFF}')`, [h.opportunity_id, reason]), /reason is required/);
        await db.query('rollback to savepoint s');
      }
      await db.query('savepoint s');
      await assert.rejects(db.query(`select * from close_deal($1, 'maybe', 'x', '${EFF}')`, [h.opportunity_id]), /lost or withdrawn/);
      await db.query('rollback to savepoint s');
      const before = await snap();
      const r = await one(`select * from close_deal($1, 'lost', 'Budget moved to another fest', '${EFF}')`, [h.opportunity_id]);
      assert.equal(r.stage, 'lost');
      assert.equal(num((await one(`select count(*) n from opportunity_history where opportunity_id = $1`, [h.opportunity_id])).n), hist0 + 1);
      assert.equal((await one(`select * from list_deal_details() where opportunity_id = $1`, [h.opportunity_id])).close_reason, 'Budget moved to another fest');
      const after = await snap();
      assert.equal(num(after.funnel.open_opportunities), num(before.funnel.open_opportunities) - 1);
      assert.equal(num(after.funnel.lost), num(before.funnel.lost) + 1);
      assert.ok(!after.deadlines.some((r) => r.opportunity_id === h.opportunity_id));
      await db.query('savepoint s');
      await assert.rejects(db.query(`select * from close_deal($1, 'withdrawn', 'again', '${EFF}')`, [h.opportunity_id]), /already lost/);
      await db.query('rollback to savepoint s');
      // a source deal can be withdrawn too (history appended; the dataset rows stay)
      const src = await one(`select opportunity_id from opportunities_asof('${AS}') where is_open and opportunity_id not like 'UO%'
        and not exists (select 1 from opportunity_history h where h.opportunity_id = opportunities_asof.opportunity_id and h.effective_at > '${EFF}') order by opportunity_id limit 1`);
      const srcHist = num((await one(`select count(*) n from opportunity_history where opportunity_id = $1`, [src.opportunity_id])).n);
      const w = await one(`select * from close_deal($1, 'withdrawn', 'Contact left the company', '${EFF}')`, [src.opportunity_id]);
      assert.equal(w.stage, 'withdrawn');
      assert.equal(num((await one(`select count(*) n from opportunity_history where opportunity_id = $1`, [src.opportunity_id])).n), srcHist + 1);
      const log = await all(`select field, new_value from edit_log where entity = 'deal_details'`);
      assert.ok(log.some((l) => /Budget moved/.test(l.new_value ?? '')));
    } finally {
      await db.query('rollback');
    }
  });

  test('reset_demo_data removes every user-created row and restores the seeded numbers', async () => {
    await db.query('begin');
    try {
      const before = await snap();
      const h = await createDeal('Resetme Co', 'partner_confirmed');
      await db.query(`select close_deal($1, 'withdrawn', 'testing reset', '2025-03-16 23:59:00+05:30')`, [h.opportunity_id]).catch(() => {});
      await db.query('select reset_demo_data()');
      for (const [t, col] of [['brands', "brand_id like 'UB%'"], ['partner_opportunities', "opportunity_id like 'UO%'"],
        ['opportunity_history', "history_id like 'UH%'"], ['brand_qualification', "history_id like 'UQ%'"], ['deal_details', 'true']]) {
        assert.equal(num((await one(`select count(*) n from ${t} where ${col}`)).n), 0, t);
      }
      const after = await snap();
      assert.equal(num(after.funnel.confirmed), num(before.funnel.confirmed));
      assert.equal(num(after.funnel.opportunities), num(before.funnel.opportunities));
      assert.equal(num(after.cash.signed_cash_inr), num(before.cash.signed_cash_inr));
      assert.equal(after.idle.length, before.idle.length);
    } finally {
      await db.query('rollback');
    }
  });

  test('list_brands searches by name, case-insensitively, and flags user-created brands', async () => {
    await db.query('begin');
    try {
      const all0 = await all(`select * from list_brands()`);
      assert.equal(all0.length, 180);
      const h = await createDeal('Searchable Brand');
      const hit = await all(`select * from list_brands('searchABLE')`);
      assert.deepEqual(hit.map((r) => r.brand_id), [h.brand_id]);
      assert.equal(hit[0].user_created, true);
      assert.equal(all0.every((r) => r.user_created === false), true);
    } finally {
      await db.query('rollback');
    }
  });
});
