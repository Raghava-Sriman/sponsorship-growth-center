-- Sponsorship Growth Center: app functions (settings, assumptions, 2026 plan v3, payments, edits, tasks, campaigns, log)

-- Seed functions turn edit logging off for their own transaction (bulk re-seeds are not user edits).
create or replace function skip_edit_log() returns void language sql as $$ select set_config('sgc.skip_log', 'on', true) $$;

-- ---------- settings ----------
create or replace function seed_settings() returns void language plpgsql as $$
begin
  perform skip_edit_log();
  delete from settings where true;  -- explicit WHERE: Supabase blocks unqualified DELETE over the API
  insert into settings (key, label, value, value_text, note, sort_order) values
  ('payment_terms_days', 'Payment terms (days from invoice to due date)', 21, null,
     'SIMULATED payments: invoice on confirmation, due this many days later, received on the due date', 10),
  ('default_as_of', 'Default as-of date', null, '2025-03-15', 'Start of the revised target plan (55 qualified / 28 partnerships)', 20),
  ('season_start', 'Season start (week 1)', null, '2025-01-15', '"By week N" rules count weeks from this date', 30),
  ('review_after', 'Review mode after', null, '2025-04-13', 'Event end date. Later dates show results only, no recommendations', 40);
  perform set_config('sgc.skip_log', 'off', true);
end $$;


create or replace function get_settings()
returns table (key text, label text, value numeric, value_text text, note text)
language sql stable as $$ select key, label, value, value_text, note from settings order by sort_order $$;

create or replace function update_setting(p_key text, p_value numeric default null, p_value_text text default null) returns settings
language plpgsql as $$
declare r settings;
begin
  update settings set value = coalesce(p_value, value), value_text = coalesce(p_value_text, value_text)
  where key = p_key returning * into r;
  if r.key is null then raise exception 'Unknown setting %', p_key; end if;
  if p_key = 'payment_terms_days' then perform seed_payments(); end if;  -- re-derive simulated invoices with new terms
  return r;
end $$;

-- ---------- assumptions (2026 model v3) ----------
create or replace function seed_assumptions() returns void language plpgsql as $$
begin
  perform skip_edit_log();
  delete from assumptions where true;
  insert into assumptions (key, label, value, display, unit, source, note, sort_order) values
  ('warm_brands_base', 'Warm brands worked (base)', 44, '44', 'count', 'dataset',
     '2025 distinct brands touched by warm campaigns SC02, SC04, SC05', 10),
  ('warm_brands_stretch', 'Warm brands worked (stretch: warm-intro engine)', 59, '59', 'count', 'assumption',
     'Warm-intro engine adds ~15 brands (about 2 new warm brands per week)', 11),
  ('qualified_rate', 'Warm brand -> qualified', 36.0/44, '36/44', 'ratio', 'dataset', '2025: 36 of 44 warm brands qualified', 20),
  ('q_to_opp_2025', 'Qualified -> opportunity (2025)', 25.0/36, '25/36', 'ratio', 'dataset',
     '2025: 25 opportunities from 36 warm qualified brands (12 left idle)', 30),
  ('q_to_opp_plan', 'Qualified -> opportunity (7-day rule)', 0.90, '0.90', 'ratio', 'assumption',
     '7-day rule: an opportunity for 90% of qualified brands', 31),
  ('existing_opportunities', 'Opportunities worked the 2025 way', 25, '25', 'count', 'dataset',
     'The first 25 opportunities close at the warm close rate; extra ones at the new-brand rate', 35),
  ('close_rate_existing', 'Warm close rate (close-rate input)', 24.0/25, '24/25', 'ratio', 'dataset',
     '2025: 24 of 25 warm opportunities confirmed. New brands close at the lower of this and the new-brand rate', 40),
  ('close_rate_new', 'Close rate, newly worked qualified brands', 0.50, '0.50', 'ratio', 'assumption',
     'Brands left idle in 2025 are probably weaker; assume half close', 41),
  ('withdrawal_rate', 'Withdrawal rate (new deals only)', 1.0/25, '1/25', 'ratio', 'dataset',
     '2025: 1 of 25 confirmed deals withdrew (Cobalt Learning). Applied to NEW deals only', 50),
  ('cash_share', 'Cash share of deals', 20.0/24, '20/24', 'ratio', 'dataset', '2025: 20 of 24 standing deals were cash', 60),
  ('avg_cash_deal', 'Average cash deal (INR)', 100000, '₹1,00,000', 'inr', 'dataset', '2025: ₹20,00,000 across 20 cash deals', 70),
  ('fnb_engaged_brands', 'Engaged F&B brands (F&B package pool)', 16, '16', 'count', 'dataset',
     'Food and beverage brands whose latest status is engaged', 80),
  ('fnb_qualify_rate', 'F&B package: engaged brands that qualify', 0.25, '0.25', 'ratio', 'assumption',
     'F&B package converts 4 of the 16 engaged F&B brands', 81),
  ('tier_gold_share', 'Tier ladder: share choosing Gold', 0.25, '0.25', 'ratio', 'assumption', 'Tier ladder: a quarter of deals pick Gold', 90),
  ('tier_gold_uplift', 'Tier ladder: Gold uplift per deal (INR)', 50000, '₹50,000', 'inr', 'assumption',
     'Gold adds ₹50,000. 2025 activated deals were larger, but that is an association, not proof', 91),
  ('prefest_collection_base', 'Collected before the fest (base)', 0.70, '0.70', 'ratio', 'GHC experience',
     'Share of signed cash collected before the event', 100),
  ('prefest_collection_stretch', 'Collected before the fest (stretch: upfront terms)', 0.85, '0.85', 'ratio', 'assumption',
     'Upfront terms raise pre-fest collection', 101);
  perform set_config('sgc.skip_log', 'off', true);
end $$;

create or replace function get_assumptions()
returns table (key text, label text, value numeric, display text, unit text, source text, note text, updated_at timestamptz)
language sql stable as $$
  select key, label, value, display, unit, source, note, updated_at from assumptions order by sort_order, key
$$;

