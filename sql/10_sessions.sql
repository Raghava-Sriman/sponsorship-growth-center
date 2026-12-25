-- Per-visitor demo sessions. A visitor's first edit creates a private copy of the writable tables in its own schema; the existing
-- functions then run with that schema first on the search path, so no function needs to know about sessions and public is never
-- written by a visitor. Visitors who have not edited anything keep reading public (and its caches). Copies expire after 24 hours.

create table if not exists demo_sessions (schema_name text primary key, created_at timestamptz not null default now(),
  last_write timestamptz not null default now());

create or replace function session_schema(p_sid text) returns text language sql immutable as $$ select 'demo_' || substr(md5(p_sid), 1, 24) $$;

-- Shared by everyone: counters, AI budgets, caches keyed by session, and the read-only attendee dataset.
create or replace function session_global_table(p_table text) returns boolean language sql immutable as $$
  select p_table in ('demo_sessions', 'chat_cache', 'read_results', 'visitor_usage', 'llm_usage', '_migration_chunks') or p_table like 'att\_%'
$$;

create or replace function session_drop(p_sid text) returns int language plpgsql security definer set search_path = pg_catalog, public as $$
declare s text := public.session_schema(p_sid); n int;
begin
  perform pg_advisory_xact_lock(hashtext(s));
  execute format('drop schema if exists %I cascade', s);
  delete from public.demo_sessions where schema_name = s;
  get diagnostics n = row_count;
  return n;
end $$;

-- Drops copies older than p_hours, and the least recently used beyond p_keep. At most 5 per call: each copy has dozens of
-- tables, and dropping many in one transaction can exhaust the lock table. A copy in use (locked) is left for later.
create or replace function session_cleanup(p_hours int default 24, p_keep int default 60) returns int
language plpgsql security definer set search_path = pg_catalog, public as $$
declare r record; n int := 0;
begin
  for r in select schema_name from public.demo_sessions
           where created_at < now() - make_interval(hours => p_hours)
              or schema_name in (select schema_name from public.demo_sessions order by last_write desc offset greatest(p_keep, 0))
           order by last_write limit 5
  loop
    continue when not pg_try_advisory_xact_lock(hashtext(r.schema_name));
    execute format('drop schema if exists %I cascade', r.schema_name);
    delete from public.demo_sessions where schema_name = r.schema_name;
    n := n + 1;
  end loop;
  return n;
end $$;

-- search_path is pg_catalog only here, so that constraint and trigger definitions come out with "public." to rewrite.
create or replace function session_create(p_sid text) returns text language plpgsql security definer set search_path = pg_catalog as $$
declare s text := public.session_schema(p_sid); t record; c record; q record; last bigint; called boolean;
begin
  perform pg_advisory_xact_lock(hashtext(s));
  if exists (select 1 from pg_namespace where nspname = s) then return s; end if;
  perform public.session_cleanup(24, 59);
  execute format('create schema %I', s);
  for t in select c2.oid, c2.relname from pg_class c2 join pg_namespace n on n.oid = c2.relnamespace
           where n.nspname = 'public' and c2.relkind = 'r' and not public.session_global_table(c2.relname) loop
    execute format('create table %I.%I (like public.%I including all)', s, t.relname, t.relname);
    execute format('insert into %I.%I overriding system value select * from public.%I', s, t.relname, t.relname);
    for c in select attname from pg_attribute where attrelid = t.oid and attidentity <> '' and not attisdropped loop
      execute format('select setval(pg_get_serial_sequence(%L, %L), greatest(coalesce(max(%I), 0), 1), count(*) > 0) from %I.%I',
                     s || '.' || t.relname, c.attname, c.attname, s, t.relname);
    end loop;
  end loop;
  for q in select sequencename from pg_sequences where schemaname = 'public' and sequencename in ('app_history_seq', 'user_seq', 'data_version_seq') loop
    execute format('create sequence %I.%I', s, q.sequencename);
    execute format('select last_value, is_called from public.%I', q.sequencename) into last, called;
    perform setval(format('%I.%I', s, q.sequencename)::regclass, last, called);
  end loop;
  -- foreign keys and triggers, added after the copy so loading it is not logged as edits
  for c in select rel.relname, con.conname, pg_get_constraintdef(con.oid) def from pg_constraint con
           join pg_class rel on rel.oid = con.conrelid join pg_namespace n on n.oid = rel.relnamespace
           where n.nspname = 'public' and con.contype = 'f' and not public.session_global_table(rel.relname) loop
    execute format('alter table %I.%I add constraint %I %s', s, c.relname, c.conname, replace(c.def, 'REFERENCES public.', format('REFERENCES %I.', s)));
  end loop;
  for c in select pg_get_triggerdef(tg.oid) def from pg_trigger tg join pg_class rel on rel.oid = tg.tgrelid join pg_namespace n on n.oid = rel.relnamespace
           where n.nspname = 'public' and not tg.tgisinternal and not public.session_global_table(rel.relname) loop
    execute replace(c.def, ' ON public.', format(' ON %I.', s));
  end loop;
  insert into public.demo_sessions (schema_name) values (s) on conflict (schema_name) do update set created_at = now(), last_write = now();
  return s;
