// Cross-checks SQL results against the verified Python analysis (sponsor_analysis.py) and 2026 model (sponsor_model_v5.py, via tests/model_v5_check.py).
// Skipped automatically if Python + pandas are not installed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { connect, seedDatabase, ROOT } from '../scripts/lib/db.mjs';

const py = (file) => spawnSync(process.env.PYTHON || 'python', [file], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 24 });
const probe = spawnSync(process.env.PYTHON || 'python', ['-c', 'import pandas, openpyxl'], { encoding: 'utf8' });
const HAVE_PY = probe.status === 0;
const SKIP = !HAVE_PY && 'python/pandas not installed';

let db, analysis = '', model = {};
const D = '2025-04-20';
const one = async (s, p) => (await db.query(s, p)).rows[0];
const all = async (s, p) => (await db.query(s, p)).rows;
const grab = (text, re) => {
  const m = text.match(re);
  assert.ok(m, `pattern not found in python output: ${re}`);
  return Number(m[1]);
};
const WARM = ['Warm Partner Introductions', 'Partner Interest Form', 'Creator Network Referrals'];
// per-campaign row of the analysis table: attempts touches brands_touched replied positive meeting optouts qualified opps confirmed lost conf_value open_value
const campaignRow = (name) => {
  const line = analysis.split('\n').find((l) => l.startsWith(name + ' '));
  assert.ok(line, name);
  return line.slice(name.length).trim().split(/\s+/).map(Number);
};

before(async () => {
  if (!HAVE_PY) return;
  const a = py('sponsor_analysis.py');
  const m = py('tests/model_v5_check.py');
  assert.equal(a.status, 0, a.stderr);
  assert.equal(m.status, 0, m.stderr);
  analysis = a.stdout;
  model = JSON.parse(m.stdout);
  db = await connect('local');
  await seedDatabase(db);
});
after(async () => db && (await db.close()));

test('funnel matches python', { skip: SKIP }, async () => {
  const f = await one('select * from get_funnel($1)', [D]);
  assert.equal(f.prospects, grab(analysis, /distinct brands touched overall (\d+)/));
  assert.equal(f.positive_reply_brands, grab(analysis, /=== distinct brand funnel\s+replied \d+ positive (\d+)/));
  assert.equal(f.replied_brands, grab(analysis, /=== distinct brand funnel\s+replied (\d+)/));
  assert.equal(f.meeting_held_brands, grab(analysis, /meeting held (\d+)/));
  assert.equal(f.proposals, grab(analysis, /ever reached proposal_sent (\d+)/));
  assert.equal(f.confirmed, grab(analysis, /END 20 Apr[\s\S]*?'partner_confirmed': np\.int64\((\d+)\)/));
  assert.equal(f.confirmed_value_inr, grab(analysis, /END 20 Apr[\s\S]*?confirmed value (\d+)/));
  assert.equal(f.open_pipeline_inr, grab(analysis, /END 20 Apr[\s\S]*?open stages\) (\d+)/));
});

test('idle qualified matches python', { skip: SKIP }, async () => {
  const idle = await all('select * from list_idle_qualified($1)', [D]);
  assert.equal(idle.length, grab(analysis, /qualified w\/o any opp (\d+)/));
  const block = analysis.split('qualified w/o any opp')[1].split('qualified w/ opp by campaign')[0];
  const warmIdle = WARM.reduce((s, n) => s + Number((block.match(new RegExp(n + '\\s+(\\d+)')) || [0, 0])[1]), 0);
  assert.equal(idle.filter((r) => r.kind === 'warm').length, warmIdle); // 12
});

test('warm-campaign figures match python', { skip: SKIP }, async () => {
  const w = await one(`select * from get_funnel($1, null, null, 'warm')`, [D]);
  const rows = WARM.map(campaignRow);
  const sum = (i) => rows.reduce((s, r) => s + r[i], 0);
  assert.equal(w.prospects, sum(2)); // 44 (warm campaigns touch distinct brands)
  assert.equal(w.qualified_brands, sum(7)); // 36
  assert.equal(w.opportunities, sum(8)); // 25
  assert.equal(w.confirmed, sum(9)); // 24
});