create or replace function update_assumption(p_key text, p_value numeric) returns assumptions
language plpgsql as $$
declare r assumptions;
begin
  update assumptions set value = p_value,
    display = case when unit = 'inr' then '₹' || p_value::text else p_value::text end,
    updated_at = now()
  where key = p_key returning * into r;
  if r.key is null then raise exception 'Unknown assumption %', p_key; end if;
  return r;
end $$;

-- ---------- 2026 plan: exact port of run() in sponsor_model_v3.py ----------
--   fq    = engaged F&B brands x F&B qualify rate (only when the F&B package is on)
--   opps  = 25 + (warm - 44) x QR x q2o + fq x q2o       when q2o is the 2025 rate
--         = (warm x QR + fq) x q2o                       otherwise
--   old   = min(opps, 25) ; new = opps - old
--   deals = old x c_old + new x c_new x (1 - withdrawal)  with c_new = min(close_rate_new, c_old) (v3 sensitivity rule)
--   avg   = avg cash deal + (Gold share x Gold uplift when the tier ladder is on)
--   signed cash = deals x cash share x avg ; cash before fest = signed cash x pre-fest rate
-- p_overrides lets callers (Plan page, chatbot what-ifs) change any assumption without saving it.
create or replace function plan_2026(p_overrides jsonb default '{}'::jsonb)
returns table (step int, scenario text, warm_brands numeric, qualified numeric, opportunities numeric, deals numeric,
               cash_deals numeric, avg_cash_deal_inr numeric, signed_cash_inr numeric, signed_cash_lakh numeric,
               prefest_rate numeric, collected_inr numeric, collected_lakh numeric, contribution_lakh numeric,
               close_rate_used numeric, assumptions_used text)
language sql stable as $$
  with a as (select coalesce((select jsonb_object_agg(key, value) from assumptions), '{}'::jsonb) || coalesce(p_overrides, '{}'::jsonb) j),
  v as (
    select (j->>'warm_brands_base')::numeric wb, (j->>'warm_brands_stretch')::numeric ws,
           (j->>'qualified_rate')::numeric qr, (j->>'q_to_opp_2025')::numeric q25, (j->>'q_to_opp_plan')::numeric qp,
           (j->>'existing_opportunities')::numeric ex, (j->>'close_rate_existing')::numeric ce, (j->>'close_rate_new')::numeric cn,
           (j->>'withdrawal_rate')::numeric wd, (j->>'cash_share')::numeric cs, (j->>'avg_cash_deal')::numeric ac,
           (j->>'fnb_engaged_brands')::numeric fe, (j->>'fnb_qualify_rate')::numeric fr,
           (j->>'tier_gold_share')::numeric gs, (j->>'tier_gold_uplift')::numeric gu,
           (j->>'prefest_collection_base')::numeric pb, (j->>'prefest_collection_stretch')::numeric ps
    from a
  ),
  s(step, scenario, warm, use25, fnb, tiers, pf, used) as (
    select 1, '2025 (estimate)', wb, true, false, false, pb,
           'warm_brands_base, qualified_rate, q_to_opp_2025, close_rate_existing, cash_share, avg_cash_deal, prefest_collection_base' from v
    union all select 2, 'Base: 7-day rule', wb, false, false, false, pb, '+ q_to_opp_plan, close_rate_new, withdrawal_rate' from v
    union all select 3, '+ warm-intro engine', ws, false, false, false, pb, '+ warm_brands_stretch' from v
    union all select 4, '+ F&B package', ws, false, true, false, pb, '+ fnb_engaged_brands, fnb_qualify_rate' from v
    union all select 5, '+ tier ladder', ws, false, true, true, pb, '+ tier_gold_share, tier_gold_uplift' from v
    union all select 6, 'Stretch: + upfront terms', ws, false, true, true, ps, '+ prefest_collection_stretch' from v
  ),
  c as (
    select s.*, v.*,
      case when s.fnb then v.fe * v.fr else 0 end as fq
    from s, v
  ),
  o as (
    select c.*,
      c.warm * c.qr + c.fq as qual,
      case when c.use25 then c.ex + (c.warm - c.wb) * c.qr * c.q25 + c.fq * c.q25
           else (c.warm * c.qr + c.fq) * c.qp end as opps
    from c
  ),
  d as (
    select o.*,
      least(o.opps, o.ex) * o.ce + (o.opps - least(o.opps, o.ex)) * least(o.cn, o.ce) * (1 - o.wd) as dl,
      o.ac + case when o.tiers then o.gs * o.gu else 0 end as avg_deal
    from o
  )
  select step, scenario, round(warm, 2), round(qual, 2), round(opps, 2), round(dl, 2), round(dl * cs, 2), round(avg_deal, 2),
         round(dl * cs * avg_deal, 2), round(dl * cs * avg_deal / 100000, 1), pf,
         round(dl * cs * avg_deal * pf, 2), round(dl * cs * avg_deal * pf / 100000, 1),
         round((dl * cs * avg_deal * pf - lag(dl * cs * avg_deal * pf) over (order by step)) / 100000, 1),
         round(ce, 4), used
  from d order by step
$$;

-- ---------- payments (SIMULATED) ----------
-- Rule: one invoice per confirmed cash opportunity (latest stage partner_confirmed at the data end date).
-- invoice_amount = confirmed_value_inr; invoice_date = first confirmation date (IST);
-- due_date = invoice_date + payment terms (setting, default 21 days); received in full on the due date (12:00 IST).
create or replace function seed_payments() returns int language plpgsql as $$
declare n int; terms int := setting_num('payment_terms_days', 21)::int;
begin
  perform skip_edit_log();
  delete from payments where true;
  insert into payments (opportunity_id, invoice_amount_inr, invoice_date, due_date, received_amount_inr, received_at, note)
  select o.opportunity_id, o.confirmed_value_inr, ist_date(o.first_confirmed_at), ist_date(o.first_confirmed_at) + terms,
         o.confirmed_value_inr, ((ist_date(o.first_confirmed_at) + terms)::text || ' 12:00:00+05:30')::timestamptz,
         'SIMULATED: invoiced on confirmation, due ' || terms || ' days later, assumed received on the due date'
  from opportunities_asof(data_end_date()) o
  where o.stage = 'partner_confirmed' and o.support_type = 'cash';
  get diagnostics n = row_count;
  perform set_config('sgc.skip_log', 'off', true);
  return n;
