// Writes what the front page quotes, from real output: the test log, the last Copilot run and a saved example of the data.
// Usage: npm test > .tmp/full.log && node scripts/build-evidence.mjs .tmp/full.log
import fs from 'node:fs';
import { connect, seedDatabase } from './lib/db.mjs';

const log = fs.readFileSync(process.argv[2] ?? '.tmp/full.log', 'utf8');
const count = (k) => Number(log.match(new RegExp(`^ℹ ${k} (\\d+)`, 'm'))?.[1] ?? NaN);
const run = JSON.parse(fs.readFileSync('docs/review/copilot-tests.json', 'utf8'));
const asked = run.runs.filter((r) => r.http === 200);
const byAi = asked.filter((r) => r.status === 'ok');
const times = byAi.map((r) => r.seconds).sort((a, b) => a - b);
fs.writeFileSync('lib/evidence.json', JSON.stringify({
  tests: { passed: count('pass'), failed: count('fail') },
  copilot: { asked: asked.length, answeredByAi: byAi.length, dataOnly: asked.length - byAi.length, medianSeconds: Math.round(times[Math.floor(times.length / 2)]), savedWithoutConfirm: run.tasksAfter - run.tasksBefore },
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