test('per-campaign counts and values match python', { skip: SKIP }, async () => {
  const rows = await all('select * from compare_campaigns($1)', [D]);
  for (const r of rows) {
    const n = campaignRow(r.campaign_name);
    assert.equal(r.prospects, n[2], `${r.campaign_name} prospects`);
    assert.equal(r.positive_reply_brands, n[4], `${r.campaign_name} positive`);
    assert.equal(r.qualified_brands, n[7], `${r.campaign_name} qualified`);
    assert.equal(r.opportunities, n[8], `${r.campaign_name} opps`);
    assert.equal(r.confirmed, n[9], `${r.campaign_name} confirmed`);
    assert.equal(r.confirmed_value_inr, n[11], `${r.campaign_name} value`);
    assert.equal(r.open_pipeline_inr, n[12], `${r.campaign_name} open value`);
  }
});

test('2026 plan matches sponsor_model_v5.py: scenarios, stack, standalone, hours, ceilings, what-ifs', { skip: SKIP }, async () => {
  const sc = await all('select * from plan_scenarios() order by sort');
  const py = { 2025: model['2025'], Low: model.Downside, Base: model.Base, Stretch: model.Stretch };
  for (const r of sc) {
    assert.equal(r.collected_lakh, py[r.scenario].cash, `${r.scenario} cash`);
    assert.equal(r.signed_cash_lakh, py[r.scenario].signed, `${r.scenario} signed`);
    assert.equal(Math.round(r.deals * 100) / 100, py[r.scenario].deals, `${r.scenario} deals`);
    assert.equal(Math.round(r.opportunities * 100) / 100, py[r.scenario].opps, `${r.scenario} opps`);
  }
  const stack = await all('select * from plan_2026() order by step');
  model.stack.forEach((x, i) => {
    assert.equal(stack[i + 1].contribution_lakh, x.adds, `stack ${x.step}`);
    assert.equal(stack[i + 1].collected_lakh, x.total, `stack total ${x.step}`);
  });
  const bets = Object.fromEntries((await all('select * from plan_bets()')).map((b) => [b.id, b]));
  const map = { B1: 'payment_terms', B2: 'seven_day', B3: 'warm', B4: 'addons', B5: 'inbound' };
  for (const [id, k] of Object.entries(map)) {
    assert.equal(bets[id].adds_lakh, model.standalone[k].adds, `${k} standalone`);
    assert.ok(Math.abs(bets[id].score - model.standalone[k].score) <= 0.05, `${k} score ${bets[id].score} vs ${model.standalone[k].score}`);
  }
  const cap = await one('select * from plan_capacity()');
  assert.equal(Math.round(cap.base_hours), model.hours.pipeline);
  assert.equal(cap.bet_hours, model.hours.bets);
  assert.equal(Math.round(cap.plan_hours), model.hours.total);
  assert.equal(Math.round(cap.ceiling_warm_brands), model.hours.ceiling_warm);
  assert.equal(cap.ceiling_cash_lakh, model.hours.hours_ceiling);
  assert.equal(cap.inventory_ceiling_lakh, model.inventory_ceiling);
  assert.equal(cap.ceiling_lakh, model.ceiling);
  for (const [c, want] of Object.entries(model.whatif_base_close)) {
    const r = await one(`select collected_lakh from plan_scenarios($1::jsonb) where scenario = 'Base'`, [JSON.stringify({ close_rate_base: Number(c) })]);
    assert.equal(r.collected_lakh, want, `base at ${c}`);
  }
  for (const [c, want] of Object.entries(model.whatif_stretch_renewal)) {
    const r = await one(`select collected_lakh from plan_scenarios($1::jsonb) where scenario = 'Stretch'`, [JSON.stringify({ close_rate_existing: Number(c) })]);
    assert.equal(r.collected_lakh, want, `stretch at renewal ${c}`);
  }
});