end $$;

-- ---------- edits: insert new history versions, never overwrite ----------
create or replace function change_opportunity_stage(
  p_opportunity_id text, p_stage text, p_effective_at timestamptz default null,
  p_confirmed_value_inr numeric default null, p_proposed_value_inr numeric default null, p_owner_id text default null)
returns opportunity_history language plpgsql as $$
declare
  l opportunity_history; r opportunity_history; eff timestamptz := coalesce(p_effective_at, now());
  v_owner_name text; v_support text; v_proposed numeric; v_confirmed numeric;
  terms int := setting_num('payment_terms_days', 21)::int;
begin
  select * into l from opportunity_history where opportunity_id = p_opportunity_id
    order by effective_at desc, history_id desc limit 1;
  if l.history_id is null then raise exception 'Unknown opportunity %', p_opportunity_id; end if;
  if eff < l.effective_at then
    raise exception 'effective_at % is before the latest version (%); history can only be appended', eff, l.effective_at;
  end if;
  if p_owner_id is not null then
    select owner_name into v_owner_name from list_owners() where owner_id = p_owner_id;
    if v_owner_name is null then raise exception 'Unknown owner %', p_owner_id; end if;
  end if;
  v_proposed := coalesce(p_proposed_value_inr, l.proposed_value_inr);
  v_confirmed := case when p_stage = 'partner_confirmed'
                      then coalesce(p_confirmed_value_inr, nullif(l.confirmed_value_inr, 0), v_proposed) else 0 end;
  insert into opportunity_history (opportunity_name, brand_name, stage, proposed_value_inr, confirmed_value_inr, owner_name,
    effective_at, history_id, opportunity_id, brand_id, owner_id, recorded_by, recorded_at)
  values (l.opportunity_name, l.brand_name, p_stage, v_proposed, v_confirmed, coalesce(v_owner_name, l.owner_name),
    eff, 'OHX' || lpad(nextval('app_history_seq')::text, 5, '0'), l.opportunity_id, l.brand_id,
    coalesce(p_owner_id, l.owner_id), 'app', now())
  returning * into r;

  select support_type into v_support from partner_opportunities where opportunity_id = p_opportunity_id;
  if p_stage = 'partner_confirmed' and v_support = 'cash'
     and not exists (select 1 from payments where opportunity_id = p_opportunity_id) then
    insert into payments (opportunity_id, invoice_amount_inr, invoice_date, due_date, received_amount_inr, received_at, note)
    values (p_opportunity_id, v_confirmed, ist_date(eff), ist_date(eff) + terms, v_confirmed,
            ((ist_date(eff) + terms)::text || ' 12:00:00+05:30')::timestamptz,
            'SIMULATED: auto-created when the stage was set to partner_confirmed in the app; received on the due date');
  end if;
  return r;
end $$;

create or replace function change_qualification(
  p_brand_id text, p_status text, p_reason text default null, p_effective_at timestamptz default null)
returns brand_qualification language plpgsql as $$
declare l brand_qualification; r brand_qualification; eff timestamptz := coalesce(p_effective_at, now());
begin
  select * into l from brand_qualification where brand_id = p_brand_id order by effective_at desc, history_id desc limit 1;
  if l.history_id is null then raise exception 'Unknown brand %', p_brand_id; end if;
  if eff < l.effective_at then
    raise exception 'effective_at % is before the latest version (%); history can only be appended', eff, l.effective_at;
  end if;
  insert into brand_qualification (brand_name, qualification_status, reason, source_campaign_name, effective_at,
    history_id, brand_id, sponsor_campaign_id, recorded_by, recorded_at)
  values (l.brand_name, p_status, coalesce(p_reason, 'Updated in app'), l.source_campaign_name, eff,
    'BQX' || lpad(nextval('app_history_seq')::text, 5, '0'), l.brand_id, l.sponsor_campaign_id, 'app', now())
  returning * into r;
  return r;
end $$;

-- ---------- tasks ----------
-- p_tasks: JSON array of {title, description, owner_id, related_opportunity_id, related_brand_id, related_campaign_id, initiative_id, due_date}
create or replace function create_tasks(p_tasks jsonb, p_created_by text default 'user')
returns setof tasks language plpgsql as $$
declare t jsonb; v_name text;
begin
  for t in select * from jsonb_array_elements(p_tasks) loop
    v_name := null;
    if t->>'owner_id' is not null then
      select owner_name into v_name from list_owners() where owner_id = t->>'owner_id';
      if v_name is null then raise exception 'Unknown owner %', t->>'owner_id'; end if;
    end if;
    return query insert into tasks (title, description, owner_id, owner_name, related_opportunity_id, related_brand_id,
        related_campaign_id, initiative_id, due_date, status, created_by)
      values (t->>'title', t->>'description', t->>'owner_id', coalesce(v_name, t->>'owner_name'),
        nullif(t->>'related_opportunity_id',''), nullif(t->>'related_brand_id',''), nullif(t->>'related_campaign_id',''),
        nullif(t->>'initiative_id',''), nullif(t->>'due_date','')::date, coalesce(t->>'status','todo'), p_created_by)
      returning *;
  end loop;
end $$;

-- Overdue is judged against the as-of date (the app replays CampusFest 2025 history; default 15 Mar 2025).
create or replace function list_tasks(p_owner_id text default null, p_status text default null,
  p_due_before date default null, p_open_only boolean default false, as_of date default null, p_initiative_id text default null)
returns table (id bigint, title text, description text, owner_id text, owner_name text, related_opportunity_id text,
               related_brand_id text, related_campaign_id text, initiative_id text, due_date date, status text, created_by text,
               created_at timestamptz, is_overdue boolean)
