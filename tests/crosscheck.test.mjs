// Cross-checks SQL results against the verified Python analysis (sponsor_analysis.py, sponsor_model_2026.py).
// Skipped automatically if Python + pandas are not installed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { connect, seedDatabase, ROOT } from '../scripts/lib/db.mjs';

const py = (file) => spawnSync(process.env.PYTHON || 'python', [file], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 24 });
const probe = spawnSync(process.env.PYTHON || 'python', ['-c', 'import pandas, openpyxl'], { encoding: 'utf8' });
const HAVE_PY = probe.status === 0;

let db, analysis = '', model = '';
const D = '2025-04-20';
const one = async (s, p) => (await db.query(s, p)).rows[0];
const all = async (s, p) => (await db.query(s, p)).rows;
const grab = (text, re) => {
  const m = text.match(re);
  assert.ok(m, `pattern not found in python output: ${re}`);
  return Number(m[1]);
};

before(async () => {
  if (!HAVE_PY) return;
  const a = py('sponsor_analysis.py');
  const m = py('sponsor_model_2026.py');
  assert.equal(a.status, 0, a.stderr);
  assert.equal(m.status, 0, m.stderr);
  analysis = a.stdout;
  model = m.stdout;
  db = await connect('local');
  await seedDatabase(db);
});
after(async () => db && (await db.close()));

test('funnel matches python', { skip: !HAVE_PY && 'python/pandas not installed' }, async () => {
  const f = await one('select * from get_funnel($1)', [D]);
  assert.equal(Number(f.prospects), grab(model, /prospects (\d+)/));
  assert.equal(Number(f.positive_reply_brands), grab(model, /conversations \(positive reply\) (\d+)/));
  assert.equal(Number(f.meeting_held_brands), grab(model, /meetings (\d+)/));
  assert.equal(Number(f.proposals), grab(model, /proposals (\d+)/));
  assert.equal(Number(f.confirmed), grab(model, /standing (\d+)/));
  assert.equal(Number(f.replied_brands), grab(analysis, /=== distinct brand funnel\s+replied (\d+)/));
  assert.equal(Number(f.confirmed_value_inr), grab(analysis, /END 20 Apr[\s\S]*?confirmed value (\d+)/));
  assert.equal(Number(f.open_pipeline_inr), grab(analysis, /END 20 Apr[\s\S]*?open stages\) (\d+)/));
});

test('idle qualified matches python', { skip: !HAVE_PY && 'python/pandas not installed' }, async () => {
  const idle = await all('select * from list_idle_qualified($1)', [D]);
  assert.equal(idle.length, grab(analysis, /qualified w\/o any opp (\d+)/));
  assert.equal(idle.filter((r) => r.kind === 'warm').length, grab(model, /idle warm qualified (\d+)/));
});

test('warm-campaign figures match python', { skip: !HAVE_PY && 'python/pandas not installed' }, async () => {
  const w = await one(`select * from get_funnel($1, null, null, 'warm')`, [D]);
  assert.equal(Number(w.prospects), grab(model, /warm brands (\d+)/));
  assert.equal(Number(w.qualified_brands), grab(model, /warm qualified (\d+)/));
  assert.equal(Number(w.opportunities), grab(model, /warm opps (\d+)/));
  assert.equal(Number(w.confirmed), grab(model, /warm confirmed (\d+)/));
});

test('per-campaign confirmed counts and values match python', { skip: !HAVE_PY && 'python/pandas not installed' }, async () => {
  const rows = await all('select * from compare_campaigns($1)', [D]);
  for (const r of rows) {
    const line = analysis.split('\n').find((l) => l.startsWith(r.campaign_name + ' '));
    assert.ok(line, r.campaign_name);
    const nums = line.slice(r.campaign_name.length).trim().split(/\s+/);
    // columns: attempts touches brands_touched brands_replied brands_positive brands_meeting optouts qualified opps confirmed lost conf_value open_value
    assert.equal(Number(r.prospects), Number(nums[2]), `${r.campaign_name} prospects`);
    assert.equal(Number(r.positive_reply_brands), Number(nums[4]), `${r.campaign_name} positive`);
    assert.equal(Number(r.qualified_brands), Number(nums[7]), `${r.campaign_name} qualified`);
    assert.equal(Number(r.opportunities), Number(nums[8]), `${r.campaign_name} opps`);
    assert.equal(Number(r.confirmed), Number(nums[9]), `${r.campaign_name} confirmed`);
    assert.equal(Number(r.confirmed_value_inr), Number(nums[11]), `${r.campaign_name} value`);
    assert.equal(Number(r.open_pipeline_inr), Number(nums[12]), `${r.campaign_name} open value`);
  }
});

test('2026 plan matches python model line by line', { skip: !HAVE_PY && 'python/pandas not installed' }, async () => {
  const rows = await all('select * from plan_2026() order by step');
  const pyLines = model.split('\n').filter((l) => /collected pre-fest/.test(l)).slice(0, 6);
  assert.equal(pyLines.length, 6);
  rows.forEach((r, i) => {
    const collected = grab(pyLines[i], /collected pre-fest\s+([\d.]+)L/);
    const deals = grab(pyLines[i], /deals\s+([\d.]+) standing/);
    assert.equal(Number(r.collected_lakh), collected, r.scenario);
    assert.equal(Math.round(Number(r.deals) * 10) / 10, deals, r.scenario + ' deals');
  });
});
