-- 08_chat.sql: data version and the chatbot answer cache (free-tier design, see README "Chatbot on free tiers").
-- Data version: a sequence bumped by a statement-level trigger on every table except the cache and the logs, so ANY write
-- (UI action, chatbot confirm, reset, dataset upload, seed) changes it. Cached answers are keyed by question + as-of date + this version,
-- so a cached answer can never describe data that has since changed.
create sequence if not exists data_version_seq;
create table if not exists data_state (id int primary key default 1 check (id = 1), clean boolean not null default false);
insert into data_state (id, clean) values (1, false) on conflict (id) do nothing;

-- Per-table versions: the same statement trigger also bumps a counter for the table that was written, so a cached read result can be
-- keyed by the versions of the tables its function actually reads (get_rpc_deps) instead of by one global number. A write to tasks then
-- leaves the funnel, forecast and cash results cached; a stage change still refreshes everything that reads the deal history.
create table if not exists table_versions (tbl text primary key, v bigint not null default 0);

create or replace function bump_data_version() returns trigger language plpgsql as $$
begin
  perform nextval('data_version_seq');
  insert into table_versions (tbl, v) values (TG_TABLE_NAME, 1) on conflict (tbl) do update set v = table_versions.v + 1;
  update data_state set clean = false where clean;  -- any write leaves the clean seeded state (see sql/09_ops.sql)
  return null;
end $$;

create or replace function get_table_versions() returns table (tbl text, v bigint) language sql stable as $$ select tbl, v from table_versions $$;

-- Which tables each public function reads, found by static analysis of the function bodies: a table name that appears as a word in the
-- body, plus everything reachable through the functions it calls. A function that builds SQL dynamically (execute / format) is marked
-- all_tables, which makes the app fall back to the global data version for it. Over-matching only causes extra refreshes, never stale data.
create or replace function get_rpc_deps() returns table (fn text, tables text[], all_tables boolean) language sql stable as $$
  with recursive t as (
    select tablename::text tbl from pg_tables where schemaname = 'public'
      and tablename not in ('demo_sessions', 'chat_cache', 'edit_log', 'import_log', '_migration_chunks', 'data_state', 'llm_usage', 'visitor_usage', 'replay_store', 'loop_progress', 'edit_snapshots', 'read_results', 'table_versions')
  ),
  f as (select p.proname::text name, lower(p.prosrc) src from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.prokind = 'f'),
  direct as (select f.name, t.tbl from f join t on f.src ~ ('\m' || t.tbl || '\M')),
  calls as (select f.name caller, g.name callee from f join (select distinct name from f) g on f.src ~ ('\m' || g.name || '\s*\(') and f.name <> g.name),
  closure(name, tbl) as (
    select name, tbl from direct
    union
    select c.caller, cl.tbl from calls c join closure cl on cl.name = c.callee
  ),
  dyn as (select f.name, true d from f where f.src ~ '\mexecute\M' or f.src ~ '\mformat\s*\(' )
  select f.name, coalesce((select array_agg(distinct cl.tbl order by cl.tbl) from closure cl where cl.name = f.name), '{}'::text[]),
         coalesce((select bool_or(d) from dyn where dyn.name = f.name), false)
         or exists (select 1 from calls c join dyn on dyn.name = c.callee where c.caller = f.name)
  from (select distinct name from f) f
$$;

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public'
           and tablename not in ('demo_sessions', 'chat_cache', 'edit_log', 'import_log', '_migration_chunks', 'data_state', 'llm_usage', 'visitor_usage', 'replay_store', 'loop_progress', 'edit_snapshots', 'read_results', 'table_versions') loop
    execute format('drop trigger if exists zz_data_version on %I', t);
    execute format('create trigger zz_data_version after insert or update or delete or truncate on %I for each statement execute function bump_data_version()', t);
  end loop;
end $$;

-- Data version: FIXED for the clean seeded state, so cached answers and precomputed views survive every reset:
--   0 for the bundled dataset, -(load time) for an uploaded workbook; after any write, a fresh sequence value (never reused, never <= 0).
create or replace function get_data_version() returns bigint language sql stable as $$
  select case when coalesce((select clean from data_state where id = 1), false) then
           case when coalesce((select max(source_file) from import_log), 'data/Sponsor_Dataset.xlsx') = 'data/Sponsor_Dataset.xlsx' then 0
                else -(select extract(epoch from max(loaded_at))::bigint from import_log) end
         else (select case when is_called then last_value else 0 end from data_version_seq) + 1 end
$$;

-- Answer cache. key = sha of (normalised question, earlier user questions in the conversation, as-of date, data version).
create or replace function get_chat_cache(p_key text) returns jsonb language sql stable as $$
  select value from chat_cache where key = p_key
$$;

-- p_permanent: answers about the clean seeded state (data version 0) never expire, so they survive every reset.
create or replace function put_chat_cache(p_key text, p_value jsonb, p_permanent boolean default false) returns int language plpgsql as $$
begin
  insert into chat_cache (key, value, permanent) values (p_key, p_value, coalesce(p_permanent, false))
  on conflict (key) do update set value = excluded.value, created_at = now(), permanent = excluded.permanent;
  delete from chat_cache where created_at < now() - interval '7 days' and not permanent;
  return 1;
end $$;
