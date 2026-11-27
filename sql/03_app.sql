-- Sponsorship Growth Center: app functions (edits, tasks, payments seed, assumptions, 2026 plan, schema description)

-- ---------- assumptions ----------
create or replace function seed_assumptions() returns void language sql as $$
  delete from assumptions where true;  -- explicit WHERE: Supabase blocks unqualified DELETE over the API
  insert into assumptions (key, label, value, display, unit, source, note, sort_order) values
  ('warm_brands_base', 'Warm brands worked (base)', 44, '44', 'count', 'dataset',
     '2025 distinct brands touched by warm campaigns SC02, SC04, SC05', 10),
  ('warm_brands_stretch', 'Warm brands worked (stretch)', 59, '59', 'count', 'assumption',
     'Warm-intro engine adds ~15 brands (about 2 new warm brands per week over the season)', 11),
  ('qualified_rate', 'Warm brand -> qualified', 36.0/44, '36/44', 'ratio', 'dataset',
     '2025: 36 of 44 warm brands qualified', 20),
  ('q_to_opp_2025', 'Qualified -> opportunity (2025)', 25.0/36, '25/36', 'ratio', 'dataset',
     '2025: 25 opportunities from 36 warm qualified brands (12 warm qualified brands left idle)', 30),
  ('q_to_opp_plan', 'Qualified -> opportunity (plan)', 0.90, '0.90', 'ratio', 'assumption',
     'Plan: 7-day proposal SLA so almost every qualified brand gets an opportunity', 31),
  ('existing_opportunities', 'Opportunities worked the 2025 way', 25, '25', 'count', 'dataset',
     '2025 warm opportunities; the first 25 close at the existing rate, extra ones at the new rate', 35),
  ('close_rate_existing', 'Close rate, existing-style opportunities', 24.0/25, '24/25', 'ratio', 'dataset',
     '2025: 24 of 25 warm opportunities confirmed', 40),
  ('close_rate_new', 'Close rate, newly worked qualified brands', 0.50, '0.50', 'ratio', 'assumption',
     'Brands that were idle in 2025 are probably weaker; assume half close', 41),
  ('withdrawal_rate', 'Withdrawal rate (new deals only)', 1.0/25, '1/25', 'ratio', 'dataset',
     '2025: 1 of 25 confirmed deals later withdrew. Applied to NEW deals only (2025 standing deals are already net)', 50),
  ('cash_share', 'Cash share of deals', 20.0/24, '20/24', 'ratio', 'dataset',
     '2025: 20 of 24 standing confirmed deals were cash', 60),
  ('avg_cash_deal', 'Average cash deal (INR)', 100000, 'Rs 1,00,000', 'inr', 'dataset',
     '2025: Rs 20,00,000 across 20 cash deals', 70),
  ('upsell_share_stretch', 'Share of deals with activation bundle (stretch)', 0.25, '0.25', 'ratio', 'assumption',
     'Stretch: activation bundles sold on 25% of deals', 80),
  ('upsell_amount_stretch', 'Activation bundle add-on (INR, stretch)', 50000, 'Rs 50,000', 'inr', 'assumption',
     '2025 activated deals averaged more than non-activated ones; that is an association, not proof bundles cause bigger deals', 81),
  ('csr_extra_deals_stretch', 'Extra CSR / HR deals (stretch)', 3, '3', 'count', 'assumption',
     'Stretch: test a CSR/HR budget pool for 3 extra deals', 82),
  ('prefest_collection_base', 'Collected before the fest (base)', 0.70, '0.70', 'ratio', 'GHC experience',
     'Share of signed cash collected before the event', 90),
  ('prefest_collection_stretch', 'Collected before the fest (stretch)', 0.85, '0.85', 'ratio', 'assumption',
     'Stretch: advance-payment incentive raises pre-fest collection', 91);
$$;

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
    display = case when unit = 'inr' then 'Rs ' || p_value::text else p_value::text end,
    updated_at = now()
  where key = p_key returning * into r;
  if r.key is null then raise exception 'Unknown assumption %', p_key; end if;
  return r;
end $$;

-- ---------- 2026 plan (port of sponsor_model_2026.py run()) ----------
--   qual = warm_brands * qualified_rate
--   opps = qual * q_to_opp
--   existing = min(opps, existing_opportunities) * close_rate_existing
--   new = (max(opps - existing_opportunities, 0) * close_new + extra_deals) * (1 - withdrawal_rate)
--   deals = existing + new ; cash_deals = deals * cash_share
--   avg = avg_cash_deal + upsell_share * upsell_amount
--   signed_cash = cash_deals * avg ; collected = signed_cash * prefest_rate
create or replace function plan_2026()
returns table (step int, scenario text, warm_brands numeric, qualified numeric, opportunities numeric, deals numeric,
               cash_deals numeric, avg_cash_deal_inr numeric, signed_cash_inr numeric, prefest_rate numeric,
               collected_inr numeric, collected_lakh numeric, assumptions_used text)
