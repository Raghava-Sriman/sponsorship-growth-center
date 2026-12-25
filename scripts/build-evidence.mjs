// Writes what the front page quotes, from real output: the test logs, the last Copilot run, the mocked Copilot checks and a saved example of the data.
// Usage: node scripts/build-evidence.mjs <log> [<log> ...]   (one log per test group; counts are added up. Default .tmp/full.log)
import fs from 'node:fs';
import { connect, seedDatabase } from './lib/db.mjs';

const logs = process.argv.length > 2 ? process.argv.slice(2) : ['.tmp/full.log'];
const log = logs.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
const count = (k) => {
  const found = [...log.matchAll(new RegExp(`^ℹ ${k} (\\d+)`, 'gm'))];
  if (!found.length) throw new Error(`No "${k}" count in ${logs.join(', ')}`);
  return found.reduce((sum, m) => sum + Number(m[1]), 0);
};
const mock = JSON.parse(fs.readFileSync('tests/results/chat-mock.json', 'utf8')).results;
const run = JSON.parse(fs.readFileSync('docs/review/copilot-tests.json', 'utf8'));
// The timing and who-answered figures come from the latest five live questions (scripts/copilot-live5.mjs);
// "saved without Confirm" from the longer check (scripts/copilot-check.mjs), which counts tasks before and after.
const live = JSON.parse(fs.readFileSync('docs/review/copilot-live5-local.json', 'utf8'));
const byAi = live.filter((r) => r.http === 200 && !r.dataOnly);
fs.writeFileSync('lib/evidence.json', JSON.stringify({
  tests: { passed: count('pass'), failed: count('fail') },
  mock: { passed: mock.filter((r) => r.ok).length, total: mock.length },
  copilot: { asked: live.length, answeredByAi: byAi.length, dataOnly: live.length - byAi.length, slowestSeconds: Math.ceil(Math.max(...live.map((r) => r.seconds))), savedWithoutConfirm: run.tasksAfter - run.tasksBefore },
}, null, 1) + '\n');

const D = '2025-03-15';
const db = await connect('local');
await seedDatabase(db);
const q = async (sql) => (await db.query(sql)).rows;
const one = async (sql) => (await q(sql))[0];
const t = await one(`select * from get_targets('${D}')`);
const f = await one(`select * from get_forecast('${D}')`);
const c = await one(`select * from get_cash_position('${D}')`);
const w = await one(`select * from what_if_proposals('${D}')`);
const stale = await q(`select * from list_stale_opportunities('${D}', 14)`);
const trend = await q(`select * from get_target_trend(p_to => date '${D}', step_days => 7)`);
fs.writeFileSync('lib/front-example.json', JSON.stringify({
  asOf: D, signed: Number(t.partnerships_actual), goal: Number(t.partnerships_goal), forecastDeals: Number(f.projected_confirmed),
  forecastCash: Number(f.projected_cash_before_event_inr), signedCash: Number(c.signed_cash_inr), received: Number(c.received_before_event_inr),
  idle: Number(w.brands), stale: stale.length, addedCash: Number(w.added_cash_inr),
  trend: trend.map((r) => ({ date: new Date(r.as_of_date).toISOString().slice(0, 10), actual: Number(r.partnerships_actual) })),
}, null, 1) + '\n');
console.log(fs.readFileSync('lib/evidence.json', 'utf8'), fs.readFileSync('lib/front-example.json', 'utf8').slice(0, 300));
process.exit(0);
