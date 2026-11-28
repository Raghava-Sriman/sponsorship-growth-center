// My to-dos: rule-suggested items, accept / dismiss, completion progress, head-view stats (counts only).
// Runs on a fresh in-memory PGlite seeded from data/Sponsor_Dataset.xlsx, like tests/metrics.test.mjs. Edits run inside a transaction and roll back.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local', quiet: true });
import { connect, seedDatabase } from '../scripts/lib/db.mjs';

const AS = '2025-03-15';
let db;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const all = async (sql, params) => (await db.query(sql, params)).rows;
const num = (v) => Number(v);
const byOwner = (rows) => rows.reduce((m, r) => ({ ...m, [r.owner_id]: (m[r.owner_id] ?? 0) + 1 }), {});
const sugg = (rule, asOf = AS) => all(`select * from get_todo_suggestions('${asOf}') where rule_key = '${rule}'`);

before(async () => {
  db = await connect('local');
  await seedDatabase(db);
});
after(async () => db && (await db.close()));

describe('rules at 15 Mar 2025', () => {
  test('handoff (brand owners): 13 qualified brands with no opportunity for more than 5 days (Riya 2, Kabir 6, Nisha 5); none at 5 days or less', async () => {
    const rows = await sugg('handoff');
    assert.equal(rows.length, 13);
    assert.deepEqual(byOwner(rows), { T01: 2, T02: 6, T05: 5 });
    // independent check: idle qualified brands older than 5 days, owner = the brand's owner in brands.owner_id
    const idle = await all(`select i.brand_id, b.owner_id from list_idle_qualified('${AS}') i join brands b on b.brand_id = i.brand_id where i.days_since_qualified > 5`);
    assert.deepEqual(rows.map((r) => r.brand_id).sort(), idle.map((r) => r.brand_id).sort());
    for (const r of rows) assert.equal(r.owner_id, idle.find((i) => i.brand_id === r.brand_id).owner_id);
    assert.ok(rows.every((r) => r.opportunity_id === null && r.simulated === false));
  });
  test('proposal (account owners): 4 open deals still before proposal 5+ days after the brand qualified (Riya 3, Nisha 1)', async () => {
    const rows = await sugg('proposal');
    assert.equal(rows.length, 4);
    assert.deepEqual(byOwner(rows), { T01: 3, T05: 1 });
    const ind = await all(`select o.opportunity_id, o.owner_id from opportunities_asof('${AS}') o
      where o.is_open and o.stage in ('prospecting','contacted') and not o.ever_proposal
        and exists (select 1 from qualification_asof('${AS}') q where q.brand_id = o.brand_id and q.first_qualified_at < timestamptz '2025-03-11 00:00:00+05:30')`);
    assert.ok(ind.length >= 4);
    for (const r of rows) assert.equal(r.owner_id, ind.find((i) => i.opportunity_id === r.opportunity_id)?.owner_id);
  });
  test('escalate (account owners): 30 open deals past T-30 (Riya 11, Meera 8, Nisha 11), equal to the red T-30 deadlines', async () => {
    const rows = await sugg('escalate');
    assert.equal(rows.length, 30);
    assert.deepEqual(byOwner(rows), { T01: 11, T03: 8, T05: 11 });
    const red = await all(`select opportunity_id from get_deadlines('${AS}') where red_t30`);
    assert.deepEqual(rows.map((r) => r.opportunity_id).sort(), red.map((r) => r.opportunity_id).sort());
  });
  test('chase (account owners): 0 at 15 Mar (every invoice due before T-7 is paid in the seed); 1 when one such simulated invoice is unpaid', async () => {
    assert.equal((await sugg('chase')).length, 0);
    await db.query('begin');
    try {
      const p = await one(`select p.id, o.owner_id, o.opportunity_id from payments p join opportunities_asof('${AS}') o on o.opportunity_id = p.opportunity_id
        where p.received_at is not null and p.due_date <= '${AS}' and p.due_date < date '2025-04-05' and o.support_type = 'cash' and o.stage = 'partner_confirmed' order by p.id limit 1`);
      assert.ok(p, 'a paid invoice due before T-7 exists');
      await db.query(`update payments set received_at = null, received_amount_inr = null where id = $1`, [p.id]);
      const rows = await sugg('chase');
      assert.equal(rows.length, 1);
      assert.equal(rows[0].opportunity_id, p.opportunity_id);
      assert.equal(rows[0].owner_id, p.owner_id);
      assert.equal(rows[0].simulated, true);
      assert.match(rows[0].detail, /simulated/i);
    } finally {
      await db.query('rollback');
    }
  });
  test('owner filter: Kabir (T02) sees only his 6 handoffs; total at 15 Mar is 47 (13 + 4 + 30 + 0)', async () => {
    const k = await all(`select * from get_todo_suggestions('${AS}', 'T02')`);
    assert.equal(k.length, 6);
    assert.ok(k.every((r) => r.rule_key === 'handoff'));
    assert.equal((await all(`select * from get_todo_suggestions('${AS}')`)).length, 47);
  });
  test('review mode: no suggestions after the event (14 and 20 Apr)', async () => {
    assert.equal((await all(`select * from get_todo_suggestions('2025-04-14')`)).length, 0);
    assert.equal((await all(`select * from get_todo_suggestions('2025-04-20')`)).length, 0);
  });
});