language sql stable as $$
  select t.id, t.title, t.description, t.owner_id, t.owner_name, t.related_opportunity_id, t.related_brand_id,
         t.related_campaign_id, t.initiative_id, t.due_date, t.status, t.created_by, t.created_at,
         t.status <> 'done' and t.due_date < coalesce(as_of, default_as_of())
  from tasks t
  where (p_owner_id is null or t.owner_id = p_owner_id)
    and (p_initiative_id is null or t.initiative_id = p_initiative_id)
    and (p_status is null or t.status = p_status)
    and (p_due_before is null or t.due_date <= p_due_before)
    and (not p_open_only or t.status <> 'done')
  order by t.status = 'done', t.due_date nulls last, t.id
$$;

-- ---------- schema description (lets the analyst say what the data cannot answer) ----------
create or replace function describe_schema()
returns table (table_name text, column_name text, data_type text, meaning text, origin text)
language sql stable as $$
  with m(tbl, csv) as (values
    ('event','event.csv'),('targets','targets.csv'),('brands','brands.csv'),('sponsor_contacts','contacts.csv'),
    ('sponsor_campaigns','sponsor_campaigns.csv'),('sponsor_interactions','sponsor_interactions.csv'),
    ('brand_qualification','brand_qualification_history.csv'),('partner_opportunities','opportunities.csv'),
    ('opportunity_history','opportunity_history.csv'),('sponsor_activations','sponsor_activations.csv'),
    ('tasks',null),('payments',null),('assumptions',null))
  select c.table_name::text, c.column_name::text, c.data_type::text,
         coalesce(f.meaning,
           case c.table_name when 'payments' then 'SIMULATED payment record (not source data)'
                             when 'tasks' then 'App task record'
                             when 'assumptions' then 'Planning assumption'
                             else 'App bookkeeping column' end),
         case when c.table_name = 'payments' then 'simulated'
              when c.table_name in ('tasks','assumptions') then 'app'
              else 'source dataset' end
  from information_schema.columns c
  join m on m.tbl = c.table_name
  left join field_guide f on f.source_table = m.csv and f.field = c.column_name
  where c.table_schema = current_schema()
  order by array_position(array['event','targets','brands','sponsor_contacts','sponsor_campaigns','sponsor_interactions',
    'brand_qualification','partner_opportunities','opportunity_history','sponsor_activations','tasks','payments','assumptions'],
    c.table_name::text), c.ordinal_position
$$;

-- ---------- targets vs actual over time ----------
create or replace function get_target_trend(p_from date default null, p_to date default null, step_days int default 7)
returns table (as_of_date date, qualified_goal numeric, qualified_actual int, partnerships_goal numeric,
               partnerships_actual int, confirmed_value_inr numeric)
language sql stable as $$
  with bounds as (
    select coalesce(p_from, (select min(history_start) from event)) f, coalesce(p_to, default_as_of()) t
  ),
  dates as (
    select d::date as d from bounds, generate_series(t, f, -(step_days || ' days')::interval) d
  )
  select dates.d, g.qualified_goal, g.qualified_actual, g.partnerships_goal, g.partnerships_actual,
         (select coalesce(sum(o.confirmed_value_inr),0) from opportunities_asof(dates.d) o where o.stage = 'partner_confirmed')
  from dates cross join lateral get_targets(dates.d) g
  order by dates.d
$$;

-- ---------- payments (SIMULATED) list + edits ----------
create or replace function list_payments(as_of date default null)
returns table (id bigint, opportunity_id text, opportunity_name text, brand_name text, owner_name text, stage text,
               invoice_amount_inr numeric, invoice_date date, due_date date, received_amount_inr numeric,
               received_at timestamptz, status text, note text)
language sql stable as $$
  select p.id, p.opportunity_id, po.opportunity_name, b.brand_name, o.owner_name, o.stage,
         p.invoice_amount_inr, p.invoice_date, p.due_date, p.received_amount_inr, p.received_at,
         case when p.received_at is not null and p.received_at < cutoff(coalesce(as_of, default_as_of())) then
                case when coalesce(p.received_amount_inr,0) >= p.invoice_amount_inr then 'received' else 'part paid' end
              when p.invoice_date > coalesce(as_of, default_as_of()) then 'not yet invoiced'
              when p.due_date < coalesce(as_of, default_as_of()) then 'overdue'
              else 'due' end,
         p.note
  from payments p
  join partner_opportunities po on po.opportunity_id = p.opportunity_id
  left join brands b on b.brand_id = po.brand_id
  left join opportunities_asof(data_end_date()) o on o.opportunity_id = p.opportunity_id
  order by p.invoice_date, p.id
$$;

create or replace function update_payment(p_id bigint, p_patch jsonb) returns payments
language plpgsql as $$
declare r payments;
begin
  update payments set
    invoice_amount_inr = case when p_patch ? 'invoice_amount_inr' then (p_patch->>'invoice_amount_inr')::numeric else invoice_amount_inr end,
    due_date = case when p_patch ? 'due_date' then (p_patch->>'due_date')::date else due_date end,
    received_amount_inr = case when p_patch ? 'received_amount_inr' then nullif(p_patch->>'received_amount_inr','')::numeric else received_amount_inr end,
    received_at = case when p_patch ? 'received_at' then nullif(p_patch->>'received_at','')::timestamptz else received_at end,
    note = case when p_patch ? 'note' then p_patch->>'note' else note end
  where id = p_id returning * into r;
  if r.id is null then raise exception 'Unknown payment %', p_id; end if;
  return r;
end $$;

