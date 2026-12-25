// Per-visitor demo copies (sql/10_sessions.sql), checked against the migration file that would be run on the live database,
// with the three Supabase roles present.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { connect, seedDatabase, sqlFile } from '../scripts/lib/db.mjs';
import { COPY_ONLY_WRITES, DEMO_WRITES, NEVER_FROM_APP, SHARED_FNS } from '../lib/server/scope.ts';

const A = 'aaaaaaaa-1111-2222-3333-444444444444';
const B = 'bbbbbbbb-1111-2222-3333-444444444444';
const rpcNames = [...fs.readFileSync('lib/server/db.ts', 'utf8').match(/RPC_FUNCTIONS = \[([\s\S]*?)\] as const/)[1].matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]);

describe('each visitor gets their own copy', () => {
  let db;
  const q = async (sql, p) => (await db.query(sql, p)).rows;
  const call = async (sid, fn, args = {}, write = false) =>
    (await q('select session_call($1,$2,$3::jsonb,$4) r', [sid, fn, JSON.stringify(args), write]))[0].r;
  // every row of every shared-data table, hashed
  const invoice = async () => (await q('select min(id)::int id from payments'))[0].id;
  const fingerprint = async () => {
    const tables = await q("select tablename t from pg_tables where schemaname = 'public' and not session_global_table(tablename) order by 1");
    const out = {};
    for (const { t } of tables) out[t] = (await q(`select md5(coalesce(string_agg(x::text, '|' order by x::text), '')) h from public.${t} x`))[0].h;
    return out;
  };

  before(async () => {
    db = await connect('local');
    await seedDatabase(db);
    await db.exec('create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;');
    await db.exec(sqlFile('supabase_migrate.sql'));
    await db.exec(sqlFile('supabase_migrate.sql')); // a second run must be harmless
    await q('select reset_demo_data()');
  }, { timeout: 400_000 });
  after(async () => { await db?.close(); });

  test('every function the app may call is classified if it can write', async () => {
    const volatile = await q("select distinct proname n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where nspname = 'public' and provolatile = 'v' and proname = any($1)", [rpcNames]);
    const known = new Set([...DEMO_WRITES, ...COPY_ONLY_WRITES, ...SHARED_FNS, ...NEVER_FROM_APP, 'refresh_replay_store',
      'get_cutoff_snapshot', 'get_data_checks']); // marked volatile but write nothing (one sets a transaction-local setting)
    assert.deepEqual(volatile.map((r) => r.n).filter((n) => !known.has(n)), []);
  });

  test('no function pins its own search path, which would send a copy\'s writes to the shared tables', async () => {
    const rows = await q("select proname from pg_proc p join pg_namespace s on s.oid = p.pronamespace where nspname = 'public' and proname not like 'session\\_%' and array_to_string(proconfig, ',') like '%search_path%'");
    assert.deepEqual(rows, []);
  });

  test('only the server may use the session functions or see the list of copies', async () => {
    const fns = await q("select p.oid::regprocedure::text sig from pg_proc p join pg_namespace s on s.oid = p.pronamespace where nspname = 'public' and proname like 'session\\_%'");
    assert.ok(fns.length >= 6);
    for (const role of ['anon', 'authenticated']) {
      for (const { sig } of fns) assert.equal((await q('select has_function_privilege($1, $2, $3) p', [role, sig, 'execute']))[0].p, false, `${role} ${sig}`);
      assert.equal((await q("select has_table_privilege($1, 'demo_sessions', 'select') p", [role]))[0].p, false, role);
    }
    await db.exec('set role anon');
    await assert.rejects(() => call(A, 'create_tasks', { p_tasks: [{ title: 'x' }] }, true), /permission denied/);
    await db.exec('reset role; set role service_role');
    assert.equal((await call(A, 'list_tasks')).found, false);
    await db.exec('reset role');
  });

  test('an untouched copy gives the same answer as the shared data for every read', async () => {
    await call(A, 'list_tasks', {}, true); // creates the copy without changing anything
    const known = { as_of: '2025-03-15', p_as_of: '2025-03-15', p_to: '2025-03-15', p_week: '2025-03-15', week_end: '2025-03-15', p_week_end: '2025-03-15' };
    const skip = new Set([...DEMO_WRITES, ...COPY_ONLY_WRITES, ...SHARED_FNS, ...NEVER_FROM_APP, 'refresh_replay_store', 'get_table_versions', 'get_data_version', 'get_edit_log', 'get_import_log']);
    const compared = []; const unprepared = [];
    for (const fn of rpcNames.filter((n) => !skip.has(n))) {
      const [p] = await q("select proargnames names, pronargs n, pronargdefaults d from pg_proc p join pg_namespace s on s.oid = p.pronamespace where nspname = 'public' and proname = $1", [fn]);
      const names = (p.names ?? []).slice(0, p.n);
      if (names.slice(0, p.n - p.d).some((a) => !(a in known))) { unprepared.push(fn); continue; }
      const args = Object.fromEntries(names.filter((a) => a in known).map((a) => [a, known[a]]));
      const keys = Object.keys(args);
      const direct = (await q(`select coalesce(json_agg(to_json(x)), '[]'::json) r from public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) x`, keys.map((k) => args[k])))[0].r;
      assert.deepEqual((await call(A, fn, args)).rows, direct, fn);
      compared.push(fn);
    }
    assert.ok(compared.length >= 60, `only ${compared.length} compared; no arguments for ${unprepared.join(', ')}`);
  });

  test('every edit stays in the editor\'s copy; the shared data is byte for byte the same', async () => {
    const before_ = await fingerprint();
    const version = (await q('select get_data_version() v'))[0].v;
    await call(A, 'change_opportunity_stage', { p_opportunity_id: 'O032', p_stage: 'partner_confirmed', p_effective_at: '2025-03-15T23:59:00+05:30' }, true);
    await call(A, 'create_tasks', { p_tasks: [{ title: 'Call Pebble', owner_id: 'T03', due_date: '2025-03-20' }], p_created_by: 'user' }, true);
    const [task] = (await call(A, 'list_tasks')).rows;
    await call(A, 'update_task', { p_id: task.id, p_patch: { status: 'done' } }, true);
    await call(A, 'update_payment', { p_id: await invoice(), p_patch: { received_amount_inr: null, received_at: null } }, true);
    await call(A, 'update_assumption', { p_key: 'close_rate_new', p_value: 0.4 }, true);
    await call(A, 'new_deal', { p_brand_name: 'Orchid Naturals', p_industry: 'Personal care', p_brand_owner_id: 'T03', p_owner_id: 'T03', p_campaign_id: 'SC02', p_value_inr: 50000, p_stage: 'proposal_sent', p_support_type: 'cash', p_effective_at: '2025-03-15T23:00:00+05:30' }, true);
    await call(A, 'loop_mark', { p_week: '2025-03-15', p_step: 'Measure', p_item: 'viewed' });
    assert.deepEqual(await fingerprint(), before_);
    assert.equal((await q('select get_data_version() v'))[0].v, version, 'the shared data version must not move');
    const head = (await call(A, 'get_headline', { as_of: '2025-03-15' })).rows[0];
    assert.equal(Number(head.confirmed), 18);
    assert.equal((await call(A, 'list_tasks')).rows[0].status, 'done');
    assert.equal((await call(B, 'list_tasks')).found, false);
  });

  test('dropping one copy leaves the others and the same connection working', async () => {
    await call(B, 'create_tasks', { p_tasks: [{ title: 'B only' }], p_created_by: 'user' }, true);
    await q('select session_drop($1)', [A]);
    assert.equal((await call(A, 'list_tasks')).found, false);
    await call(B, 'change_opportunity_stage', { p_opportunity_id: 'O032', p_stage: 'negotiating', p_effective_at: '2025-03-15T23:59:00+05:30' }, true);
    await call(B, 'update_payment', { p_id: await invoice(), p_patch: { note: 'B' } }, true);
    assert.deepEqual((await call(B, 'list_tasks')).rows.map((r) => r.title), ['B only']);
    assert.equal(Number((await q("select partnerships_actual n from get_targets(date '2025-03-15')"))[0].n), 17);
  });

  test('copies expire after a day, and a migration removes them first', async () => {
    await db.exec("update demo_sessions set created_at = now() - interval '25 hours'");
    assert.ok((await q('select session_cleanup() n'))[0].n >= 1);
    assert.equal((await call(B, 'list_tasks')).found, false);
    await call(A, 'list_tasks', {}, true);
    await db.exec(sqlFile('supabase_migrate.sql'));
    assert.equal((await q("select count(*)::int n from pg_namespace where nspname like 'demo\\_%'"))[0].n, 0);
  });
});
