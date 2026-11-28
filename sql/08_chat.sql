-- 08_chat.sql: data version and the chatbot answer cache (free-tier design, see README "Chatbot on free tiers").
-- Data version: a sequence bumped by a statement-level trigger on every table except the cache and the logs, so ANY write
-- (UI action, chatbot confirm, reset, dataset upload, seed) changes it. Cached answers are keyed by question + as-of date + this version,
-- so a cached answer can never describe data that has since changed.
create sequence if not exists data_version_seq;

create or replace function bump_data_version() returns trigger language plpgsql as $$
begin
  perform nextval('data_version_seq');
  return null;
end $$;

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public'
           and tablename not in ('chat_cache', 'edit_log', 'import_log', '_migration_chunks') loop
    execute format('drop trigger if exists zz_data_version on %I', t);
    execute format('create trigger zz_data_version after insert or update or delete or truncate on %I for each statement execute function bump_data_version()', t);
  end loop;
end $$;

create or replace function get_data_version() returns bigint language sql stable as $$
  select case when is_called then last_value else 0 end from data_version_seq
$$;

-- Answer cache. key = sha of (normalised question, earlier user questions in the conversation, as-of date, data version).
create or replace function get_chat_cache(p_key text) returns jsonb language sql stable as $$
  select value from chat_cache where key = p_key
$$;

create or replace function put_chat_cache(p_key text, p_value jsonb) returns int language plpgsql as $$
begin
  insert into chat_cache (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value, created_at = now();
  delete from chat_cache where created_at < now() - interval '7 days';
  return 1;
end $$;