-- ---------- task edits ----------
create or replace function update_task(p_id bigint, p_patch jsonb) returns tasks
language plpgsql as $$
declare r tasks; v_name text;
begin
  if p_patch ? 'owner_id' and nullif(p_patch->>'owner_id','') is not null then
    select owner_name into v_name from list_owners() where owner_id = p_patch->>'owner_id';
    if v_name is null then raise exception 'Unknown owner %', p_patch->>'owner_id'; end if;
  end if;
  update tasks set
    title = case when p_patch ? 'title' then p_patch->>'title' else title end,
    description = case when p_patch ? 'description' then p_patch->>'description' else description end,
    owner_id = case when p_patch ? 'owner_id' then nullif(p_patch->>'owner_id','') else owner_id end,
    owner_name = case when p_patch ? 'owner_id' then v_name else owner_name end,
    due_date = case when p_patch ? 'due_date' then nullif(p_patch->>'due_date','')::date else due_date end,
    initiative_id = case when p_patch ? 'initiative_id' then nullif(p_patch->>'initiative_id','') else initiative_id end,
    status = case when p_patch ? 'status' then p_patch->>'status' else status end
  where id = p_id returning * into r;
  if r.id is null then raise exception 'Unknown task %', p_id; end if;
  return r;
end $$;

-- ---------- decision-flag thresholds (slide 3 of the deck; every number editable) ----------
create or replace function seed_flag_thresholds() returns void language plpgsql as $$
begin
  perform skip_edit_log();
  delete from flag_thresholds where true;
  insert into flag_thresholds (key, bet, label, value, unit, note, sort_order) values
  ('pace_target_total', 'Target pace', '2026 target: confirmed partnerships', 28, 'count', 'Pace = 2025 confirmation curve x target / 2025 total', 10),
  ('pace_base_total', 'Target pace', '2025 deals signed (curve total)', 25, 'count', '25 deals were ever confirmed in 2025', 11),
  ('pace_change_below', 'Target pace', 'Change if below this share of pace', 0.80, 'ratio', null, 12),
  ('pace_stop_below', 'Target pace', 'Stop the stretch if below this share at T-30', 0.60, 'ratio', null, 13),
  ('pace_stop_days_before', 'Target pace', 'Stop check applies from this many days before the event', 30, 'days', 'T-30', 14),
  ('warm_need_per_week', 'Bet 1 Warm intros', 'Need: new warm brands per week', 2, 'count', '2+ for 2 weeks = scale', 20),
  ('warm_stop_below', 'Bet 1 Warm intros', 'Stop if below this many per week', 1, 'count', null, 21),
  ('warm_stop_by_week', 'Bet 1 Warm intros', 'Stop check applies from season week', 4, 'week', null, 22),
  ('upfront_need', 'Bet 2 Upfront terms', 'Need: share of signed cash received before T-7', 0.85, 'ratio', '85%+ = scale', 30),
  ('upfront_stop_below', 'Bet 2 Upfront terms', 'Stop if below this share at T-30', 0.70, 'ratio', '70-85% = change', 31),
  ('upfront_measure_days', 'Bet 2 Upfront terms', 'Measure cash received this many days before the event', 7, 'days', 'T-7', 32),
  ('upfront_stop_days_before', 'Bet 2 Upfront terms', 'Stop check applies from this many days before the event', 30, 'days', 'T-30', 33),
  ('sla_days', 'Bet 3 7-day rule', 'Window: days from qualified to opportunity', 7, 'days', null, 40),
  ('sla_opp_need', 'Bet 3 7-day rule', 'Need: share of qualified brands with an opportunity within the window', 0.90, 'ratio', '90%+ = scale', 41),
  ('sla_opp_escalate_below', 'Bet 3 7-day rule', 'Escalate if below this share two weeks running', 0.70, 'ratio', '70-90% = change', 42),
  ('sla_median_target_days', 'Bet 3 7-day rule', 'Target: median days from qualified to proposal_sent', 7, 'days', '2025 value: 10', 43),
  ('tier_gold_need', 'Bet 4 Tier ladder', 'Need: share of deals choosing Gold', 0.25, 'ratio', 'No tiers in 2025 data', 50),
  ('fnb_need', 'Bet 5 F&B package', 'Need: engaged F&B brands that qualify', 4, 'count', 'of 16', 60),
  ('fnb_cohort', 'Bet 5 F&B package', 'Engaged F&B brands in the pool', 16, 'count', null, 61),
  ('fnb_stop_below', 'Bet 5 F&B package', 'Stop if below this many by the stop week', 2, 'count', null, 62),
  ('fnb_stop_by_week', 'Bet 5 F&B package', 'Stop check applies from season week', 4, 'week', null, 63);
  perform set_config('sgc.skip_log', 'off', true);
end $$;

create or replace function get_flag_thresholds()
returns table (key text, bet text, label text, value numeric, unit text, note text)
language sql stable as $$ select key, bet, label, value, unit, note from flag_thresholds order by sort_order $$;

create or replace function update_flag_threshold(p_key text, p_value numeric) returns flag_thresholds
language plpgsql as $$
declare r flag_thresholds;
begin
  update flag_thresholds set value = p_value where key = p_key returning * into r;
  if r.key is null then raise exception 'Unknown threshold %', p_key; end if;
  return r;
end $$;

-- ---------- initiatives (the five bets) ----------
create or replace function seed_initiatives() returns void language plpgsql as $$
begin
  perform skip_edit_log();
  delete from initiatives where true;
  insert into initiatives (id, bet_no, name, description, score_lakh, confidence, hours_budget, owner_id, owner_name, flag_key, kpi, need) values
  ('B1', 1, 'Warm-intro engine', 'Alumni, faculty and past sponsors; 2 intro asks per signed sponsor', 3.1, 'high', 170, 'T01',
     (select owner_name from list_owners() where owner_id = 'T01'), 'warm_intros', 'New warm brands per week', '2 per week'),
  ('B2', 2, 'Upfront terms', 'Bonus deliverable for 100% upfront; MoU and invoice on signing', 2.4, 'medium', 30, 'T02',
     (select owner_name from list_owners() where owner_id = 'T02'), 'upfront_terms', 'Signed cash received before T-7', '85%'),
  ('B3', 3, '7-day rule', 'Open an opportunity within 7 days of qualifying; proposal soon after', 2.1, 'high', 84, 'T05',
     (select owner_name from list_owners() where owner_id = 'T05'), 'seven_day_opp', 'Qualified brands with an opportunity in 7 days', '90%'),
  ('B4', 4, 'Tier ladder', 'Bronze / Silver / Gold packages; Gold adds an activation', 0.8, 'low-medium', 25, 'T03',
     (select owner_name from list_owners() where owner_id = 'T03'), 'tier_ladder', 'Share of deals choosing Gold', '25%'),
  ('B5', 5, 'F&B package', 'Sampling package for the 16 engaged Food and beverage brands', 0.4, 'low', 65, 'T02',
     (select owner_name from list_owners() where owner_id = 'T02'), 'fnb_package', 'Engaged F&B brands that qualify', '4 of 16');
  perform set_config('sgc.skip_log', 'off', true);
