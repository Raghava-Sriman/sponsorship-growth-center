-- 09_ops.sql: operations tables and functions (idempotent; run by the loader, the setup and the migration after 08_chat.sql).
--   data_state     the clean-seed flag behind the fixed data version (see get_data_version in 08_chat.sql)
--   llm_usage      per-provider daily AI budget counters (stop at 90% of the known free limit)
--   visitor_usage  per-visitor soft limit (AI questions per hour)
--   replay_store   the Replay page precomputed per data version (no heavy SQL on page load)
--   loop_progress  the weekly loop checklist, per selected week
-- None of these tables bumps the data version (they are excluded in 08_chat.sql), so using them never invalidates a cache.

create table if not exists data_state (id int primary key default 1 check (id = 1), clean boolean not null default false);
insert into data_state (id, clean) values (1, false) on conflict (id) do nothing;
-- Headline numbers before and after each UI edit, so the Copilot can say what an edit changed (explain_edit). A log table: it never bumps a version.
create table if not exists edit_snapshots (
  id bigint generated always as identity primary key, at timestamptz not null default now(), as_of date not null,
  action text not null, summary text, before jsonb, after jsonb
);
create or replace function record_edit_snapshot(p_as_of date, p_action text, p_summary text, p_before jsonb, p_after jsonb) returns bigint language sql volatile as $$
  insert into edit_snapshots (as_of, action, summary, before, after) values (p_as_of, p_action, p_summary, p_before, p_after) returning id
$$;
create or replace function get_edit_snapshots(p_limit int default 5) returns table (id bigint, at timestamptz, as_of date, action text, summary text, before jsonb, after jsonb)
language sql stable as $$ select id, at, as_of, action, summary, before, after from edit_snapshots order by id desc limit greatest(1, least(coalesce(p_limit, 5), 50)) $$;
-- The headline numbers the snapshots compare (one cheap call).
create or replace function get_headline(as_of date) returns table (confirmed int, qualified int, open_deals int, projected_deals numeric, forecast_cash_inr numeric,
  received_before_event_inr numeric, invoiced_unpaid_inr numeric, confirmed_value_inr numeric)
language sql stable as $$
  select t.partnerships_actual::int, t.qualified_actual::int, f.open_opportunities::int, fc.projected_confirmed, fc.projected_cash_before_event_inr,
         c.received_before_event_inr, c.invoiced_unpaid_inr, f.confirmed_value_inr
  from get_targets(as_of) t, get_funnel(as_of) f, get_forecast(as_of) fc, get_cash_position(as_of) c
$$;

-- Shared read cache: the result of a read function, keyed by function + arguments + the versions of the tables it reads (see get_rpc_deps).
-- Every serverless instance has its own memory cache; this table lets a cold instance read a result another instance (or a post-write
-- prewarm) already computed, instead of recomputing it. A key can never describe changed data, because the key contains the table versions.
create table if not exists read_results (key text primary key, value jsonb not null, at timestamptz not null default now());
create or replace function get_read_results(p_keys text[]) returns table (key text, value jsonb) language sql stable as $$
  select r.key, r.value from read_results r where r.key = any (p_keys)
