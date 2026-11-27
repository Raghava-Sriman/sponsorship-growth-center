-- Supabase only. The browser never talks to Postgres directly: all reads/writes go through Next.js server
-- routes that use the service-role key. So: RLS on with no policies (anon/authenticated see nothing),
-- and functions executable by service_role only.
do $$
declare t text;
begin
  foreach t in array array['read_me','field_guide','event','targets','brands','sponsor_contacts','sponsor_campaigns',
    'sponsor_interactions','brand_qualification','partner_opportunities','opportunity_history','sponsor_activations',
    'tasks','payments','assumptions'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

-- Newer Supabase projects do not auto-grant table privileges. Grant only the server role (service_role).
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
revoke all on all tables in schema public from anon, authenticated;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
grant usage on sequence app_history_seq to service_role;
notify pgrst, 'reload schema';
