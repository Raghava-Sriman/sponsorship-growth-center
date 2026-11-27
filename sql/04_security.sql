-- Supabase only. All writes go through Next.js server routes that use the service-role key (server-side only).
-- RLS is on for every table. anon / authenticated keys may only READ (select policy); they cannot write.
-- Functions (including every write function) are executable by service_role only.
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
notify pgrst, 'reload schema';