language sql stable as $$
  with a as (select jsonb_object_agg(key, value) j from assumptions),
  v as (
    select (j->>'warm_brands_base')::numeric wb, (j->>'warm_brands_stretch')::numeric ws,
           (j->>'qualified_rate')::numeric qr, (j->>'q_to_opp_2025')::numeric q25, (j->>'q_to_opp_plan')::numeric qp,
           (j->>'existing_opportunities')::numeric ex, (j->>'close_rate_existing')::numeric ce, (j->>'close_rate_new')::numeric cn,
           (j->>'withdrawal_rate')::numeric wd, (j->>'cash_share')::numeric cs, (j->>'avg_cash_deal')::numeric ac,
           (j->>'upsell_share_stretch')::numeric us, (j->>'upsell_amount_stretch')::numeric ua,
           (j->>'csr_extra_deals_stretch')::numeric xd,
           (j->>'prefest_collection_base')::numeric pb, (j->>'prefest_collection_stretch')::numeric ps
    from a
  ),
  s(step, scenario, warm, q2o, closenew, extra, upshare, upamt, prefest, used) as (
    select 1, '2025 estimate', wb, q25, 0::numeric, 0::numeric, 0::numeric, 0::numeric, pb,
           'warm_brands_base, qualified_rate, q_to_opp_2025, close_rate_existing, cash_share, avg_cash_deal, prefest_collection_base' from v
    union all select 2, 'Base: 7-day proposal SLA', wb, qp, cn, 0, 0, 0, pb,
           '+ q_to_opp_plan, close_rate_new, withdrawal_rate' from v
    union all select 3, '+ warm intro engine', ws, qp, cn, 0, 0, 0, pb, '+ warm_brands_stretch' from v
    union all select 4, '+ CSR/HR pool test', ws, qp, cn, xd, 0, 0, pb, '+ csr_extra_deals_stretch' from v
    union all select 5, '+ activation bundles', ws, qp, cn, xd, us, ua, pb, '+ upsell_share_stretch, upsell_amount_stretch' from v
    union all select 6, 'Stretch (+ advance-payment incentive)', ws, qp, cn, xd, us, ua, ps, '+ prefest_collection_stretch' from v
  ),
  calc as (
    select s.*, v.*,
      s.warm * v.qr as qual,
      s.warm * v.qr * s.q2o as opps
    from s, v
  ),
  calc2 as (
    select c.*,
      least(c.opps, c.ex) * c.ce + (greatest(c.opps - c.ex, 0) * c.closenew + c.extra) * (1 - c.wd) as d
    from calc c
  )
  select step, scenario, round(warm, 2), round(qual, 2), round(opps, 2), round(d, 2), round(d * cs, 2),
         round(ac + upshare * upamt, 2), round(d * cs * (ac + upshare * upamt), 2), prefest,
         round(d * cs * (ac + upshare * upamt) * prefest, 2),
         round(d * cs * (ac + upshare * upamt) * prefest / 100000, 1),
         used
  from calc2 order by step
$$;

-- ---------- payments (SIMULATED) ----------
-- Rule: one invoice per confirmed cash opportunity (latest stage partner_confirmed as of the data end date);
-- invoice_amount = confirmed_value_inr; invoice_date = first confirmation date (IST); due_date = invoice_date + 21 days;
-- received (full amount, at 12:00 IST on the due date) only if the deal was confirmed 30+ days before the event start; else unpaid.
create or replace function seed_payments() returns int language plpgsql as $$
declare n int;
begin
  delete from payments where true;
  insert into payments (opportunity_id, invoice_amount_inr, invoice_date, due_date, received_amount_inr, received_at, note)
  select o.opportunity_id, o.confirmed_value_inr, ist_date(o.first_confirmed_at), ist_date(o.first_confirmed_at) + 21,
         case when o.first_confirmed_at <= event_start() - interval '30 days' then o.confirmed_value_inr end,
         case when o.first_confirmed_at <= event_start() - interval '30 days'
              then ((ist_date(o.first_confirmed_at) + 21)::text || ' 12:00:00+05:30')::timestamptz end,
         case when o.first_confirmed_at <= event_start() - interval '30 days'
              then 'SIMULATED: confirmed 30+ days before the event, assumed paid on the due date'
              else 'SIMULATED: confirmed within 30 days of the event, assumed unpaid before the event' end
  from opportunities_asof(default_as_of()) o
  where o.stage = 'partner_confirmed' and o.support_type = 'cash';
  get diagnostics n = row_count;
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
    insert into payments (opportunity_id, invoice_amount_inr, invoice_date, due_date, note)
    values (p_opportunity_id, v_confirmed, ist_date(eff), ist_date(eff) + 21,
            'SIMULATED: auto-created when the stage was set to partner_confirmed in the app');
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
-- p_tasks: JSON array of {title, description, owner_id, related_opportunity_id, related_brand_id, related_campaign_id, due_date}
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
        related_campaign_id, due_date, status, created_by)
      values (t->>'title', t->>'description', t->>'owner_id', coalesce(v_name, t->>'owner_name'),
        nullif(t->>'related_opportunity_id',''), nullif(t->>'related_brand_id',''), nullif(t->>'related_campaign_id',''),
        nullif(t->>'due_date','')::date, coalesce(t->>'status','todo'), p_created_by)
      returning *;
  end loop;
end $$;

-- Overdue is judged against the as-of date (the app replays CampusFest 2025 history; default 20 Apr 2025).
create or replace function list_tasks(p_owner_id text default null, p_status text default null,
  p_due_before date default null, p_open_only boolean default false, as_of date default null)
returns table (id bigint, title text, description text, owner_id text, owner_name text, related_opportunity_id text,
               related_brand_id text, related_campaign_id text, due_date date, status text, created_by text,
               created_at timestamptz, is_overdue boolean)
language sql stable as $$
  select t.id, t.title, t.description, t.owner_id, t.owner_name, t.related_opportunity_id, t.related_brand_id,
         t.related_campaign_id, t.due_date, t.status, t.created_by, t.created_at,
         t.status <> 'done' and t.due_date < coalesce(as_of, default_as_of())
  from tasks t
  where (p_owner_id is null or t.owner_id = p_owner_id)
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
  left join opportunities_asof(greatest(coalesce(as_of, default_as_of()), default_as_of())) o on o.opportunity_id = p.opportunity_id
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
    status = case when p_patch ? 'status' then p_patch->>'status' else status end
  where id = p_id returning * into r;
  if r.id is null then raise exception 'Unknown task %', p_id; end if;
  return r;
end $$;