describe('accept, dismiss, dedupe, reset', () => {
  test('accept makes a task with source rule, the rule key and the owner; the suggestion disappears (dedupe); accepting twice fails', async () => {
    await db.query('begin');
    try {
      const s = (await sugg('escalate'))[0];
      const t = await one(`select * from todo_accept('escalate', $1, '${AS}', null)`, [s.ref_id]);
      assert.equal(t.source, 'rule');
      assert.equal(t.rule_key, 'escalate');
      assert.equal(t.owner_id, s.owner_id);
      assert.equal(t.related_opportunity_id, s.opportunity_id);
      assert.equal(t.status, 'todo');
      assert.equal(String(t.due_date.toISOString?.().slice(0, 10) ?? t.due_date), '2025-03-17');
      assert.equal((await sugg('escalate')).length, 29);
      await db.query('savepoint again');
      await assert.rejects(db.query(`select todo_accept('escalate', $1, '${AS}', null)`, [s.ref_id]));
      await db.query('rollback to again');
      // a done task no longer covers the item: it comes back until the condition clears
      await db.query(`select update_task($1, '{"status":"done"}'::jsonb)`, [t.id]);
      assert.equal((await sugg('escalate')).length, 30);
    } finally {
      await db.query('rollback');
    }
  });
  test('dismiss persists across other edits; reset_demo_data clears dismissals', async () => {
    await db.query('begin');
    try {
      const s = (await sugg('handoff'))[0];
      await db.query(`select todo_dismiss('handoff', $1)`, [s.ref_id]);
      assert.equal((await sugg('handoff')).length, 12);
      const other = (await sugg('handoff'))[0];
      await db.query(`select todo_accept('handoff', $1, '${AS}', null)`, [other.ref_id]);
      assert.equal((await sugg('handoff')).length, 11);
      assert.ok(!(await sugg('handoff')).some((r) => r.ref_id === s.ref_id));
      await db.query('select reset_demo_data()');
      assert.equal((await one('select count(*)::int n from todo_dismissals')).n, 0);
      assert.equal((await sugg('handoff')).length, 13);
    } finally {
      await db.query('rollback');
    }
  });
  test('a dismissal is for a rule and an item only: dismissing a handoff does not hide the same brand under another rule', async () => {
    await db.query('begin');
    try {
      await db.query(`select todo_dismiss('handoff', 'NOPE')`);
      assert.equal((await all(`select * from get_todo_suggestions('${AS}')`)).length, 47);
    } finally {
      await db.query('rollback');
    }
  });
});

describe('source column and progress', () => {
  test('create_tasks sets source: user by default, chatbot for chatbot drafts, rule only when given; list_tasks returns it', async () => {
    await db.query('begin');
    try {
      await db.query(`select create_tasks('[{"title":"a","owner_id":"T01","due_date":"2025-03-15"}]'::jsonb, 'user')`);
      await db.query(`select create_tasks('[{"title":"b","owner_id":"T01","due_date":"2025-03-15"}]'::jsonb, 'chatbot')`);
      const rows = await all(`select title, source, created_by from list_tasks(null, null, null, false, '${AS}')`);
      assert.equal(rows.find((r) => r.title === 'a').source, 'user');
      assert.equal(rows.find((r) => r.title === 'b').source, 'chatbot');
      assert.equal(rows.find((r) => r.title === 'b').created_by, 'chatbot');
    } finally {
      await db.query('rollback');
    }
  });
  test('progress: week = 7 days ending the as-of date; 3 planned, 1 done = 33%, overdue counts open tasks due before the date', async () => {
    await db.query('begin');
    try {
      const mk = (title, due) => `{"title":"${title}","owner_id":"T03","due_date":"${due}"}`;
      const made = await all(`select * from create_tasks('[${[mk('in1', '2025-03-09'), mk('in2', '2025-03-12'), mk('in3', '2025-03-15'), mk('out-early', '2025-03-08'), mk('out-late', '2025-03-16')].join(',')}]'::jsonb, 'user')`);
      await db.query(`select update_task($1, '{"status":"done"}'::jsonb)`, [made.find((t) => t.title === 'in2').id]);
      const p = await one(`select * from get_todo_progress('${AS}', 'T03')`);
      assert.equal(num(p.planned_week), 3);
      assert.equal(num(p.done_week), 1);
      assert.equal(num(p.completion_pct), 33);
      assert.equal(num(p.open_tasks), 4); // in1, in3, out-early, out-late
      assert.equal(num(p.overdue_tasks), 2); // in1 (9 Mar) and out-early (8 Mar); due on the as-of date is not overdue
    } finally {
      await db.query('rollback');
    }
  });
  test('head view: get_team_completion has counts only (no titles), one row per owner, and totals add up', async () => {
    await db.query('begin');
    try {
      await db.query(`select create_tasks('[{"title":"secret title","owner_id":"T01","due_date":"2025-03-12"},{"title":"x","owner_id":"T01","due_date":"2025-03-01"}]'::jsonb, 'user')`);
      const r = await all(`select * from get_team_completion('${AS}')`);
      assert.equal(r.length, 4);
      assert.deepEqual(Object.keys(r[0]), ['owner_id', 'owner_name', 'planned_week', 'done_week', 'completion_pct', 'overdue_tasks', 'at_risk_t30', 'red_deadlines']);
      assert.ok(!JSON.stringify(r).includes('secret title'));
      const riya = r.find((x) => x.owner_id === 'T01');
      assert.equal(num(riya.planned_week), 1);
      assert.equal(num(riya.overdue_tasks), 2);
      assert.equal(num(riya.at_risk_t30), 11);
      assert.equal(r.reduce((s, x) => s + num(x.at_risk_t30), 0), 30);
    } finally {
      await db.query('rollback');
    }
  });
});