end $$;

-- Runs one public function against the visitor's copy. p_write creates the copy if it is missing; a read of a missing (expired)
-- copy returns {"found": false} and the app reads public instead.
create or replace function session_call(p_sid text, p_fn text, p_args jsonb default '{}'::jsonb, p_write boolean default false) returns json
language plpgsql security definer set search_path = pg_catalog, public as $$
declare s text := public.session_schema(p_sid); proc record; a record; parts text[] := '{}'; res json; keys text[];
begin
  if p_sid is null or length(p_sid) < 16 then raise exception 'A demo session id is required'; end if;
  if p_fn like 'session\_%' or p_fn in ('clear_all_data', 'seed_app_data', 'record_import', 'reset_demo_data') then
    raise exception 'Function not allowed in a session: %', p_fn;
  end if;
  if p_write then
    perform public.session_create(p_sid);
    update public.demo_sessions set last_write = now() where schema_name = s;
  elsif not exists (select 1 from pg_namespace where nspname = s) then
    return json_build_object('found', false);
  end if;
  keys := array(select jsonb_object_keys(coalesce(p_args, '{}'::jsonb)));
  select p.oid, p.proargnames, p.proargtypes::oid[] types, p.pronargs into proc
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = p_fn and p.prokind = 'f' and keys <@ coalesce(p.proargnames[1:p.pronargs], '{}')
    limit 1;
  if proc.oid is null then raise exception 'No function % with arguments %', p_fn, keys; end if;
  for a in select proc.proargnames[i] nm, format_type(proc.types[i - 1], null) ty from generate_series(1, proc.pronargs) i loop
    continue when not a.nm = any (keys);
    if jsonb_typeof(p_args -> a.nm) = 'null' then
      parts := parts || format('%I => null::%s', a.nm, a.ty);
    elsif a.ty in ('jsonb', 'json') then
      parts := parts || format('%I => %L::%s', a.nm, (p_args -> a.nm)::text, a.ty);
    elsif a.ty like '%[]' then
      parts := parts || format('%I => %L::%s', a.nm, array(select jsonb_array_elements_text(p_args -> a.nm))::text, a.ty);
    else
      parts := parts || format('%I => %L::%s', a.nm, p_args ->> a.nm, a.ty);
    end if;
  end loop;
  perform set_config('search_path', format('%I, public, pg_catalog', s), true);
  execute format('select coalesce(json_agg(to_json(x)), ''[]''::json) from public.%I(%s) x', p_fn, array_to_string(parts, ', ')) into res;
  return json_build_object('found', true, 'rows', res);
end $$;

-- Server only. These run as their owner, so nobody but the service role may call them (functions are public by default).
alter table demo_sessions enable row level security;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'session\_%' loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    drop policy if exists read_only on demo_sessions;
    revoke all on demo_sessions from anon, authenticated;
  end if;
end $$;
notify pgrst, 'reload schema';