end $$;

create or replace function update_initiative(p_id text, p_patch jsonb) returns initiatives
language plpgsql as $$
declare r initiatives; v_name text;
begin
  if p_patch ? 'owner_id' and nullif(p_patch->>'owner_id','') is not null then
    select owner_name into v_name from list_owners() where owner_id = p_patch->>'owner_id';
    if v_name is null then raise exception 'Unknown owner %', p_patch->>'owner_id'; end if;
  end if;
  update initiatives set
    owner_id = case when p_patch ? 'owner_id' then nullif(p_patch->>'owner_id','') else owner_id end,
    owner_name = case when p_patch ? 'owner_id' then v_name else owner_name end,
    hours_budget = case when p_patch ? 'hours_budget' then (p_patch->>'hours_budget')::numeric else hours_budget end,
    score_lakh = case when p_patch ? 'score_lakh' then (p_patch->>'score_lakh')::numeric else score_lakh end
  where id = p_id returning * into r;
  if r.id is null then raise exception 'Unknown initiative %', p_id; end if;
  return r;
end $$;

-- ---------- budgets and costs (SIMULATED placeholders; editable) ----------
create or replace function seed_budgets_costs() returns void language plpgsql as $$
begin
  perform skip_edit_log();
  delete from costs where true;
  delete from budgets where true;
  insert into budgets (scope, scope_id, budget_inr, simulated, note) values
  ('campaign', 'SC01', 25000, true, 'Simulated budget'), ('campaign', 'SC02', 40000, true, 'Simulated budget'),
  ('campaign', 'SC03', 20000, true, 'Simulated budget'), ('campaign', 'SC04', 15000, true, 'Simulated budget'),
  ('campaign', 'SC05', 50000, true, 'Simulated budget'), ('campaign', 'SC06', 10000, true, 'Simulated budget'),
  ('initiative', 'B1', 60000, true, 'Simulated budget'), ('initiative', 'B2', 10000, true, 'Simulated budget'),
  ('initiative', 'B3', 5000, true, 'Simulated budget'), ('initiative', 'B4', 40000, true, 'Simulated budget'),
  ('initiative', 'B5', 30000, true, 'Simulated budget');
  insert into costs (scope, scope_id, category, amount_inr, simulated, note) values
  ('campaign', 'SC01', 'collateral', 12000, true, 'Simulated: email templates and deck'),
  ('campaign', 'SC02', 'travel', 18000, true, 'Simulated: intro meetings'),
  ('campaign', 'SC02', 'collateral', 6000, true, 'Simulated: partner one-pager'),
  ('campaign', 'SC03', 'collateral', 8000, true, 'Simulated: LinkedIn creatives'),
  ('campaign', 'SC04', 'collateral', 5000, true, 'Simulated: interest form and landing page'),
  ('campaign', 'SC05', 'activation delivery', 22000, true, 'Simulated: creator content'),
  ('campaign', 'SC05', 'travel', 9000, true, 'Simulated: creator meetups'),
  ('campaign', 'SC06', 'collateral', 4000, true, 'Simulated: revival emails'),
  ('initiative', 'B1', 'travel', 25000, true, 'Simulated: alumni and faculty meetings'),
  ('initiative', 'B2', 'collateral', 3000, true, 'Simulated: MoU and invoice templates'),
  ('initiative', 'B4', 'activation delivery', 15000, true, 'Simulated: Gold activation delivery'),
  ('initiative', 'B4', 'collateral', 5000, true, 'Simulated: tier brochure'),
  ('initiative', 'B5', 'stall', 12000, true, 'Simulated: sampling stall'),
  ('initiative', 'B5', 'collateral', 4000, true, 'Simulated: F&B package deck');
  perform set_config('sgc.skip_log', 'off', true);
end $$;

create or replace function upsert_budget(p_scope text, p_scope_id text, p_budget_inr numeric) returns budgets
language plpgsql as $$
declare r budgets;
begin
  insert into budgets (scope, scope_id, budget_inr, simulated, note) values (p_scope, p_scope_id, p_budget_inr, false, 'Entered in app')
  on conflict (scope, scope_id) do update set budget_inr = excluded.budget_inr, simulated = false, note = 'Entered in app'
  returning * into r;
  return r;
end $$;

-- p_cost: {id?, scope, scope_id, category, amount_inr, note}; with id = update, without = insert.
create or replace function upsert_cost(p_cost jsonb) returns costs
language plpgsql as $$
declare r costs;
begin
  if nullif(p_cost->>'id','') is not null then
    update costs set category = coalesce(p_cost->>'category', category),
      amount_inr = coalesce((p_cost->>'amount_inr')::numeric, amount_inr),
      note = coalesce(p_cost->>'note', note), simulated = false
    where id = (p_cost->>'id')::bigint returning * into r;
    if r.id is null then raise exception 'Unknown cost %', p_cost->>'id'; end if;
  else
    insert into costs (scope, scope_id, category, amount_inr, simulated, note)
    values (p_cost->>'scope', p_cost->>'scope_id', p_cost->>'category', (p_cost->>'amount_inr')::numeric, false,
            coalesce(p_cost->>'note', 'Entered in app'))
    returning * into r;
  end if;
  return r;
end $$;

create or replace function delete_cost(p_id bigint) returns void language sql as $$ delete from costs where id = p_id $$;

-- ---------- campaigns: create / edit (definition table, edited in place; every change is in edit_log) ----------
create or replace function snapshot_campaigns() returns void language plpgsql as $$
begin
  delete from sponsor_campaigns_original where true;
  insert into sponsor_campaigns_original select * from sponsor_campaigns where not created_in_app;
