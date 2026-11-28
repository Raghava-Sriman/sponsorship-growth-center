-- Supabase only. All writes go through Next.js server routes that use the service-role key (server-side only).
-- RLS is on for every table. anon / authenticated keys may only READ (select policy); they cannot write.
-- Write functions (volatile) are executable by service_role only. Read functions (stable / immutable: they cannot write) may also be called with the anon key.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists read_only on %I', t);
    execute format('create policy read_only on %I for select to anon, authenticated using (true)', t);
  end loop;
end $$;

grant usage on schema public to anon, authenticated, service_role;
grant select on all tables in schema public to anon, authenticated;
revoke insert, update, delete, truncate on all tables in schema public from anon, authenticated;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f' and p.provolatile in ('s', 'i') loop
    execute format('grant execute on function %s to anon, authenticated', f.sig);
  end loop;
end $$;
notify pgrst, 'reload schema';

-- Heavy reads run as service_role; give that role a longer statement timeout than PostgREST's 8 s default when the platform allows it.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    begin execute 'alter role service_role set statement_timeout = ''20s'''; exception when others then raise notice 'service_role timeout not changed: %', sqlerrm; end;
  end if;
end $$;

