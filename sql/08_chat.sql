-- 08_chat.sql: data version and the chatbot answer cache (free-tier design, see README "Chatbot on free tiers").
-- Data version: a sequence bumped by a statement-level trigger on every table except the cache and the logs, so ANY write
-- (UI action, chatbot confirm, reset, dataset upload, seed) changes it. Cached answers are keyed by question + as-of date + this version,
-- so a cached answer can never describe data that has since changed.
create sequence if not exists data_version_seq;
create table if not exists data_state (id int primary key default 1 check (id = 1), clean boolean not null default false);
insert into data_state (id, clean) values (1, false) on conflict (id) do nothing;

create or replace function bump_data_version() returns trigger language plpgsql as $$
begin
  perform nextval('data_version_seq');
  update data_state set clean = false where clean;  -- any write leaves the clean seeded state (see sql/09_ops.sql)
  return null;
end $$;

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public'
           and tablename not in ('chat_cache', 'edit_log', 'import_log', '_migration_chunks', 'data_state', 'llm_usage', 'visitor_usage', 'replay_store', 'loop_progress') loop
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
