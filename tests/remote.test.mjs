// Runs the expected-value checks against the live Supabase database through the same RPC path the app uses.
// Usage: npm run test:remote   (needs NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY in .env.local)
// The edit test inserts one history row and removes it (and its simulated invoice) afterwards.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local', quiet: true });
import { createClient } from '@supabase/supabase-js';

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const D = '2025-04-20';
async function rpc(fn, args = {}) {
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return Array.isArray(data) ? data : [data];
}

describe('Supabase: expected values as of 20 Apr 2025', () => {
  test('dedupe counts', async () => {
    const count = async (t, filter) => {
      let q = sb.from(t).select('*', { count: 'exact', head: true });
      if (filter) q = q.eq('recorded_by', 'dataset');
      const { count: n, error } = await q;
      assert.ifError(error);
      return n;
    };
    assert.equal(await count('sponsor_interactions'), 950);
    assert.equal(await count('brand_qualification', true), 433);
    assert.equal(await count('opportunity_history', true), 228);
  });
  test('targets and funnel', async () => {
    const [t] = await rpc('get_targets', { as_of: D });
    assert.equal(t.partnerships_goal, 28);
    assert.equal(t.qualified_goal, 55);
    const [f] = await rpc('get_funnel', { as_of: D });
    assert.deepEqual(
      [f.prospects, f.positive_reply_brands, f.qualified_brands, f.opportunities, f.confirmed, f.confirmed_value_inr, f.confirmed_cash_inr, f.confirmed_in_kind_inr],
      [180, 74, 60, 58, 24, 2240000, 2000000, 240000]);
  });
  test('idle qualified 18 (12 warm); 0 confirmed in SC01/SC03/SC06', async () => {
    const idle = await rpc('list_idle_qualified', { as_of: D });
    assert.equal(idle.length, 18);
    assert.equal(idle.filter((r) => ['SC02', 'SC04', 'SC05'].includes(r.sponsor_campaign_id)).length, 12);
    for (const c of ['SC01', 'SC03', 'SC06']) assert.equal((await rpc('get_funnel', { as_of: D, campaign_id: c }))[0].confirmed, 0);
  });
  test('166 follow-ups, 0 positive; 6 of 7 lost had ask raised; F&B avg 91,667', async () => {
    const [fu] = await rpc('get_follow_up_summary', { as_of: D });
    assert.equal(fu.follow_up_sends, 166);
    assert.equal(fu.follow_up_positive, 0);
    const lost = await rpc('get_lost_deal_pricing', { as_of: D });
    assert.equal(lost.length, 7);
    assert.equal(lost.filter((l) => l.ask_raised && l.first_ask_inr === 125000 && l.peak_ask_inr === 135000).length, 6);
    const fb = (await rpc('get_deal_stats', { as_of: D, group_by: 'industry' })).find((r) => r.group_key === 'Food and beverage');
    assert.equal(fb.deals, 6);
    assert.equal(Math.round(fb.avg_deal_inr), 91667);
  });
  test('2026 plan (v3) 14.0 / 16.1 / 27.6; 0.60 close rate -> 10.8 / 20.4', async () => {
    const p = await rpc('plan_2026');
    assert.deepEqual([1, 2, 6].map((s) => Number(p.find((r) => r.step === s).collected_lakh)), [14.0, 16.1, 27.6]);
    const w = await rpc('plan_2026', { p_overrides: { close_rate_existing: 0.6 } });
    assert.deepEqual([2, 6].map((s) => Number(w.find((r) => r.step === s).collected_lakh)), [10.8, 20.4]);
  });
  test('15 Mar default: 17 of 28, 55 of 55; payments ₹14.2L before the event; all data checks pass', async () => {
    const [t] = await rpc('get_targets', { as_of: '2025-03-15' });
    assert.deepEqual([t.partnerships_actual, t.partnerships_goal, t.qualified_actual, t.qualified_goal], [17, 28, 55, 55]);
    const [c] = await rpc('get_cash_position', { as_of: D });
    assert.equal(c.received_before_event_inr, 1420000);
    const checks = await rpc('get_data_checks');
    assert.ok(checks.length >= 10 && checks.every((x) => x.pass), JSON.stringify(checks.filter((x) => !x.pass)));
  });
  test('anon key: can read tables, cannot write, cannot call functions', async () => {
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, anonKey, { auth: { persistSession: false } });
    const read = await anon.from('brands').select('brand_id', { count: 'exact', head: true });
    assert.ifError(read.error);
    assert.equal(read.count, 180);
    const write = await anon.from('tasks').insert({ title: 'anon write test' });
    assert.ok(write.error, 'anon insert must fail');
    const upd = await anon.from('assumptions').update({ value: 0 }).eq('key', 'cash_share').select();
    assert.ok(upd.error || (upd.data ?? []).length === 0, 'anon update must not change rows');
    const fn = await anon.rpc('reset_demo_data');
    assert.ok(fn.error, 'anon must not execute functions');
  });
  test('owners from data include T03 Meera Iyer', async () => {
    const o = await rpc('list_owners');
    assert.deepEqual(o.map((r) => r.owner_id), ['T01', 'T02', 'T03', 'T05']);
  });
});

describe('Supabase: edit inserts a history row; dashboard moves; earlier dates unchanged', () => {
  test('stage change, then clean up', async () => {
    const before11 = (await rpc('get_funnel', { as_of: '2025-04-11' }))[0];
    const opp = (await rpc('opportunities_asof', { as_of: D })).find((o) => o.stage === 'negotiating' && o.support_type === 'cash');
    const [row] = await rpc('change_opportunity_stage', { p_opportunity_id: opp.opportunity_id, p_stage: 'partner_confirmed', p_effective_at: '2025-04-20T23:59:00+05:30' });
    try {
      assert.equal(row.history_id.startsWith('OHX'), true);
      assert.equal((await rpc('get_targets', { as_of: D }))[0].partnerships_actual, 25);
      assert.deepEqual((await rpc('get_funnel', { as_of: '2025-04-11' }))[0], before11);
    } finally {
      await sb.from('payments').delete().eq('opportunity_id', opp.opportunity_id).is('received_at', null).like('note', '%auto-created%');
      const del = await sb.from('opportunity_history').delete().eq('history_id', row.history_id);
      assert.ifError(del.error);
    }
    assert.equal((await rpc('get_targets', { as_of: D }))[0].partnerships_actual, 24);
  });
});