end $$;

-- p: {sponsor_campaign_id?, campaign_name, channel, objective, audience, owner_id, planned_start (YYYY-MM-DD), planned_end}
create or replace function upsert_campaign(p jsonb) returns sponsor_campaigns
language plpgsql as $$
declare r sponsor_campaigns; v_name text; v_id text := nullif(p->>'sponsor_campaign_id','');
begin
  if p ? 'channel' and p->>'channel' not in ('email','linkedin','introduction','web_inbound') then
    raise exception 'channel must be email, linkedin, introduction or web_inbound';
  end if;
  if nullif(p->>'owner_id','') is not null then
    select owner_name into v_name from list_owners() where owner_id = p->>'owner_id';
    if v_name is null then raise exception 'Unknown owner %', p->>'owner_id'; end if;
  end if;
  if v_id is null then
    select 'SC' || lpad((coalesce(max(substring(sponsor_campaign_id from 3)::int), 0) + 1)::text, 2, '0') into v_id
    from sponsor_campaigns where sponsor_campaign_id ~ '^SC[0-9]+$';
    insert into sponsor_campaigns (campaign_name, channel, objective, audience, owner_name, planned_start_at, planned_end_at,
      created_at, sponsor_campaign_id, owner_id, created_in_app)
    values (coalesce(p->>'campaign_name', 'New campaign'), coalesce(p->>'channel', 'introduction'), p->>'objective', p->>'audience', v_name,
      (nullif(p->>'planned_start','') || ' 09:00:00+05:30')::timestamptz, (nullif(p->>'planned_end','') || ' 18:00:00+05:30')::timestamptz,
      now(), v_id, nullif(p->>'owner_id',''), true)
    returning * into r;
  else
    update sponsor_campaigns set
      campaign_name = coalesce(p->>'campaign_name', campaign_name),
      channel = coalesce(p->>'channel', channel),
      objective = case when p ? 'objective' then p->>'objective' else objective end,
      audience = case when p ? 'audience' then p->>'audience' else audience end,
      owner_id = case when p ? 'owner_id' then nullif(p->>'owner_id','') else owner_id end,
      owner_name = case when p ? 'owner_id' then v_name else owner_name end,
      planned_start_at = case when p ? 'planned_start' then (nullif(p->>'planned_start','') || ' 09:00:00+05:30')::timestamptz else planned_start_at end,
      planned_end_at = case when p ? 'planned_end' then (nullif(p->>'planned_end','') || ' 18:00:00+05:30')::timestamptz else planned_end_at end
    where sponsor_campaign_id = v_id returning * into r;
    if r.sponsor_campaign_id is null then raise exception 'Unknown campaign %', v_id; end if;
  end if;
  return r;
end $$;

create or replace function list_campaigns()
returns table (sponsor_campaign_id text, campaign_name text, channel text, kind text, objective text, audience text,
               owner_id text, owner_name text, planned_start date, planned_end date, created_in_app boolean)
language sql stable as $$
  select sponsor_campaign_id, campaign_name, channel, campaign_kind(channel), objective, audience, owner_id, owner_name,
         ist_date(planned_start_at), ist_date(planned_end_at), created_in_app
  from sponsor_campaigns order by sponsor_campaign_id
$$;

-- ---------- edit log ----------
create or replace function edit_actor() returns text language plpgsql stable as $$
declare h json;
begin
  begin h := nullif(current_setting('request.headers', true), '')::json; exception when others then h := null; end;
  return coalesce(h->>'x-sgc-actor', nullif(current_setting('sgc.actor', true), ''), 'system');
end $$;

create or replace function edit_as_of() returns date language plpgsql stable as $$
declare h json;
begin
  begin h := nullif(current_setting('request.headers', true), '')::json; exception when others then h := null; end;
  return nullif(coalesce(h->>'x-sgc-asof', current_setting('sgc.asof', true)), '')::date;
exception when others then return null;
end $$;

create or replace function log_edit() returns trigger language plpgsql as $$
declare pk text := TG_ARGV[0]; o jsonb; n jsonb; k text; prev text; v_actor text := edit_actor(); v_asof date := edit_as_of();
begin
  if current_setting('sgc.skip_log', true) = 'on' then return coalesce(new, old); end if;
  if TG_OP = 'INSERT' then
    n := to_jsonb(new);
    if TG_TABLE_NAME = 'opportunity_history' then
      if n->>'recorded_by' <> 'app' then return new; end if;
      select stage into prev from opportunity_history where opportunity_id = n->>'opportunity_id' and history_id <> n->>'history_id'
        order by effective_at desc, history_id desc limit 1;
      insert into edit_log (actor, action, entity, entity_id, field, old_value, new_value, as_of, note)
      values (v_actor, 'stage change', 'opportunity', n->>'opportunity_id', 'stage', prev, n->>'stage',
              coalesce(v_asof, ist_date((n->>'effective_at')::timestamptz)), 'new history row ' || (n->>'history_id') || ' (' || (n->>'opportunity_name') || ')');
    elsif TG_TABLE_NAME = 'brand_qualification' then
      if n->>'recorded_by' <> 'app' then return new; end if;
      select qualification_status into prev from brand_qualification where brand_id = n->>'brand_id' and history_id <> n->>'history_id'
        order by effective_at desc, history_id desc limit 1;
      insert into edit_log (actor, action, entity, entity_id, field, old_value, new_value, as_of, note)
      values (v_actor, 'qualification change', 'brand', n->>'brand_id', 'qualification_status', prev, n->>'qualification_status',
              coalesce(v_asof, ist_date((n->>'effective_at')::timestamptz)), 'new history row ' || (n->>'history_id') || ' (' || (n->>'brand_name') || ')');
    elsif TG_TABLE_NAME = 'sponsor_campaigns' and not coalesce((n->>'created_in_app')::boolean, false) then
      return new;
    else
      insert into edit_log (actor, action, entity, entity_id, field, old_value, new_value, as_of, note)
      values (v_actor, 'create', TG_TABLE_NAME, n->>pk, null, null,
              left(coalesce(n->>'title', n->>'campaign_name', n->>'category', '') || ' ' || (n - 'created_at')::text, 500), v_asof, null);
    end if;
    return new;
  elsif TG_OP = 'UPDATE' then
    o := to_jsonb(old); n := to_jsonb(new);
    for k in select jsonb_object_keys(n) loop
      if k in ('updated_at') then continue; end if;
      if (o->k) is distinct from (n->k) then
        insert into edit_log (actor, action, entity, entity_id, field, old_value, new_value, as_of)
        values (v_actor, 'update', TG_TABLE_NAME, n->>pk, k, o->>k, n->>k, v_asof);
      end if;
    end loop;
    return new;
  else
    o := to_jsonb(old);
    insert into edit_log (actor, action, entity, entity_id, field, old_value, new_value, as_of)
    values (v_actor, 'delete', TG_TABLE_NAME, o->>pk, null, left(o::text, 500), null, v_asof);
    return old;
  end if;
