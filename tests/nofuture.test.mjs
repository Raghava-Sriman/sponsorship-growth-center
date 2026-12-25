// Nothing shown for a date may depend on records dated after it. Two local databases: one full, one with everything
// after the date deleted. Every read function that takes as_of must answer the same from both.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { connect, seedDatabase } from '../scripts/lib/db.mjs';

const DATES = ['2025-03-15', '2025-02-24'];

// The only differences allowed, each shown with its label in the app. Field names, not whole functions.
const ALLOWED = {
  // hindsight on purpose, behind "Show what happened next" on the replay page
  get_replay_week: /^next_week_/,
  // the target curve is last season's finished result, so it is known only after the season
  get_cash_plan: /^(plan_share|plan_to_date_inr|ratio|flag)$/,
  get_pace: /^pace_t(45|30)$/,
  get_decision_flags: /^metric$/,
  get_initiatives: /^current_value2?$/,
  get_monday_brief: /^detail$/,
};

const src = fs.readdirSync('sql').filter((f) => /^0\d_.*\.sql$/.test(f)).map((f) => fs.readFileSync(`sql/${f}`, 'utf8')).join('\n');
const FUNCTIONS = [...new Set([...src.matchAll(/create or replace function ([a-z_0-9]+)\(\s*as_of date([^)]*)\)/g)]
  .filter((m) => m[2].split(',').slice(1).every((a) => /default/.test(a))).map((m) => m[1]))];

let full;
let cut;
before(async () => {
  full = await connect('local'); await seedDatabase(full);
  cut = await connect('local'); await seedDatabase(cut);
}, { timeout: 200_000 });

for (const date of DATES) {
  // dates descend, so each pass only deletes more
  test(`no read function uses records from after ${date}`, async () => {
    const c = `'${date} 23:59:59+05:30'`;
    await cut.exec(`set session_replication_role = replica;
      delete from sponsor_interactions where occurred_at > ${c};
      delete from opportunity_history where effective_at > ${c};
      delete from brand_qualification where effective_at > ${c};
      delete from partner_opportunities p where not exists (select 1 from opportunity_history h where h.opportunity_id = p.opportunity_id);
      delete from payment_receipts where received_at > ${c};
      delete from payments where invoice_date > '${date}';
      delete from sponsor_activations a where not exists (select 1 from partner_opportunities p where p.opportunity_id = a.opportunity_id);
      set session_replication_role = origin;`);
    assert.ok(FUNCTIONS.length >= 55, `${FUNCTIONS.length} functions`);
    const leaks = [];
    for (const fn of FUNCTIONS) {
      const q = `select * from ${fn}(date '${date}')`;
      const a = (await full.query(q)).rows;
      const b = (await cut.query(q)).rows;
      if (a.length !== b.length) { leaks.push(`${fn}: ${a.length} rows, ${b.length} without later records`); continue; }
      const fields = new Set();
      a.forEach((row, i) => Object.keys(row).forEach((k) => { if (JSON.stringify(row[k]) !== JSON.stringify(b[i][k])) fields.add(k); }));
      const bad = [...fields].filter((k) => !ALLOWED[fn]?.test(k));
      if (bad.length) leaks.push(`${fn}: ${bad.join(', ')}`);
    }
    assert.deepEqual(leaks, []);
  });
}