$$;
create or replace function put_read_result(p_key text, p_value jsonb) returns void language sql volatile as $$
  insert into read_results (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value, at = now();
  delete from read_results where at < now() - interval '1 day' and random() < 0.05;
$$;

create table if not exists llm_usage (day date not null, provider text not null, model text not null, calls int not null default 0,
  exhausted boolean not null default false, updated_at timestamptz not null default now(), primary key (day, provider, model));
create table if not exists visitor_usage (sid text not null, hour timestamptz not null, n int not null default 0, primary key (sid, hour));
create table if not exists replay_store (kind text primary key, data_version bigint not null, payload jsonb not null, refreshed_at timestamptz not null default now());
create table if not exists loop_progress (week date not null, step text not null, item text not null, done_at timestamptz not null default now(),
  primary key (week, step, item));

-- Indexes on the history tables (every as-of view reads "latest version on or before the cutoff").
create index if not exists opportunity_history_opp_eff on opportunity_history (opportunity_id, effective_at);
create index if not exists brand_qualification_brand_eff on brand_qualification (brand_id, effective_at);
create index if not exists sponsor_interactions_brand_at on sponsor_interactions (brand_id, occurred_at);
create index if not exists sponsor_interactions_at on sponsor_interactions (occurred_at);
create index if not exists payments_opp on payments (opportunity_id);
create index if not exists tasks_due on tasks (due_date);

create or replace function mark_data_clean() returns void language sql as $$ update data_state set clean = true where id = 1 $$;

-- ---------- AI budget per provider (free tiers) ----------
-- Known free limits: Gemini 20 requests per model per day (Pacific day); OpenRouter free models 50 requests per day for the account;
-- Groq 1,000 requests per model per day. A provider is skipped at 90% of its limit, or once it has answered 429 today.
create or replace function llm_limit(p_provider text) returns int language sql immutable as $$
  select case when p_provider like 'gemini%' then 20 when p_provider = 'openrouter' then 50 when p_provider = 'groq' then 1000 else 50 end
$$;
create or replace function llm_day(p_provider text) returns date language sql stable as $$
  select case when p_provider like 'gemini%' then (now() at time zone 'America/Los_Angeles')::date else (now() at time zone 'UTC')::date end
$$;
-- Reserve one call: true (and counted) if under 90% of the limit and not exhausted; false = use the next model or provider.
create or replace function llm_reserve(p_provider text, p_model text) returns boolean language plpgsql as $$
declare m text := case when p_provider = 'openrouter' then '*' else p_model end; d date := llm_day(p_provider); r llm_usage;
begin
  insert into llm_usage (day, provider, model) values (d, p_provider, m) on conflict do nothing;
  select * into r from llm_usage where day = d and provider = p_provider and model = m for update;
  if r.exhausted or r.calls >= floor(0.9 * llm_limit(p_provider)) then return false; end if;
  update llm_usage set calls = calls + 1, updated_at = now() where day = d and provider = p_provider and model = m;
  delete from llm_usage where day < current_date - 7;
  return true;
end $$;
create or replace function llm_mark_exhausted(p_provider text, p_model text) returns int language sql as $$
  insert into llm_usage (day, provider, model, exhausted) values (llm_day(p_provider), p_provider, case when p_provider = 'openrouter' then '*' else p_model end, true)
  on conflict (day, provider, model) do update set exhausted = true, updated_at = now();
  select 1
$$;
create or replace function get_llm_usage() returns table (day date, provider text, model text, calls int, daily_limit int, stop_at int, exhausted boolean)
language sql stable as $$
  select day, provider, model, calls, llm_limit(provider), floor(0.9 * llm_limit(provider))::int, exhausted from llm_usage order by day desc, provider, model
$$;

-- ---------- per-visitor soft limit ----------
-- Counts AI questions (cache hits are free) per browser session per hour; returns the count including this one.
create or replace function visitor_take(p_sid text) returns int language plpgsql as $$
declare n int;
begin
  insert into visitor_usage (sid, hour, n) values (p_sid, date_trunc('hour', now()), 1)
  on conflict (sid, hour) do update set n = visitor_usage.n + 1 returning visitor_usage.n into n;
  delete from visitor_usage where hour < now() - interval '2 days';
  return n;
end $$;

-- ---------- Replay precomputed per data version ----------
create or replace function refresh_replay_store() returns bigint language plpgsql as $$
declare v bigint := get_data_version(); p jsonb;
begin
  if exists (select 1 from replay_store where kind = 'replay' and data_version = v) then return v; end if;  -- already current
  select jsonb_build_object(
    'weeks', (select jsonb_agg(w.week_end order by w.week_end) from replay_weeks() w),
    'week_rows', (select jsonb_object_agg(w.week_end::text, to_jsonb(r)) from replay_weeks() w cross join lateral get_replay_week(w.week_end) r),
    'backtest', (select jsonb_agg(to_jsonb(b)) from get_backtest() b),
    'forecast_backtest', (select jsonb_agg(to_jsonb(f) order by f.week_end) from get_forecast_backtest() f)) into p;
  insert into replay_store (kind, data_version, payload, refreshed_at) values ('replay', v, p, now())
  on conflict (kind) do update set data_version = excluded.data_version, payload = excluded.payload, refreshed_at = now();
  return v;
end $$;
create or replace function get_replay_store() returns table (data_version bigint, current_version bigint, stale boolean, payload jsonb, refreshed_at timestamptz)
language sql stable as $$
  select r.data_version, get_data_version(), r.data_version <> get_data_version(), r.payload, r.refreshed_at from replay_store r where r.kind = 'replay'
$$;

-- ---------- weekly loop checklist (per selected week; the week = the as-of date) ----------
create or replace function loop_mark(p_week date, p_step text, p_item text) returns int language sql as $$
  insert into loop_progress (week, step, item) values (p_week, p_step, p_item) on conflict do nothing;
  select 1
$$;
create or replace function get_loop_status(p_week date)
returns table (step text, ord int, done boolean, items jsonb)
language sql stable as $$
  with marks as (select step, item from loop_progress where week = p_week),
  red as (select key, bet, rule from get_decision_flags(p_week) where not review_mode and flag in ('stop', 'escalate', 'change')),
  ex as (select count(*)::int n from tasks where due_date between p_week and p_week + 7),
  di as (
    select coalesce(jsonb_agg(jsonb_build_object('item', 'flag:' || r.key, 'label', r.bet || ': ' || r.rule,
             'done', exists (select 1 from marks m where m.step = 'Diagnose' and m.item = 'flag:' || r.key))), '[]'::jsonb) j,
           coalesce(bool_and(exists (select 1 from marks m where m.step = 'Diagnose' and m.item = 'flag:' || r.key)), true) d
    from red r
  )
  select 'Measure', 1, exists (select 1 from marks where step = 'Measure'),
         jsonb_build_array(jsonb_build_object('item', 'viewed', 'label', 'Viewed pace and cash on the command center', 'done', exists (select 1 from marks where step = 'Measure')))
  union all
  select 'Diagnose', 2, di.d, case when jsonb_array_length(di.j) = 0 then jsonb_build_array(jsonb_build_object('item', 'none', 'label', 'No red flags this week', 'done', true)) else di.j end from di
  union all
  select 'Decide', 3, exists (select 1 from marks where step = 'Decide'),
         jsonb_build_array(jsonb_build_object('item', 'decided', 'label', 'Chose actions or drafted tasks', 'done', exists (select 1 from marks where step = 'Decide')))
  union all
  select 'Execute', 4, ex.n > 0, jsonb_build_array(jsonb_build_object('item', 'tasks', 'label', ex.n || ' tasks due this week (' || to_char(p_week, 'DD Mon') || ' to ' || to_char(p_week + 7, 'DD Mon') || ')', 'done', ex.n > 0)) from ex
  union all
  select 'Verify', 5, exists (select 1 from marks where step = 'Verify'),
         jsonb_build_array(jsonb_build_object('item', 'viewed', 'label', 'Compared last week''s tasks with what moved', 'done', exists (select 1 from marks where step = 'Verify')))
  order by 2
$$;

-- Heavy functions get their own statement timeout (applies to the statements they run).
do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('get_backtest', 'get_forecast_backtest', 'get_replay_week', 'refresh_replay_store', 'get_data_checks',
             'plan_capacity', 'plan_bets', 'get_monday_brief', 'get_todo_suggestions', 'explain_change', 'get_loop_status') loop
    execute format('alter function %s set statement_timeout = %L', f.sig, '15s');
  end loop;
end $$;