end $$;

create trigger log_tasks after insert or update or delete on tasks for each row execute function log_edit('id');
create trigger log_payments after insert or update or delete on payments for each row execute function log_edit('id');
create trigger log_assumptions after update on assumptions for each row execute function log_edit('key');
create trigger log_settings after update on settings for each row execute function log_edit('key');
create trigger log_thresholds after update on flag_thresholds for each row execute function log_edit('key');
create trigger log_initiatives after update on initiatives for each row execute function log_edit('id');
create trigger log_budgets after insert or update on budgets for each row execute function log_edit('scope_id');
create trigger log_costs after insert or update or delete on costs for each row execute function log_edit('id');
create trigger log_campaigns after insert or update on sponsor_campaigns for each row execute function log_edit('sponsor_campaign_id');
create trigger log_opp_history after insert on opportunity_history for each row execute function log_edit('history_id');
create trigger log_qualification after insert on brand_qualification for each row execute function log_edit('history_id');

create or replace function get_edit_log(p_limit int default 200)
returns table (id bigint, at timestamptz, actor text, action text, entity text, entity_id text, field text,
               old_value text, new_value text, as_of date, note text)
language sql stable as $$
  select id, at, actor, action, entity, entity_id, field, old_value, new_value, as_of, note
  from edit_log order by at desc, id desc limit p_limit
$$;

-- ---------- import log (what the last load did; feeds the Data checks page) ----------
create or replace function record_import(p_report jsonb, p_source text default 'data/Sponsor_Dataset.xlsx') returns void
language plpgsql as $$
begin
  delete from import_log where true;
  insert into import_log (table_name, sheet, rows_in_sheet, blank_rows_dropped, rows_with_id, duplicates_removed, rows_loaded, source_file)
  select r->>'table', r->>'sheet', (r->>'rows_in_sheet')::int, (r->>'blank_rows_dropped')::int, (r->>'rows_with_id')::int,
         (r->>'duplicates_removed')::int, (r->>'after_dedupe')::int, p_source
  from jsonb_array_elements(p_report) r;
  insert into edit_log (actor, action, entity, new_value, note)
  values (edit_actor(), 'dataset load', 'all source tables', p_source,
          (select sum((r->>'after_dedupe')::int) from jsonb_array_elements(p_report) r) || ' rows loaded after removing blank rows and duplicate IDs');
end $$;

create or replace function get_import_log()
returns table (table_name text, sheet text, rows_in_sheet int, blank_rows_dropped int, rows_with_id int,
               duplicates_removed int, rows_loaded int, source_file text, loaded_at timestamptz)
language sql stable as $$ select * from import_log order by table_name $$;

-- Empties every table so a new workbook can be loaded (used by the dataset upload). App tables included.
create or replace function clear_all_data() returns void language plpgsql as $$
begin
  perform skip_edit_log();
  delete from tasks where true; delete from payments where true; delete from costs where true; delete from budgets where true;
  delete from initiatives where true; delete from sponsor_activations where true; delete from opportunity_history where true;
  delete from partner_opportunities where true; delete from brand_qualification where true; delete from sponsor_interactions where true;
  delete from sponsor_contacts where true; delete from sponsor_campaigns_original where true; delete from sponsor_campaigns where true;
  delete from brands where true; delete from targets where true; delete from event where true;
  delete from field_guide where true; delete from read_me where true;
  perform set_config('sgc.skip_log', 'off', true);
end $$;

-- After the source tables are loaded: seed every app table.
create or replace function seed_app_data() returns int language plpgsql as $$
declare n int;
begin
  perform seed_settings();
  perform seed_assumptions();
  perform seed_flag_thresholds();
  perform seed_initiatives();
  perform seed_budgets_costs();
  perform snapshot_campaigns();
  n := seed_payments();
  return n;
end $$;

-- "Reset demo data": undo every app edit, keep the source dataset, keep the edit log (and log the reset itself).
create or replace function reset_demo_data() returns int language plpgsql as $$
declare n int; v_actor text := edit_actor(); v_asof date := edit_as_of();
begin
  perform skip_edit_log();
  delete from tasks where true;
  delete from opportunity_history where recorded_by = 'app';
  delete from brand_qualification where recorded_by = 'app';
  delete from costs where true; delete from budgets where true;
  delete from sponsor_campaigns where created_in_app;
  update sponsor_campaigns c set campaign_name = o.campaign_name, channel = o.channel, objective = o.objective,
    audience = o.audience, owner_name = o.owner_name, planned_start_at = o.planned_start_at, planned_end_at = o.planned_end_at,
    owner_id = o.owner_id
  from sponsor_campaigns_original o where o.sponsor_campaign_id = c.sponsor_campaign_id;
  n := seed_app_data();
  perform set_config('sgc.skip_log', 'off', true);
  insert into edit_log (actor, action, entity, note, as_of)
  values (v_actor, 'reset', 'all app data', 'Demo data reset: app edits, tasks and campaign changes removed; settings, assumptions, thresholds, initiatives, budgets and simulated payments re-seeded', v_asof);
  return n;
end $$;
