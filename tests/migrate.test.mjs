// The idempotent migration (sql/supabase_migrate.sql) on a database that looks like the OLD live one:
// start from a fully seeded copy, remove what the later rounds added (tables, columns, functions), keep some user data,
// then run the migration twice. Everything must work, no table may be dropped, and the user data must survive.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect, seedDatabase } from '../scripts/lib/db.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let db;
before(async () => {
  const { execFileSync } = await import('node:child_process');
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/build-migrate-sql.mjs')], { stdio: 'ignore' });
  db = await connect('local');
  await seedDatabase(db);
});
after(async () => db && (await db.close()));

const fullSql = () => fs.readFileSync(path.join(ROOT, 'sql/supabase_migrate.sql'), 'utf8');
// PGlite has no anon / authenticated / service_role roles, so the security section (04) is checked as text and not executed here.
const migrateSql = () => fullSql().split('\n-- ===== 04_security.sql =====')[0];
const one = async (sql, p) => (await db.query(sql, p)).rows[0];

// The security section (04) needs Supabase's roles; a fresh PGlite with those roles created runs the FULL setup and migration
// files, so a quoting or grant error in 04 fails here instead of in the Supabase SQL Editor.
describe('Supabase-only SQL runs (with the anon / authenticated / service_role roles)', () => {
  test('full setup and full migration (incl. 04_security) execute without error', async () => {
    const { execFileSync } = await import('node:child_process');
    execFileSync(process.execPath, [path.join(ROOT, 'scripts/build-setup-sql.mjs')], { stdio: 'ignore' });
    const fresh = await connect('local');
    try {
      for (const r of ['anon', 'authenticated', 'service_role']) await fresh.exec(`create role ${r}`);
      await fresh.exec(fs.readFileSync(path.join(ROOT, 'sql/supabase_setup.sql'), 'utf8'));
      await fresh.exec(fullSql());
      const n = (await fresh.query(`select count(*)::int n from pg_tables where schemaname = 'public' and not rowsecurity`)).rows[0].n;
      assert.equal(n, 0, 'every table has RLS on');
    } finally {
      await fresh.close();
    }
  });
});

describe('idempotent migration', () => {
  test('rolls an old-shaped database forward, twice, without losing data', async () => {
    // age the database: drop the tables / columns that were added later, and a few functions
    await db.exec(`drop table if exists deal_details, todo_dismissals, opportunity_tiers, team_roles, tiers cascade`);
    await db.exec(`alter table tasks drop column source, drop column rule_key`);
    await db.exec(`alter table initiatives drop column owner_role, drop column mechanism`);
    await db.exec(`drop function if exists get_tier_inventory(date) cascade`);
    await db.exec(`drop function if exists get_todo_suggestions(date, text) cascade`);
    // user data that must survive
    await db.query(`insert into tasks (title, owner_id, owner_name, due_date) values ('keep me', 'T03', 'Meera Iyer', '2025-03-20')`);
    const paymentsBefore = Number((await one('select count(*) n from payments')).n);
    const brandsBefore = Number((await one('select count(*) n from brands')).n);
    const tablesBefore = (await db.query(`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`)).rows.map((r) => r.table_name);

    await db.exec(migrateSql());
    await db.exec(migrateSql()); // idempotent: the second run changes nothing and does not fail

    const tablesAfter = (await db.query(`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`)).rows.map((r) => r.table_name);
    for (const t of tablesBefore) assert.ok(tablesAfter.includes(t), `table ${t} must still exist`);
    for (const t of ['deal_details', 'todo_dismissals', 'opportunity_tiers', 'team_roles', 'tiers']) assert.ok(tablesAfter.includes(t), `${t} created`);
    assert.equal(Number((await one('select count(*) n from payments')).n), paymentsBefore);
    assert.equal(Number((await one('select count(*) n from brands')).n), brandsBefore);
    const task = await one(`select title, source from tasks where title = 'keep me'`);
    assert.equal(task.title, 'keep me');
    assert.equal(task.source, 'user');
    // functions are back and correct
    const t = await one(`select * from get_targets('2025-04-20')`);
    assert.equal(Number(t.partnerships_actual), 24);
    await db.query(`select * from get_tier_inventory()`); // callable with no arguments (the as_of parameter has a default)
    assert.ok(Array.isArray((await db.query(`select * from get_todo_suggestions('2025-03-15', null)`)).rows));
  });
  test('after the migration, reset_demo_data() gives the clean seeded state with the new tables seeded', async () => {
    await db.query('select reset_demo_data()');
    assert.equal(Number((await one(`select count(*) n from tasks`)).n), 0);
    assert.equal(Number((await one(`select count(*) n from tiers`)).n), 4);
    assert.equal(Number((await one(`select sum(people) n from team_roles`)).n), 10); // the team of 10
    assert.equal((await db.query(`select * from get_tier_inventory()`)).rows.length, 4);
    const f = await one(`select * from get_funnel('2025-04-20')`);
    assert.deepEqual([f.prospects, f.positive_reply_brands, f.qualified_brands, f.opportunities, f.confirmed].map(Number), [180, 74, 60, 58, 24]);
    assert.equal(Number((await one(`select count(*) n from get_data_checks() where pass`)).n), 27);
  });
  test('security: write functions are not executable by anon; read functions are (PGlite has no roles, so this is checked in the SQL text)', () => {
    const sql = fullSql();
    assert.match(sql, /revoke execute on all functions in schema public from public, anon, authenticated/);
    assert.match(sql, /provolatile in \('s', 'i'\)/);
    assert.doesNotMatch(sql, /drop table/i); // the migration never drops a table
  });
});
