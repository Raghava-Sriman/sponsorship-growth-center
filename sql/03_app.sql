-- Sponsorship Growth Center: app functions (settings, assumptions, 2026 plan v5, payments, edits, tasks, campaigns, log)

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
  ('review_after', 'Review mode after', null, '2025-04-13', 'Event end date. Later dates show results only, no recommendations', 40),
  ('cash_target_inr', 'Cash target before the fest (Rs) [A]', 2830000, null, 'Default: the 2026 Stretch Rs 28.3L (deck). Edit it on the Collections page; what-ifs on the target never save', 60),
  ('pay_on_time_prob', 'Payment scenario [A]: share of invoices paid on time', 1, null, 'Default 1.0 = the 2025 replay (paid on the due date). The 2026 what-if uses 0.97 [A]; change it on the Collections page and Save as default', 50),
  ('pay_late_share', 'Payment scenario [A]: share paid late', 0, null, 'Late payers miss the event in the forecast (conservative)', 51),
  ('pay_late_delay_days', 'Payment scenario [A]: average delay of late payers (days)', 7, null, 'Shown for planning; late payments count after the event', 52),
  ('pay_partial_share', 'Payment scenario [A]: share paid in part', 0, null, 'A part payer pays the fraction below before the event', 53),
  ('pay_partial_fraction', 'Payment scenario [A]: fraction a part payer pays', 0.5, null, 'Used with the partial share', 54),
  ('pay_nonpay_share', 'Payment scenario [A]: share never paid', 0, null, 'Never paid: no cash in the forecast', 55);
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

-- ---------- assumptions (2026 model v5) ----------
create or replace function seed_assumptions() returns void language plpgsql as $$
begin
  perform skip_edit_log();
  delete from assumptions where true;
  insert into assumptions (key, label, value, display, unit, source, note, sort_order) values
  ('warm_brands_base', 'Warm brands worked (2025)', 44, '44', 'count', 'dataset',
     '2025 distinct brands touched by warm campaigns SC02, SC04, SC05', 10),
  ('warm_brands_stretch', 'Warm brands worked (warm-intro engine)', 59, '59', 'count', 'assumption',
     '+15 warm brands: renewals of the 24 2025 sponsors x 2 intro asks x 30% success = about 15 (14.4)', 11),
  ('inbound_brands_stretch', 'Inbound brands (inbound data room)', 8, '8', 'count', 'assumption',
     'Bet 5: the inbound data room brings ~8 extra inbound brands', 12),
  ('positive_reply_rate', 'Prospect -> conversation (positive reply)', 39.0/44, '39/44', 'ratio', 'dataset', '2025: 39 of 44 warm brands replied positively (89%); deck slide 1 "conversations"', 19),
  ('qualified_rate', 'Warm brand -> qualified', 36.0/44, '36/44', 'ratio', 'dataset', '2025: 36 of 44 warm brands qualified', 20),
  ('on_time_payment_rate', 'Matured invoices paid on time', 0.97, '0.97', 'ratio', 'assumption', 'Payment terms bet: share of invoices paid by their due date once due (2025 has no payment records)', 103),
  ('inbound_qualify_rate', 'Inbound form brand -> qualified', 13.0/17, '13/17', 'ratio', 'dataset',
     '2025: 13 of 17 Partner Interest Form (SC04) brands qualified', 21),
  ('q_to_opp_2025', 'Qualified -> opportunity (2025)', 25.0/36, '25/36', 'ratio', 'dataset',
     '2025: 25 opportunities from 36 warm qualified brands (12 left idle)', 30),
  ('q_to_opp_plan', 'Qualified -> opportunity (7-day rule)', 0.90, '0.90', 'ratio', 'assumption',
     '7-day rule: an opportunity and proposal for 90% of qualified brands', 31),
  ('existing_opportunities', 'Opportunities worked the 2025 way', 25, '25', 'count', 'dataset',
     'In the stretch the first 25 opportunities close at the repeat-type rate; extra ones at the new-brand rate', 35),
  ('close_rate_existing', 'Repeat-type close rate (renewal-rate assumption)', 24.0/25, '24/25', 'ratio', 'dataset',
     '2025: 24 of 25 warm opportunities confirmed. The STRETCH assumes this repeats for the first 25 opportunities (renewals and repeat-type warm deals) and depends on it', 40),
  ('close_rate_new', 'New opportunity close rate (stretch model and forecast)', 0.50, '0.50', 'ratio', 'assumption',
     'Brands left idle in 2025 are probably weaker; assume half close. Also used by the forecast for every opportunity opened in the app (rebalancing, Open opportunity, New deal)', 41),
  ('close_rate_low', 'Close rate, Low scenario (all opportunities)', 0.40, '0.40', 'ratio', 'assumption',
     'Low case: every opportunity closes at 40%', 42),
  ('close_rate_base', 'Close rate, Base scenario (all opportunities)', 0.60, '0.60', 'ratio', 'assumption',
     'Base case: every opportunity closes at 60%, well under the 2025 warm 96%', 43),
  ('withdrawal_rate', 'Withdrawal rate', 1.0/25, '1/25', 'ratio', 'dataset',
     '2025: 1 of 25 confirmed deals withdrew (Cobalt Learning). Applied to new deals, or to all deals when one close rate is used', 50),
  ('cash_share', 'Cash share of deals', 20.0/24, '20/24', 'ratio', 'dataset', '2025: 20 of 24 standing deals were cash', 60),
  ('avg_cash_deal', 'Average cash deal (INR)', 100000, '₹1,00,000', 'inr', 'dataset', '2025: ₹20,00,000 across 20 cash deals', 70),
  ('addon_attach_rate', 'Outcome add-ons: share of deals that buy one', 0.25, '0.25', 'ratio', 'assumption',
     'Bet 4: a quarter of deals add a +₹50,000 add-on tied to a sponsor goal', 90),
  ('addon_price', 'Outcome add-on price (INR)', 50000, '₹50,000', 'inr', 'assumption',
     'Average deal becomes ₹1,12,500 with add-ons (gross)', 91),
  ('addon_delivery_cost', 'Outcome add-on delivery cost each (INR)', 10000, '₹10,000', 'inr', 'assumption',
     'Charged against add-on revenue, not the acquisition budget', 92),
  ('fnb_engaged_brands', 'Engaged F&B brands (F&B package, not chosen)', 16, '16', 'count', 'dataset',
     'Food and beverage brands whose latest status is engaged', 95),
  ('fnb_qualify_rate', 'F&B package (not chosen): engaged brands that qualify', 0.25, '0.25', 'ratio', 'assumption',
     'F&B package converts 4 of the 16 engaged F&B brands; used only to score the option that was not chosen', 96),
  ('prefest_collection_low', 'Collected before the fest (Low)', 0.60, '0.60', 'ratio', 'assumption',
     'Low case: 60% of signed cash arrives before the fest', 99),
  ('prefest_collection_base', 'Collected before the fest (2025 and Base)', 0.70, '0.70', 'ratio', 'GHC experience',
     'Previous fest sponsorships saw 70%; 21-day terms on 2025 signing dates give 71% (dataset backtest)', 100),
  ('prefest_collection_stretch', 'Collected before the fest (Stretch: payment terms)', 0.85, '0.85', 'ratio', 'assumption',
     'Payment terms (net-14, sign by T-35, bonus for upfront payment) raise pre-fest collection', 101),
  ('hours_per_signed', 'Hours per signed deal', 15.5, '15.5 h', 'hours', 'GHC experience',
     '1 h first meeting + 3 meetings x 2.5 h + 3 follow-ups x 2 h + 1 h MoU (the 1 h meeting length is an assumption)', 110),
  ('hours_per_lost', 'Hours per lost opportunity', 7.5, '7.5 h', 'hours', 'GHC experience', '1 h + 3 follow-ups x 2 h + 0.5 h close-out', 111),
  ('hours_per_warm_brand', 'Hours per warm brand worked (base pipeline)', 1, '1 h', 'hours', 'assumption', 'First contact and qualification call', 112),
  ('team_people', 'Sponsorship team size', 10, '10', 'count', 'assumption',
     '3 account owners, 4 on warm intros, 1 on inbound and add-ons, 1 on contracts, 1 head', 120),
  ('team_hours_per_week', 'Hours per person per week', 10, '10 h', 'hours', 'assumption', 'Student team, part time', 121),
  ('handoff_hours', 'Hours per handoff (a qualified brand waiting for a deal)', 1, '1 h', 'hours', 'assumption', 'Team view: waiting handoffs x this = hours; the label turns to near capacity at 80% of the weekly hours and over capacity above them', 123),
  ('plan_weeks', 'Weeks of selling before the fest', 12, '12', 'count', 'assumption', '12 weeks = 1,200 h; at 8 weeks (800 h) the 818 h plan is over capacity', 122),
  ('inventory_slots', 'Sponsor inventory (slots)', 40, '40', 'count', 'assumption',
     '1 Title, 8 Gold, 31 Partner/Associate slots incl. stalls and stage branding', 130),
  ('payment_terms_2026_days', '2026 payment terms (days)', 14, 'net-14', 'days', 'assumption',
     '2026 default. The 2025 history (simulated payments) uses 21 days', 140),
  ('sign_by_days_before', '2026 sign-by date (days before the event)', 35, 'T-35', 'days', 'assumption',
     'Sign by T-35 + net-14 = due by T-21, two weeks before the T-7 cash check', 141),
  ('acquisition_budget', 'Acquisition budget (INR)', 15000, '₹15,000', 'inr', 'assumption',
     'Warm intros ₹10,000 (travel) + inbound data room ₹5,000. Add-on delivery is charged to add-on revenue', 150);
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

create or replace function assumption_num(p_key text, p_default numeric) returns numeric
language sql stable as $$ select coalesce((select value from assumptions where key = p_key), p_default) $$;

-- ---------- 2026 plan: exact port of sponsor_model_v5.py ----------
-- run(warm, inb, q2o, close, c_old, c_new, addon, pf, cap):
--   extra  = (warm - 44) x QR + inb x INB_Q (+ F&B engaged x F&B qualify rate, only to score the F&B option)
--   opps   = 25 + extra x q2o                    when q2o is the 2025 rate
--          = (36 + extra) x q2o                  otherwise (36 = 44 x QR)
--   deals  = opps x close x (1 - WD)             when one close rate is given (Low, Base)
--          = old x c_old + (opps - old) x c_new x (1 - WD), old = min(opps, 25)   (2025, Stretch)
--   deals  = min(deals, cap)                     when an inventory cap is given
--   avg    = avg cash deal + (attach x add-on price when add-ons are on)
--   signed = deals x cash share x avg ; cash = signed x pre-fest rate
-- Every input comes from the assumptions table; p_overrides changes any of them for one call without saving.
create or replace function plan_inputs(p_overrides jsonb default '{}'::jsonb) returns jsonb
language sql stable as $$
  select coalesce((select jsonb_object_agg(key, value) from assumptions), '{}'::jsonb) || coalesce(p_overrides, '{}'::jsonb)
$$;

create or replace function plan_run(j jsonb, p_warm numeric, p_inb numeric, p_fnb numeric, p_plan_rate boolean, p_addon boolean, p_pf numeric,
                                    p_close numeric default null, p_cap numeric default null)
returns table (qualified numeric, opportunities numeric, new_opps numeric, deals numeric, cash_deals numeric,
               avg_deal numeric, signed numeric, cash numeric)
language sql immutable as $$
  with v as (
    select (j->>'warm_brands_base')::numeric wb, (j->>'qualified_rate')::numeric qr, (j->>'inbound_qualify_rate')::numeric iq,
           (j->>'fnb_qualify_rate')::numeric fr, (j->>'q_to_opp_2025')::numeric q25, (j->>'q_to_opp_plan')::numeric qp,
           (j->>'existing_opportunities')::numeric ex, (j->>'close_rate_existing')::numeric ce, (j->>'close_rate_new')::numeric cn,
           (j->>'withdrawal_rate')::numeric wd, (j->>'cash_share')::numeric cs, (j->>'avg_cash_deal')::numeric ac,
           (j->>'addon_attach_rate')::numeric aa, (j->>'addon_price')::numeric ap
  ),
  x as (select v.*, (p_warm - wb) * qr + p_inb * iq + p_fnb * fr extra from v),
  o as (select x.*, case when p_plan_rate then (wb * qr + extra) * qp else ex + extra * q25 end opps from x),
  d0 as (
    select o.*,
           case when p_close is not null then opps * p_close * (1 - wd)
                else least(opps, ex) * ce + (opps - least(opps, ex)) * cn * (1 - wd) end dl0,
           ac + case when p_addon then aa * ap else 0 end avg_d
    from o
  ),
  d as (select d0.*, case when p_cap is not null then least(dl0, p_cap) else dl0 end dl from d0)
  select wb * qr + extra, opps, opps - least(opps, ex), dl, dl * cs, avg_d, dl * cs * avg_d, dl * cs * avg_d * p_pf from d
$$;

-- Hours for new opportunities (hrs()): fixed + touch + won x hours per signed deal + lost x hours per lost opportunity,
-- where won = new x close_rate_new x (1 - withdrawal).
create or replace function plan_hours(j jsonb, p_new numeric, p_fixed numeric, p_touch numeric) returns numeric
language sql immutable as $$
  select p_fixed + p_touch
         + p_new * (j->>'close_rate_new')::numeric * (1 - (j->>'withdrawal_rate')::numeric) * (j->>'hours_per_signed')::numeric
         + (p_new - p_new * (j->>'close_rate_new')::numeric * (1 - (j->>'withdrawal_rate')::numeric)) * (j->>'hours_per_lost')::numeric
$$;

-- The four scenarios (v5 SC plus 2025). Expected cash before the fest, signed cash in brackets:
-- 2025 14.0 (20.0, modelled: no payment data), Low 6.2 (10.4), Base 16.4 (23.5), Stretch 28.3 (33.3).
create or replace function plan_scenarios(p_overrides jsonb default '{}'::jsonb)
returns table (scenario text, label text, warm_brands numeric, inbound_brands numeric, qualified numeric, opportunities numeric,
               deals numeric, cash_deals numeric, avg_cash_deal_inr numeric, signed_cash_inr numeric, signed_cash_lakh numeric,
               prefest_rate numeric, collected_inr numeric, collected_lakh numeric, close_rule text, proposal_to_sign numeric, note text, sort int,
               prospects numeric, conversations numeric)
language sql stable as $$
  with a as (select plan_inputs(p_overrides) j),
  v as (select j, (j->>'positive_reply_rate')::numeric prr, (j->>'warm_brands_base')::numeric wb, (j->>'warm_brands_stretch')::numeric ws, (j->>'inbound_brands_stretch')::numeric ib,
               (j->>'prefest_collection_low')::numeric pl, (j->>'prefest_collection_base')::numeric pb, (j->>'prefest_collection_stretch')::numeric ps,
               (j->>'close_rate_low')::numeric cl, (j->>'close_rate_base')::numeric cb, (j->>'close_rate_existing')::numeric ce,
               (j->>'close_rate_new')::numeric cn from a),
  s(sort, scenario, label, warm, inb, plan_rate, addon, pf, cls, rule, note) as (
    select 1, '2025', '2025 (modelled, no payment data)', wb, 0::numeric, false, false, pb, null::numeric,
           'repeat-type ' || round(ce * 100) || '%, ' || round(pb * 100) || '% collected', 'The 2025 funnel run through the model; 2025 has no payment records' from v
    union all select 2, 'Low', 'Low', wb, 0, true, false, pl, cl,
           round(cl * 100) || '% close, ' || round(pl * 100) || '% collected', '7-day rule only; every opportunity closes at the Low rate' from v
    union all select 3, 'Base', 'Base', ws, ib, true, false, pb, cb,
           round(cb * 100) || '% close, ' || round(pb * 100) || '% collected', 'Warm-intro engine and inbound data room; every opportunity closes at the Base rate' from v
    union all select 4, 'Stretch', 'Stretch', ws, ib, true, true, ps, null,
           '2025 rates repeat (' || round(ce * 100) || '% repeat-type / ' || round(cn * 100) || '% new), ' || round(ps * 100) || '% collected, add-ons',
           'Depends on the renewal-rate assumption: the first 25 opportunities close at the 2025 repeat-type rate' from v
  ),
  r as (select s.*, p.* from s, v, lateral plan_run(v.j, s.warm, s.inb, 0, s.plan_rate, s.addon, s.pf, s.cls) p)
  select scenario, label, round(warm, 2), round(inb, 2), round(qualified, 2), round(opportunities, 2), round(deals, 2), round(cash_deals, 2),
         round(avg_deal, 2), round(signed, 2), round(signed / 100000, 1), pf, round(cash, 2), round(cash / 100000, 1), rule,
         round(deals / nullif(opportunities, 0), 4), note, sort,
         round(warm + inb, 2), round((warm + inb) * coalesce((select prr from v), 39.0 / 44), 2)
  from r order by sort
$$;

-- Stacked contributions (v5 order): 2025 -> +7-day -> +warm intros -> +inbound -> +add-ons -> +payment terms (= Stretch).
create or replace function plan_2026(p_overrides jsonb default '{}'::jsonb)
returns table (step int, scenario text, warm_brands numeric, inbound_brands numeric, qualified numeric, opportunities numeric, deals numeric,
               cash_deals numeric, avg_cash_deal_inr numeric, signed_cash_inr numeric, signed_cash_lakh numeric,
               prefest_rate numeric, collected_inr numeric, collected_lakh numeric, contribution_lakh numeric,
               close_rate_used numeric, assumptions_used text)
language sql stable as $$
  with a as (select plan_inputs(p_overrides) j),
  v as (select j, (j->>'warm_brands_base')::numeric wb, (j->>'warm_brands_stretch')::numeric ws, (j->>'inbound_brands_stretch')::numeric ib,
               (j->>'prefest_collection_base')::numeric pb, (j->>'prefest_collection_stretch')::numeric ps,
               (j->>'close_rate_existing')::numeric ce from a),
  s(step, scenario, warm, inb, plan_rate, addon, pf, used) as (
    select 1, '2025 (modelled, no payment data)', wb, 0::numeric, false, false, pb,
           'warm_brands_base, qualified_rate, q_to_opp_2025, close_rate_existing, cash_share, avg_cash_deal, prefest_collection_base' from v
    union all select 2, '+ 7-day rule', wb, 0, true, false, pb, '+ q_to_opp_plan, close_rate_new, withdrawal_rate' from v
    union all select 3, '+ warm-intro engine', ws, 0, true, false, pb, '+ warm_brands_stretch' from v
    union all select 4, '+ inbound data room', ws, ib, true, false, pb, '+ inbound_brands_stretch, inbound_qualify_rate' from v
    union all select 5, '+ outcome add-ons', ws, ib, true, true, pb, '+ addon_attach_rate, addon_price' from v
    union all select 6, 'Stretch: + payment terms', ws, ib, true, true, ps, '+ prefest_collection_stretch' from v
  ),
  r as (select s.*, v.ce, p.* from s, v, lateral plan_run(v.j, s.warm, s.inb, 0, s.plan_rate, s.addon, s.pf) p)
  select step, scenario, round(warm, 2), round(inb, 2), round(qualified, 2), round(opportunities, 2), round(deals, 2), round(cash_deals, 2),
         round(avg_deal, 2), round(signed, 2), round(signed / 100000, 1), pf, round(cash, 2), round(cash / 100000, 1),
         round((cash - lag(cash) over (order by step)) / 100000, 1), round(ce, 4), used
  from r order by step
$$;

-- Standalone value of each bet (each alone vs the base pipeline with the 7-day rule; the 7-day rule vs 2025), hours, confidence, score.
-- Score = standalone ₹ lakh (1 decimal, as shown) x confidence: high 1.0, medium 0.7, low-medium 0.5, low 0.4.
-- Hours (GHC effort model): warm engine 2 h ask + 1 h touch per extra warm brand + deal work; payment terms 30 h; add-ons 25 h;
-- inbound data room 15 h build + 1 h per inbound brand + deal work; F&B 8 h + 1 h per engaged F&B brand + deal work.
-- Budgets [A]: acquisition ₹15,000 = warm intros ₹10,000 + inbound ₹5,000. Add-on delivery is charged to add-on revenue.
create or replace function plan_bets(p_overrides jsonb default '{}'::jsonb)
returns table (id text, name text, chosen boolean, adds_inr numeric, adds_lakh numeric, hours numeric, confidence numeric, confidence_label text,
               score numeric, budget_inr numeric, budget_source text, raised_per_rupee numeric, compared_with text, sort int)
language sql stable as $$
  with a as (select plan_inputs(p_overrides) j),
  v as (select j, (j->>'warm_brands_base')::numeric wb, (j->>'warm_brands_stretch')::numeric ws, (j->>'inbound_brands_stretch')::numeric ib,
               (j->>'fnb_engaged_brands')::numeric fe, (j->>'prefest_collection_base')::numeric pb,
               (j->>'prefest_collection_stretch')::numeric ps from a),
  y25 as (select p.* from v, lateral plan_run(v.j, v.wb, 0, 0, false, false, v.pb) p),
  base as (select p.* from v, lateral plan_run(v.j, v.wb, 0, 0, true, false, v.pb) p),
  b(id, name, chosen, sort, warm, inb, fnb, addon, pf, conf, conf_label, fixed, touch, flat_hours, vs, budget_default) as (
    select 'B1', 'Payment terms', true, 1, wb, 0::numeric, 0::numeric, false, ps, 0.7, 'medium', 0::numeric, 0::numeric, 30::numeric, 'base', 0::numeric from v
    union all select 'B2', '7-day rule', true, 2, wb, 0, 0, false, pb, 1.0, 'high', 0, 0, null, '2025', 0 from v
    union all select 'B3', 'Warm-intro engine', true, 3, ws, 0, 0, false, pb, 1.0, 'high', (ws - wb) * 2, (ws - wb), null, 'base', 10000 from v
    union all select 'B4', 'Outcome add-ons', true, 4, wb, 0, 0, true, pb, 0.4, 'low', 0, 0, 25, 'base', 0 from v
    union all select 'B5', 'Inbound data room', true, 5, wb, ib, 0, false, pb, 0.5, 'low-medium', 15, ib, null, 'base', 5000 from v
    union all select 'X1', 'F&B package (not chosen)', false, 6, wb, 0, fe, false, pb, 0.4, 'low', 8, fe, null, 'base', 20000 from v
  ),
  r as (
    select b.*, p.cash, p.new_opps,
           case when b.vs = '2025' then (select cash from y25) else (select cash from base) end ref_cash,
           case when b.vs = '2025' then (select new_opps from y25) else (select new_opps from base) end ref_new
    from b, v, lateral plan_run(v.j, b.warm, b.inb, b.fnb, true, b.addon, b.pf) p
  ),
  h as (
    select r.*, coalesce(r.flat_hours, plan_hours((select j from a), r.new_opps - r.ref_new, r.fixed, r.touch)) hh,
           (select bu.budget_inr from budgets bu where bu.scope = 'initiative' and bu.scope_id = r.id) budget_saved,
           (select bu.source from budgets bu where bu.scope = 'initiative' and bu.scope_id = r.id) budget_src
    from r
  )
  select id, name, chosen, round(cash - ref_cash, 2), round((cash - ref_cash) / 100000, 1), round(hh, 1), conf, conf_label,
         round(round((cash - ref_cash) / 100000, 1) * conf, 2), coalesce(budget_saved, budget_default),
         coalesce(budget_src, 'assumption'),
         round((cash - ref_cash) / nullif(coalesce(budget_saved, budget_default), 0), 1),
         case vs when '2025' then '2025 estimate' else 'base pipeline with the 7-day rule' end, sort
  from h order by sort
$$;

-- Team hours vs capacity and the ceiling (v5):
--   base pipeline = warm brands x 1 h + 24 signed x hours per signed + 1 lost x hours per lost (2025 counts) = 424 h
--   bets = the chosen bets' hours = 394 h ; capacity = weeks x people x hours per week (12 x 10 x 10 = 1,200 h)
--   hours ceiling     = Stretch with spare hours spent on extra warm brands (92 brands -> ₹37.7L)
--   inventory ceiling = Stretch with unlimited warm brands (200) and deals capped at the slots (40 -> ₹31.9L)
--   ceiling = min(inventory, hours)
create or replace function plan_capacity(p_weeks numeric default null, p_overrides jsonb default '{}'::jsonb)
returns table (base_hours numeric, bet_hours numeric, plan_hours numeric, weeks numeric, people numeric, hours_per_week numeric,
               capacity_hours numeric, spare_hours numeric, over_capacity boolean, status text,
               hours_per_extra_warm_brand numeric, ceiling_warm_brands numeric, ceiling_cash_lakh numeric,
               inventory_slots numeric, inventory_ceiling_lakh numeric, ceiling_lakh numeric, binding text)
language sql stable as $$
  with a as (select plan_inputs(p_overrides) j),
  v as (
    select j, (j->>'warm_brands_base')::numeric wb, (j->>'warm_brands_stretch')::numeric ws, (j->>'inbound_brands_stretch')::numeric ib,
           (j->>'prefest_collection_stretch')::numeric ps, (j->>'hours_per_signed')::numeric hs, (j->>'hours_per_lost')::numeric hl,
           (j->>'hours_per_warm_brand')::numeric hw, (j->>'qualified_rate')::numeric qr, (j->>'q_to_opp_plan')::numeric qp,
           (j->>'close_rate_new')::numeric cn, (j->>'inventory_slots')::numeric slots,
           coalesce(p_weeks, (j->>'plan_weeks')::numeric) wk, (j->>'team_people')::numeric pp, (j->>'team_hours_per_week')::numeric hpw
    from a
  ),
  t as (
    select v.*, wb * hw + 24 * hs + 1 * hl bh,
           (select sum(round(hours)) from plan_bets(p_overrides) where chosen) bt,
           2 + 1 + qr * qp * (cn * hs + (1 - cn) * hl) per_extra
    from v
  ),
  c as (select t.*, wk * pp * hpw cap, wk * pp * hpw - (bh + bt) spare from t),
  e as (
    select c.*,
           round((select p.cash from plan_run(c.j, c.ws + c.spare / c.per_extra, c.ib, 0, true, true, c.ps) p) / 100000, 1) hc,
           round((select p.cash from plan_run(c.j, 200, c.ib, 0, true, true, c.ps, null, c.slots) p) / 100000, 1) ic
    from c
  )
  select round(bh, 1), round(bt, 1), round(bh + bt, 1), wk, pp, hpw, cap, round(spare, 1), spare < 0,
         case when spare < 0 then 'over capacity' else 'within capacity' end,
         round(per_extra, 2), round(ws + spare / per_extra, 1), hc, slots, ic,
         case when spare < 0 then null else least(ic, hc) end,
         case when spare < 0 then 'hours (over capacity)' when ic <= hc then 'inventory' else 'hours' end
  from e
$$;

-- ---------- 2026 tiers, inventory and category exclusivity ----------
create or replace function seed_tiers() returns void language plpgsql as $$
begin
  perform skip_edit_log();
  delete from opportunity_tiers where true;
  delete from tiers where true;
  insert into tiers (tier, price_inr, slot_pool, pool_slots, exclusive, note, sort_order) values
  ('Associate', 60000, 'Partner/Associate', 31, false, 'Logo, stall slot, social mention', 1),
  ('Partner', 95000, 'Partner/Associate', 31, false, 'Associate + stage mention and student-lead sharing', 2),
  ('Gold', 150000, 'Gold', 8, true, 'Category exclusivity: one Gold or Title sponsor per industry', 3),
  ('Title', 250000, 'Title', 1, true, 'One slot. Category exclusivity', 4);
  perform set_config('sgc.skip_log', 'off', true);
end $$;

-- Slots used = tiers assigned to opportunities that are not lost or withdrawn on the date.
create or replace function get_tier_inventory(as_of date default null)
returns table (tier text, price_inr numeric, slot_pool text, pool_slots int, pool_used int, pool_left int, exclusive boolean,
               assigned int, industries text, note text, total_slots numeric, total_used int)
language sql stable as $$
  with o as (select * from opportunities_asof(coalesce(as_of, data_end_date()))),
  a as (select t.tier, t.opportunity_id, o.industry from opportunity_tiers t join o using (opportunity_id) where o.stage not in ('lost','withdrawn')),
  p as (select ti.slot_pool, count(a.opportunity_id)::int used from tiers ti left join a on a.tier = ti.tier group by ti.slot_pool)
  select ti.tier, ti.price_inr, ti.slot_pool, ti.pool_slots, p.used, ti.pool_slots - p.used, ti.exclusive,
         (select count(*) from a where a.tier = ti.tier)::int,
         (select string_agg(distinct a.industry, ', ') from a where a.tier = ti.tier), ti.note,
         assumption_num('inventory_slots', 40), (select count(*) from a)::int
  from tiers ti join p on p.slot_pool = ti.slot_pool order by ti.sort_order
$$;

-- Assign a 2026 tier (or clear it with p_tier = null). Refuses a full slot pool, a full inventory, and a second
-- Gold/Title sponsor from the same industry (category exclusivity).
create or replace function assign_tier(p_opportunity_id text, p_tier text, p_addon boolean default false, p_as_of date default null)
returns opportunity_tiers language plpgsql as $$
declare r opportunity_tiers; v_ind text; v_pool text; v_slots int; v_used int; v_excl boolean; v_clash text; v_all int;
        d date := coalesce(p_as_of, data_end_date());
begin
  if p_tier is null or p_tier = '' then
    delete from opportunity_tiers where opportunity_id = p_opportunity_id returning * into r;
    return r;
  end if;
  select slot_pool, pool_slots, exclusive into v_pool, v_slots, v_excl from tiers where tier = p_tier;
  if v_pool is null then raise exception 'Unknown tier %', p_tier; end if;
  select b.industry into v_ind from partner_opportunities o join brands b using (brand_id) where o.opportunity_id = p_opportunity_id;
  if not found then raise exception 'Unknown opportunity %', p_opportunity_id; end if;
  select count(*) into v_used from opportunity_tiers t join tiers ti using (tier) join opportunities_asof(d) o using (opportunity_id)
   where ti.slot_pool = v_pool and t.opportunity_id <> p_opportunity_id and o.stage not in ('lost','withdrawn');
  if v_used >= v_slots then raise exception '% slots are full (% of %)', v_pool, v_used, v_slots; end if;
  select count(*) into v_all from opportunity_tiers t join opportunities_asof(d) o using (opportunity_id)
   where t.opportunity_id <> p_opportunity_id and o.stage not in ('lost','withdrawn');
  if v_all >= assumption_num('inventory_slots', 40) then raise exception 'Sponsor inventory is full (% slots)', assumption_num('inventory_slots', 40); end if;
  if v_excl then
    select o.brand_name || ' (' || t.tier || ')' into v_clash
    from opportunity_tiers t join tiers ti using (tier) join opportunities_asof(d) o using (opportunity_id)
    where ti.exclusive and o.industry = v_ind and t.opportunity_id <> p_opportunity_id and o.stage not in ('lost','withdrawn') limit 1;
    if v_clash is not null then
      raise exception 'Category exclusivity: % already holds a Gold/Title slot in %', v_clash, v_ind;
    end if;
  end if;
  insert into opportunity_tiers (opportunity_id, tier, addon, assigned_as_of) values (p_opportunity_id, p_tier, coalesce(p_addon, false), p_as_of)
  on conflict (opportunity_id) do update set tier = excluded.tier, addon = excluded.addon, assigned_at = now(), assigned_as_of = excluded.assigned_as_of
  returning * into r;
  return r;
end $$;

-- ---------- payment terms test on 2025 signing dates ----------
-- Each 2025 cash deal standing at the data end is invoiced on its first confirmation date and paid on the due date (12:00 IST).
-- Share received by the event start (12 Apr 2025 10:00). 21 days -> ₹14.2L (71%); 14 days -> ₹17.45L (87%); 30 days -> ₹11.8L.
create or replace function get_payment_terms_test(p_days int default null)
returns table (terms_days int, signed_cash_inr numeric, received_before_event_inr numeric, share numeric, deals int, deals_paid_before int,
               sign_by_date date, signed_by_sign_by int, note text)
language sql stable as $$
  with t as (select d from unnest(case when p_days is null then array[14, 21, 30] else array[p_days] end) d),
  c as (select o.confirmed_value_inr v, ist_date(o.first_confirmed_at) cd, o.first_confirmed_at
        from opportunities_asof(data_end_date()) o where o.stage = 'partner_confirmed' and o.support_type = 'cash'),
  x as (select t.d, c.*, ((c.cd + t.d)::text || ' 12:00:00+05:30')::timestamptz <= event_start() ok from t, c)
  select x.d, sum(x.v), coalesce(sum(x.v) filter (where x.ok), 0),
         round(coalesce(sum(x.v) filter (where x.ok), 0) / nullif(sum(x.v), 0), 4),
         count(*)::int, count(*) filter (where x.ok)::int,
         ist_date(event_start()) - assumption_num('sign_by_days_before', 35)::int,
         count(*) filter (where x.first_confirmed_at <= event_start() - make_interval(days => assumption_num('sign_by_days_before', 35)::int))::int,
         'Test on 2025 signing dates: invoice on the first confirmation, paid on the due date (simulated). Before the event = by 12 Apr 2025 10:00.'
  from x group by x.d order by x.d
$$;

-- Sign-by policy test (deck): sign by T-35, invoice on signing, net-14; a deal signed after T-35 moves to net-7.
-- Replayed on the 2025 signing dates: share of cash value due before the fest (12 Apr 10:00), the same deals at one flat term, and how much signed late.
create or replace function get_payment_policy_test()
returns table (signed_cash_inr numeric, due_before_inr numeric, share numeric, flat14_share numeric, flat21_share numeric,
               deals int, late_deals int, late_value_inr numeric, late_share_of_value numeric, sign_by_date date, note text)
language sql stable as $$
  with c as (select o.confirmed_value_inr v, o.first_confirmed_at f,
                    o.first_confirmed_at > event_start() - make_interval(days => assumption_num('sign_by_days_before', 35)::int) late
             from opportunities_asof(data_end_date()) o where o.stage = 'partner_confirmed' and o.support_type = 'cash'),
  x as (select c.*, ((ist_date(c.f) + case when c.late then 7 else 14 end)::text || ' 12:00:00+05:30')::timestamptz <= event_start() ok14,
               ((ist_date(c.f) + 14)::text || ' 12:00:00+05:30')::timestamptz <= event_start() flat14,
               ((ist_date(c.f) + 21)::text || ' 12:00:00+05:30')::timestamptz <= event_start() flat21 from c)
  select sum(v), coalesce(sum(v) filter (where ok14), 0), round(coalesce(sum(v) filter (where ok14), 0) / nullif(sum(v), 0), 4),
         round(coalesce(sum(v) filter (where flat14), 0) / nullif(sum(v), 0), 4), round(coalesce(sum(v) filter (where flat21), 0) / nullif(sum(v), 0), 4),
         count(*)::int, count(*) filter (where late)::int, coalesce(sum(v) filter (where late), 0),
         round(coalesce(sum(v) filter (where late), 0) / nullif(sum(v), 0), 4),
         ist_date(event_start()) - assumption_num('sign_by_days_before', 35)::int,
         'Replay on 2025 signing dates (simulated payments): invoice on signing; net-14 if signed by T-35, net-7 after; paid on the due date.'
  from x
$$;

-- ---------- team of 10 [A] ----------
create or replace function seed_team_roles() returns void language plpgsql as $$
begin
  perform skip_edit_log();
  delete from team_roles where true;
  insert into team_roles (role, people, owns, initiative_ids, sort_order) values
  ('Head', 1, 'Whole target: cash vs weekly plan, deal pace, Monday review', 'TARGET', 1),
  ('Account owners', 3, 'Pipeline: qualified brands, proposals within 7 days, MoUs', 'B2', 2),
  ('Warm intros (intro lead + 3)', 4, 'Renewal and referral asks, alumni and faculty intros', 'B3', 3),
  ('Offer lead (inbound and add-ons)', 1, 'Inbound data room, outcome add-ons, tier inventory', 'B4,B5', 4),
  ('Contracts', 1, 'MoUs, invoices on signing, payment terms, cash chase', 'B1', 5);
  perform set_config('sgc.skip_log', 'off', true);
end $$;

create or replace function get_team_roles()
returns table (role text, people int, owns text, initiative_ids text, source text)
language sql stable as $$ select role, people, owns, initiative_ids, source from team_roles order by sort_order $$;

-- ---------- decision rules: deck slide 3, word for word ----------
create or replace function seed_decision_rules() returns void language plpgsql as $$
begin
  perform skip_edit_log();
  delete from decision_rules where true;
  insert into decision_rules (key, bet, metric, need, scale_rule, scale_action, change_rule, change_action, stop_rule, stop_action, hold_action, min_evidence, sort_order) values
  ('whole_target', 'Whole target', 'Deals and cash received vs pace (2025 curve x 28/25)', '100% of pace',
     'ahead 2 weeks running', 're-check the target against slots, hours and the cash forecast',
     '80% to under 100% of pace', 'move add-on time to closing', 'under 80% at T-30', 'protect the base',
     'ahead this week: keep the plan and check again next week', 'none (counts from the dataset)', 1),
  ('payment_terms', 'Bet 1 Payment terms', 'At T-30: value scheduled before T-7; during collection: invoices paid on time', '85%',
     '85%+', 'keep the terms in every proposal', '70% to under 85%', 'escalate to sponsor finance',
     'under 70% scheduled at T-30', 'ask 50% upfront', 'keep the terms in every proposal', '10 matured invoices', 2),
  ('seven_day', 'Bet 2 7-day rule', 'Proposal within 7 days of qualifying (SLA 80%); coverage 90%', '80% (coverage 90%)',
     '80%+ and 0 idle', 'hold', '50% to under 80%', 'rebalance owners', 'under 50% for 2 weeks', 'head takes the backlog',
     'hold', '15 qualified brands', 3),
  ('warm_intros', 'Bet 3 Warm-intro engine', 'New warm brands per week', '2 a week',
     '2+ for 2 weeks', 'add 2 people', '1 to under 2', 'switch source', 'under 1 by week 4', 'move people to closing',
     'hold', '2 weeks and 10 asks', 4),
  ('addons', 'Bet 4 Outcome add-ons', 'Add-on attach rate; guardrail average deal ₹1.0L+', '25%',
     '25%+ with the average holding', 'offer to all', '10% to under 25%', 'change the add-on', 'under 10% or the average falls', 'drop',
     'hold', '15 offers', 5),
  ('inbound_page', 'Bet 5 Inbound data room', 'Inbound brands per week', '1 a week',
     '2+', 'promote via partner colleges', '1 to under 2', 'promote via sponsors', 'under 1 for 3 weeks', 'stop, and move the offer lead to a co-sponsored zone pilot (e.g. mobility + F&B)',
     'hold', '3 weeks', 6),
  ('renewal_check', 'Renewal check (inside Bet 3, not a sixth bet)', 'Share of the 24 sponsors from 2025 who requalified (in talks or renewed)', '50%',
     '50%+ requalified', 'keep the renewal pitch', '25% to under 50%', 'change the renewal pitch', 'under 25%', 'escalate',
     'hold', '12 renewal asks', 7);
  perform set_config('sgc.skip_log', 'off', true);
end $$;

create or replace function get_decision_rules()
returns table (key text, bet text, metric text, need text, scale_rule text, scale_action text, change_rule text, change_action text,
               stop_rule text, stop_action text, hold_action text, min_evidence text)
language sql stable as $$
  select key, bet, metric, need, scale_rule, scale_action, change_rule, change_action, stop_rule, stop_action, hold_action, min_evidence
  from decision_rules order by sort_order
$$;

-- Wording helpers: the action for a flag, the full band text and the evidence note, all from decision_rules.
create or replace function rule_action(p_key text, p_flag text) returns text language sql stable as $$
  select case p_flag when 'scale' then initcap(left(r.scale_action, 1)) || substr(r.scale_action, 2)
                     when 'change' then initcap(left(r.change_action, 1)) || substr(r.change_action, 2)
                     when 'stop' then initcap(left(r.stop_action, 1)) || substr(r.stop_action, 2)
                     when 'insufficient data' then 'Not enough evidence yet: needs ' || r.min_evidence
                     else initcap(left(r.hold_action, 1)) || substr(r.hold_action, 2) end
  from decision_rules r where r.key = p_key
$$;
create or replace function rule_bands(p_key text) returns text language sql stable as $$
  select 'Scale: ' || r.scale_rule || ' -> ' || r.scale_action || '; Change: ' || r.change_rule || ' -> ' || r.change_action
         || '; Stop: ' || r.stop_rule || ' -> ' || r.stop_action || '; minimum evidence: ' || r.min_evidence
  from decision_rules r where r.key = p_key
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


-- ---------- payment ledger (receipts, TDS, refunds, references) ----------
-- Only VERIFIED receipts count toward the north star. A receipt after the event is kept but never counts toward it.
-- North star is gross: receipts + the TDS withheld on them - refunds, shown with TDS as its own line. Refunds are a separate kind; a negative payment is rejected.
-- The same reference imported twice is one payment (idempotent). payments.received_* is a rollup of verified receipts.
create or replace function sync_payment_rollup() returns trigger language plpgsql as $$
declare v_id bigint := coalesce(new.payment_id, old.payment_id); v_net numeric; v_at timestamptz; v_prev text := current_setting('sgc.skip_log', true);
begin
  select sum(case when kind = 'refund' then -amount_inr else amount_inr + tds_inr end), max(received_at) into v_net, v_at   -- gross: receipts + TDS withheld - refunds
  from payment_receipts where payment_id = v_id and verification = 'verified';
  perform set_config('sgc.skip_log', 'on', true);
  update payments set received_amount_inr = v_net, received_at = case when v_net is null then null else v_at end where id = v_id;
  perform set_config('sgc.skip_log', coalesce(v_prev, 'off'), true);
  return null;
end $$;
drop trigger if exists payment_receipts_sync on payment_receipts;
create trigger payment_receipts_sync after insert or update or delete on payment_receipts for each row execute function sync_payment_rollup();

-- Simulated invoices that are created already received (seed, new deals) get one [S] receipt in the ledger.
create or replace function seed_receipt_for_payment() returns trigger language plpgsql as $$
begin
  if new.received_amount_inr is not null and new.received_amount_inr > 0 and new.received_at is not null then
    insert into payment_receipts (payment_id, amount_inr, received_at, reference, provenance)
    values (new.id, new.received_amount_inr, new.received_at, 'SIM-' || new.id, '[S]');
  end if;
  return null;
end $$;
drop trigger if exists payments_seed_receipt on payments;
create trigger payments_seed_receipt after insert on payments for each row execute function seed_receipt_for_payment();

create or replace function record_payment(p_payment_id bigint, p_amount numeric, p_received_at timestamptz, p_reference text,
  p_tds numeric default 0, p_verification text default 'verified', p_provenance text default 'user')
returns payment_receipts language plpgsql as $$
declare r payment_receipts; p payments; v_settled numeric;
begin
  if p_amount is null or p_amount <= 0 then raise exception 'Negative or zero payments are rejected. Record a refund with the refund flow.'; end if;
  if coalesce(p_tds, 0) < 0 then raise exception 'TDS cannot be negative'; end if;
  if nullif(trim(coalesce(p_reference, '')), '') is null then raise exception 'A payment needs a reference'; end if;
  select * into r from payment_receipts where reference = trim(p_reference);
  if found then return r; end if;   -- idempotent re-import
  select * into p from payments where id = p_payment_id;
  if p.id is null then raise exception 'Unknown invoice %', p_payment_id; end if;
  select coalesce(sum(case when kind = 'refund' then -amount_inr else amount_inr + tds_inr end), 0) into v_settled
  from payment_receipts where payment_id = p_payment_id and verification = 'verified';
  if v_settled + p_amount + coalesce(p_tds, 0) > p.invoice_amount_inr then
    raise exception 'This payment is more than the open balance (Rs %)', p.invoice_amount_inr - v_settled;
  end if;
  insert into payment_receipts (payment_id, amount_inr, tds_inr, received_at, reference, verification, provenance)
  values (p_payment_id, p_amount, coalesce(p_tds, 0), p_received_at, trim(p_reference), p_verification, p_provenance) returning * into r;
  return r;
end $$;

create or replace function record_refund(p_payment_id bigint, p_amount numeric, p_received_at timestamptz, p_reference text)
returns payment_receipts language plpgsql as $$
declare r payment_receipts; v_net numeric;
begin
  if p_amount is null or p_amount <= 0 then raise exception 'A refund amount must be above zero'; end if;
  if nullif(trim(coalesce(p_reference, '')), '') is null then raise exception 'A refund needs a reference'; end if;
  select * into r from payment_receipts where reference = trim(p_reference);
  if found then return r; end if;
  select coalesce(sum(case when kind = 'refund' then -amount_inr else amount_inr end), 0) into v_net
  from payment_receipts where payment_id = p_payment_id and verification = 'verified';
  if p_amount > v_net then raise exception 'A refund cannot be more than the cash received (Rs %)', v_net; end if;
  insert into payment_receipts (payment_id, kind, amount_inr, received_at, reference, verification, provenance)
  values (p_payment_id, 'refund', p_amount, p_received_at, trim(p_reference), 'verified', 'user') returning * into r;
  return r;
end $$;

create or replace function verify_payment(p_receipt_id bigint) returns payment_receipts language plpgsql as $$
declare r payment_receipts;
begin
  update payment_receipts set verification = 'verified' where id = p_receipt_id returning * into r;
  if r.id is null then raise exception 'Unknown receipt %', p_receipt_id; end if;
  return r;
end $$;

create or replace function list_receipts(as_of date default null)
returns table (id bigint, payment_id bigint, opportunity_id text, kind text, amount_inr numeric, tds_inr numeric, received_at timestamptz,
               reference text, verification text, provenance text, counts_toward_north_star boolean)
language sql stable as $$
  select r.id, r.payment_id, p.opportunity_id, r.kind, r.amount_inr, r.tds_inr, r.received_at, r.reference, r.verification, r.provenance,
         (r.verification = 'verified' and r.received_at <= event_start())
  from payment_receipts r join payments p on p.id = r.payment_id
  where r.received_at < cutoff(coalesce(as_of, default_as_of()))
  order by r.received_at, r.id
$$;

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
  -- same instant as the latest version (e.g. a deal created and confirmed on the same as-of day): move one second on so this version is the latest
  if eff = l.effective_at then eff := eff + interval '1 second'; end if;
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

-- Open an opportunity for a brand (e.g. an idle qualified brand): a new partner_opportunities row flagged created_in_app plus its first
-- history version. Campaign = the brand's latest qualification campaign; contact = the brand's first contact; owner = p_owner_id or the
-- brand owner; value = p_value_inr or the brand's industry median confirmed deal by the date (else ₹1,00,000). Reset removes it.
create or replace function open_opportunity(p_brand_id text, p_owner_id text default null, p_stage text default 'proposal_sent',
  p_value_inr numeric default null, p_support_type text default 'cash', p_effective_at timestamptz default null)
returns opportunity_history language plpgsql as $$
declare b brands; q brand_qualification; v_id text; v_owner text; v_owner_name text; v_val numeric; v_contact text; v_contact_name text;
        v_camp text; r opportunity_history; eff timestamptz := coalesce(p_effective_at, now());
begin
  select * into b from brands where brand_id = p_brand_id;
  if b.brand_id is null then raise exception 'Unknown brand %', p_brand_id; end if;
  if p_stage not in ('prospecting','contacted','proposal_sent','negotiating') then raise exception 'A new opportunity must start in an open stage'; end if;
  if exists (select 1 from opportunities_asof(ist_date(eff)) o where o.brand_id = p_brand_id and o.is_open) then
    raise exception '% already has an open opportunity', b.brand_name;
  end if;
  select * into q from brand_qualification where brand_id = p_brand_id and effective_at <= eff order by effective_at desc, history_id desc limit 1;
  v_owner := coalesce(p_owner_id, b.owner_id);
  select owner_name into v_owner_name from list_owners() where owner_id = v_owner;
  if v_owner_name is null then raise exception 'Unknown owner %', v_owner; end if;
  select contact_id, contact_name into v_contact, v_contact_name from sponsor_contacts where brand_id = p_brand_id order by created_at, contact_id limit 1;
  select campaign_name into v_camp from sponsor_campaigns where sponsor_campaign_id = q.sponsor_campaign_id;
  v_val := coalesce(p_value_inr, (select percentile_cont(0.5) within group (order by o.confirmed_value_inr)::numeric
                                  from opportunities_asof(ist_date(eff)) o where o.stage = 'partner_confirmed' and o.industry = b.industry), 100000);
  v_id := 'OX' || lpad(nextval('app_history_seq')::text, 4, '0');
  insert into partner_opportunities (opportunity_name, brand_name, primary_contact_name, originating_campaign_name, support_type, created_at,
    opportunity_id, brand_id, primary_contact_id, sponsor_campaign_id, created_in_app)
  values (b.brand_name || ' festival partnership (opened in app)', b.brand_name, v_contact_name, v_camp, coalesce(p_support_type, 'cash'), eff,
    v_id, b.brand_id, v_contact, q.sponsor_campaign_id, true);
  insert into opportunity_history (opportunity_name, brand_name, stage, proposed_value_inr, confirmed_value_inr, owner_name,
    effective_at, history_id, opportunity_id, brand_id, owner_id, recorded_by, recorded_at)
  values (b.brand_name || ' festival partnership (opened in app)', b.brand_name, p_stage, v_val, 0, v_owner_name, eff,
    'OHX' || lpad(nextval('app_history_seq')::text, 5, '0'), v_id, b.brand_id, v_owner, 'app', now())
  returning * into r;
  return r;
end $$;

-- ---------- tasks ----------
-- p_tasks: JSON array of {title, description, owner_id, related_opportunity_id, related_brand_id, related_campaign_id, initiative_id, due_date}
create or replace function create_tasks(p_tasks jsonb, p_created_by text default 'user', p_draft_key text default null)
returns setof tasks language plpgsql as $$
declare t jsonb; v_name text; rw record;
begin
  -- Idempotent confirm: a draft key that already created tasks returns those tasks and writes nothing.
  if p_draft_key is not null and exists (select 1 from tasks where draft_key like p_draft_key || ':%') then
    return query select * from tasks where draft_key like p_draft_key || ':%' order by id;
    return;
  end if;
  for rw in select value, ordinality from jsonb_array_elements(p_tasks) with ordinality loop
    t := rw.value;
    v_name := null;
    if t->>'owner_id' is not null then
      select owner_name into v_name from list_owners() where owner_id = t->>'owner_id';
      if v_name is null then raise exception 'Unknown owner %', t->>'owner_id'; end if;
    end if;
    return query insert into tasks (title, description, owner_id, owner_name, related_opportunity_id, related_brand_id,
        related_campaign_id, initiative_id, due_date, status, created_by, source, rule_key, draft_key)
      values (t->>'title', t->>'description', t->>'owner_id', coalesce(v_name, t->>'owner_name'),
        nullif(t->>'related_opportunity_id',''), nullif(t->>'related_brand_id',''), nullif(t->>'related_campaign_id',''),
        nullif(t->>'initiative_id',''), nullif(t->>'due_date','')::date, coalesce(t->>'status','todo'), p_created_by,
        case when t->>'source' in ('user','chatbot','rule') then t->>'source' when p_created_by = 'chatbot' then 'chatbot' else 'user' end,
        nullif(t->>'rule_key',''), case when p_draft_key is not null then p_draft_key || ':' || rw.ordinality end)
      returning *;
  end loop;
end $$;

-- Overdue is judged against the as-of date (the app replays CampusFest 2025 history; default 15 Mar 2025).
drop function if exists list_tasks(text, text, date, boolean, date, text);
create or replace function list_tasks(p_owner_id text default null, p_status text default null,
  p_due_before date default null, p_open_only boolean default false, as_of date default null, p_initiative_id text default null)
returns table (id bigint, title text, description text, owner_id text, owner_name text, related_opportunity_id text,
               related_brand_id text, related_campaign_id text, initiative_id text, due_date date, status text, created_by text,
               created_at timestamptz, is_overdue boolean, source text, rule_key text)
language sql stable as $$
  select t.id, t.title, t.description, t.owner_id, t.owner_name, t.related_opportunity_id, t.related_brand_id,
         t.related_campaign_id, t.initiative_id, t.due_date, t.status, t.created_by, t.created_at,
         t.status <> 'done' and t.due_date < coalesce(as_of, default_as_of()), t.source, t.rule_key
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
         p.invoice_amount_inr, p.invoice_date, p.due_date,
         case when p.received_at < cutoff(coalesce(as_of, default_as_of())) then p.received_amount_inr end,
         case when p.received_at < cutoff(coalesce(as_of, default_as_of())) then p.received_at end,
         case when p.received_at is not null and p.received_at < cutoff(coalesce(as_of, default_as_of())) then
                case when coalesce(p.received_amount_inr,0) >= p.invoice_amount_inr then 'received' else 'part paid' end
              when p.invoice_date > coalesce(as_of, default_as_of()) then 'not yet invoiced'
              when p.due_date < coalesce(as_of, default_as_of()) then 'overdue'
              else 'due' end,
         p.note
  from payments p
  join partner_opportunities po on po.opportunity_id = p.opportunity_id
  left join brands b on b.brand_id = po.brand_id
  left join opportunities_asof(coalesce(as_of, default_as_of())) o on o.opportunity_id = p.opportunity_id
  -- nothing from after the date: an invoice shows once it is issued, or once its deal has signed
  where p.invoice_date <= coalesce(as_of, default_as_of()) or o.stage = 'partner_confirmed'
  order by p.invoice_date, p.id
$$;

create or replace function update_payment(p_id bigint, p_patch jsonb) returns payments
language plpgsql as $$
declare r payments; v_amt numeric; v_at timestamptz;
begin
  update payments set
    invoice_amount_inr = case when p_patch ? 'invoice_amount_inr' then (p_patch->>'invoice_amount_inr')::numeric else invoice_amount_inr end,
    due_date = case when p_patch ? 'due_date' then (p_patch->>'due_date')::date else due_date end,
    note = case when p_patch ? 'note' then p_patch->>'note' else note end
  where id = p_id returning * into r;
  if r.id is null then raise exception 'Unknown payment %', p_id; end if;
  if (p_patch ? 'received_amount_inr') or (p_patch ? 'received_at') then
    -- Quick update: replace the simulated / typed receipts of this invoice with one receipt (source [D] receipts are never touched).
    v_amt := case when p_patch ? 'received_amount_inr' then nullif(p_patch->>'received_amount_inr','')::numeric else r.received_amount_inr end;
    v_at := case when p_patch ? 'received_at' then nullif(p_patch->>'received_at','')::timestamptz else r.received_at end;
    if v_amt is not null and v_amt < 0 then raise exception 'Negative payments are rejected. Record a refund with the refund flow.'; end if;
    if v_amt is not null and v_amt > r.invoice_amount_inr then raise exception 'The amount received must be between ₹0 and the invoice amount (₹%)', r.invoice_amount_inr; end if;
    delete from payment_receipts where payment_id = p_id and provenance <> '[D]';
    if v_amt is not null and v_amt > 0 and v_at is not null then
      insert into payment_receipts (payment_id, amount_inr, received_at, reference, provenance)
      values (p_id, v_amt, v_at, 'QUICK-' || p_id || '-' || (extract(epoch from clock_timestamp()) * 1000)::bigint, 'user');
    end if;
    select * into r from payments where id = p_id;
  end if;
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
  ('forecast_k', 'Forecast', 'Shrinkage weight k: p(close) = (wins + k x prior) / (closed + k)', 5, 'count', 'Small samples shrink toward the prior', 3),
  ('forecast_prior', 'Forecast', 'Prior close rate (the deck''s Base 60%)', 0.60, 'ratio', 'Used with weight k', 4),
  ('pace_target_total', 'Whole target', '2026 target: confirmed partnerships', 28, 'count', 'Pace = 2025 confirmation curve x target / 2025 total', 10),
  ('pace_base_total', 'Whole target', '2025 deals signed (curve total)', 25, 'count', '25 deals were ever confirmed in 2025', 11),
  ('pace_change_below', 'Whole target', 'Change if below this share of pace (deals and cash plan)', 0.80, 'ratio', '>= 100% scale; 80% to < 100% on target', 12),
  ('pace_stop_days_before', 'Whole target', 'Stop check applies from this many days before the event', 30, 'days', 'T-30', 14),
  ('upfront_need', 'Bet 1 Payment terms', 'Need: share of cash signed by T-35 received by T-7', 0.85, 'ratio', '>= 85% scale', 20),
  ('upfront_stop_below', 'Bet 1 Payment terms', 'Stop if below this share at T-30', 0.70, 'ratio', '70% to < 85% change', 21),
  ('upfront_measure_days', 'Bet 1 Payment terms', 'Measure cash received this many days before the event', 7, 'days', 'T-7', 22),
  ('upfront_stop_days_before', 'Bet 1 Payment terms', 'Stop check applies from this many days before the event', 30, 'days', 'T-30', 23),
  ('sla_days', 'Bet 2 7-day rule', 'Window: days from qualified to proposal sent', 7, 'days', 'Also the escalation day for idle brands', 30),
  ('sla_need', 'Bet 2 7-day rule', 'Primary SLA: share of qualified brands with a proposal within 7 days', 0.80, 'ratio', '>= 80% scale', 31),
  ('sla_escalate_below', 'Bet 2 7-day rule', 'Escalate if below this share two weeks running', 0.50, 'ratio', '50% to under 80% change', 32),
  ('sla_coverage_need', 'Bet 2 7-day rule', 'Coverage: share of qualified brands that get a proposal', 0.90, 'ratio', '>= 90% on target; 70% to < 90% change; < 70% escalate', 33),
  ('sla_min_cohort', 'Bet 2 7-day rule', 'Minimum evidence: qualified brands old enough to judge', 15, 'count', 'Fewer: insufficient data', 34),
  ('terms_min_matured', 'Bet 1 Payment terms', 'Minimum evidence: matured invoices (due date passed)', 10, 'count', 'Fewer: insufficient data', 21),
  ('warm_min_weeks', 'Bet 3 Warm-intro engine', 'Minimum evidence: weeks of data', 2, 'week', 'and 10 asks', 41),
  ('warm_min_asks', 'Bet 3 Warm-intro engine', 'Minimum evidence: intro asks (warm brands approached)', 10, 'count', 'Fewer: insufficient data', 42),
  ('addon_min_offers', 'Bet 4 Outcome add-ons', 'Minimum evidence: proposals that offered the add-on', 15, 'count', 'Fewer: insufficient data', 51),
  ('inbound_stop_weeks', 'Bet 5 Inbound data room', 'Stop if under 1 a week for this many weeks running', 3, 'week', 'deck slide 3', 63),
  ('inbound_min_weeks', 'Bet 5 Inbound data room', 'Minimum evidence: weeks of data', 3, 'week', 'Fewer: insufficient data', 61),
  ('pace_scale_weeks', 'Target pace', 'Scale only when ahead of pace this many weeks running', 2, 'week', 'Then re-check the target; never raised automatically', 15),
  ('warm_need_per_week', 'Bet 3 Warm-intro engine', 'Need: new warm brands per week', 2, 'count', '>= 2 for 2 weeks = scale', 40),
  ('warm_stop_below', 'Bet 3 Warm-intro engine', 'Stop if below this many per week', 1, 'count', '1 to < 2 = change', 41),
  ('warm_stop_by_week', 'Bet 3 Warm-intro engine', 'Stop check applies from season week', 4, 'week', null, 42),
  ('addon_need', 'Bet 4 Outcome add-ons', 'Need: share of proposals with an add-on (attach rate)', 0.25, 'ratio', '>= 25% scale', 50),
  ('addon_stop_below', 'Bet 4 Outcome add-ons', 'Stop if the attach rate is below this', 0.10, 'ratio', '10% to < 25% change', 51),
  ('addon_avg_deal_floor', 'Bet 4 Outcome add-ons', 'Guardrail: average cash deal at least (INR)', 100000, 'inr', 'Below it = change', 52),
  ('inbound_need_per_week', 'Bet 5 Inbound data room', 'Need: new inbound brands per week', 1, 'count', 'average of the last 2 weeks; 1 to < 2 on target', 60),
  ('inbound_scale_per_week', 'Bet 5 Inbound data room', 'Scale at this many inbound brands per week', 2, 'count', '>= 2 scale', 61),
  ('deadline_last_proposal_days', 'Deadlines', 'Last proposal date: days before the event (T-40)', 40, 'days', 'Red if still prospecting or contacted', 70),
  ('deadline_sign_by_days', 'Deadlines', 'Sign-by date for payment terms: days before the event (T-35)', 35, 'days', 'Red if not confirmed (net-14 must fall due before T-7)', 71),
  ('deadline_mou_lock_days', 'Deadlines', 'MoU lock: days before the event (T-30)', 30, 'days', 'Red if not confirmed', 72),
  ('deadline_cash_chase_days', 'Deadlines', 'Cash chase: days before the event (T-7)', 7, 'days', 'Red if confirmed cash is unpaid (simulated payments)', 73);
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

-- ---------- initiatives (the deck's five bets, in the brief's order) ----------
-- Owner = a role on the team of 10 [A] plus a named person from the data, so tasks can be assigned. Scores and hours come from plan_bets().
create or replace function seed_initiatives() returns void language plpgsql as $$
begin
  perform skip_edit_log();
  delete from initiatives where true;
  delete from considered_bets where true;
  insert into initiatives (id, bet_no, name, description, score_lakh, confidence, hours_budget, owner_id, owner_name, flag_key, kpi, need,
                           flag_key2, kpi2, need2, stop_rule, owner_role, mechanism) values
  ('B1', 1, 'Payment terms', 'Sign-by target of T-35; invoice on signing; net-14, and deals signed after T-35 move to net-7; bonus deliverable for 100% paid within 7 days of the MoU', 0, 'medium (0.7)', 0, 'T03',
     (select owner_name from list_owners() where owner_id = 'T03'), 'payment_terms', 'At T-30: value of signed cash scheduled (due) before T-7', '85%',
     'payment_on_time', 'During collection: matured invoices paid on time', '85% (plan assumes 97% [A])', 'Under 70% scheduled at T-30: ask 50% upfront', 'Contracts',
     '9 of 25 deals in 2025 came in the last 30 days. Net-14 on 2025 signing dates would have landed 87% of cash before the fest (21 days: 71%). With net-7 after T-35, 100% falls due, but 85% received is the plan: some sponsors refuse net-7 or pay late'),
  ('B2', 2, '7-day rule', 'Every qualified brand gets a proposal within 7 days of qualifying', 0, 'high (1.0)', 0, 'T05',
     (select owner_name from list_owners() where owner_id = 'T05'), 'seven_day', 'Primary SLA: proposal within 7 days of qualifying (2025: 1 of 60)', '80%',
     'seven_day_coverage', 'Coverage: qualified brands that get a proposal', '90%', 'Under 50% for 2 weeks: the head takes the backlog', 'Account owners',
     'Auto-assign each newly qualified brand to the account owner with the lowest load (open opportunities + open tasks); escalate to the head on day 7'),
  ('B3', 3, 'Warm-intro engine', 'Warm-intro engine, a referral loop: each signed sponsor gets 2 intro asks and 30% land (about 15 brands) [A]', 0, 'high (1.0)', 0, 'T01',
     (select owner_name from list_owners() where owner_id = 'T01'), 'warm_intros', 'Warm brands per week -> decision-maker meetings', '2 per week',
     null, null, null, 'Under 1 a week by week 4: move people to closing', 'Intro lead',
     'Sourcing: 24 sponsors x 2 intro asks x 30% = about 15 new warm brands (14.4)'),
  ('B4', 4, 'Outcome add-ons', 'Outcome-backed add-ons: paid upfront, proven afterwards with a verified results report', 0, 'low (0.4)', 0, 'T02',
     (select owner_name from list_owners() where owner_id = 'T02'), 'addons', 'Attach rate (proposals with an add-on)', '25%',
     null, 'Guardrail: average cash deal', '>= ₹1.0L', 'Under 10% or the average falls: drop the add-on', 'Offer lead',
     'Delivery ~₹10,000 per add-on [A], charged against add-on revenue. Untested: 2025''s one upsell (Beardo''s add-on) was lost'),
  ('B5', 5, 'Inbound data room', 'Inbound data room: "from" prices, a form, and verified audience counts by day (2,050 visitors, 2,775 visitor-days)', 0, 'low-medium (0.5)', 0, 'T02',
     (select owner_name from list_owners() where owner_id = 'T02'), 'inbound_page', 'Inbound brands per week -> meeting rate', '1 per week',
     null, null, null, '<1 a week for 3 weeks: stop, and move the offer lead to a co-sponsored zone pilot (e.g. mobility + F&B)', 'Offer lead',
     'Leads qualified within 7 days, as bet 2'),
  ('TARGET', 0, 'Whole target', 'Cash received before the fest vs the weekly plan; deal pace 8 by T-45 and 18 by T-30 (2025 curve scaled)', 0, null, 0, 'T01',
     (select owner_name from list_owners() where owner_id = 'T01'), 'cash_plan', 'Cash received vs weekly plan (simulated)', '100% of plan',
     'pace', 'Deals vs pace', '8 by T-45, 18 by T-30', 'Under 80% of pace at T-30: protect the base', 'Head',
     'Monday review of every flag; stale deals (14+ days) become owner tasks');
  update initiatives i set score_lakh = p.score, hours_budget = round(p.hours)
  from plan_bets() p where p.id = i.id;
  insert into considered_bets (id, name, score, evidence, reason, sort_order) values
  ('X1', 'Mass cold mailing', null, '[D] 2025: ~396 team-hours of cold outreach for 1 deal, later withdrawn; 166 follow-ups, 0 positive',
     'Not chosen. Keep a 20-brand test; stop it if it has 0 meetings by week 4', 1),
  ('X2', 'Decoy pricing', null, '[D] No tiers in 2025; the one upsell (Beardo''s add-on) was lost',
     'Not chosen: a decoy tier is untestable with this data. Tiers are priced on value instead (Associate, Partner, Gold, Title)', 2),
  ('X3', 'CSR track', null, 'No evidence: the 2025 data records no CSR budgets or CSR conversations',
     'Not scored: nothing in the data or previous fest deals to size it. Revisit if a 2026 brand asks for CSR terms', 3),
  ('X4', 'F&B package', (select score from plan_bets() where id = 'X1'),
     '[D] 16 engaged F&B brands; [A] 4 of 16 would qualify',
     'Lowest score (0.40): +₹1.0L at low (0.4) confidence for 65 h and ₹20,000, about half of the inbound data room', 4),
  ('X5', 'In-kind counted as cash', null, '[D] 4 of 24 2025 deals were in-kind (₹2.4L reported value)',
     'Never: in-kind does not count toward the cash target. Move 5 of the ~10 in-kind people to warm sourcing [G]', 5);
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
    owner_role = case when p_patch ? 'owner_role' then nullif(p_patch->>'owner_role','') else owner_role end,
    hours_budget = case when p_patch ? 'hours_budget' then (p_patch->>'hours_budget')::numeric else hours_budget end,
    score_lakh = case when p_patch ? 'score_lakh' then (p_patch->>'score_lakh')::numeric else score_lakh end
  where id = p_id returning * into r;
  if r.id is null then raise exception 'Unknown initiative %', p_id; end if;
  return r;
end $$;

-- ---------- budgets and costs ----------
-- Bet budgets are [A] from the deck: acquisition ₹15,000 = warm intros ₹10,000 + inbound data room ₹5,000; payment terms, 7-day rule and
-- add-ons ₹0 (add-on delivery, ~₹10,000 each, is charged against add-on revenue). Campaign budgets and cost lines are SIMULATED.
create or replace function seed_budgets_costs() returns void language plpgsql as $$
begin
  perform skip_edit_log();
  delete from costs where true;
  delete from budgets where true;
  insert into budgets (scope, scope_id, budget_inr, simulated, note) values
  ('campaign', 'SC01', 25000, true, 'Simulated budget'), ('campaign', 'SC02', 40000, true, 'Simulated budget'),
  ('campaign', 'SC03', 20000, true, 'Simulated budget'), ('campaign', 'SC04', 15000, true, 'Simulated budget'),
  ('campaign', 'SC05', 50000, true, 'Simulated budget'), ('campaign', 'SC06', 10000, true, 'Simulated budget'),
  ('initiative', 'B1', 0, false, '[A] deck: bonus deliverable, ~₹0'), ('initiative', 'B2', 0, false, '[A] deck: existing owners'),
  ('initiative', 'B3', 10000, false, '[A] deck: travel for intro meetings'),
  ('initiative', 'B4', 0, false, '[A] deck: delivery ~₹10,000 per add-on is charged against add-on revenue'),
  ('initiative', 'B5', 5000, false, '[A] deck: sponsor page and form');
  update budgets set source = 'assumption' where scope = 'initiative';
  insert into costs (scope, scope_id, category, amount_inr, simulated, note) values
  ('campaign', 'SC01', 'collateral', 12000, true, 'Simulated: email templates and deck'),
  ('campaign', 'SC02', 'travel', 18000, true, 'Simulated: intro meetings'),
  ('campaign', 'SC02', 'collateral', 6000, true, 'Simulated: partner one-pager'),
  ('campaign', 'SC03', 'collateral', 8000, true, 'Simulated: LinkedIn creatives'),
  ('campaign', 'SC04', 'collateral', 5000, true, 'Simulated: interest form and landing page'),
  ('campaign', 'SC05', 'activation delivery', 22000, true, 'Simulated: creator content'),
  ('campaign', 'SC05', 'travel', 9000, true, 'Simulated: creator meetups'),
  ('campaign', 'SC06', 'collateral', 4000, true, 'Simulated: revival emails'),
  ('initiative', 'B3', 'travel', 6000, true, 'Simulated: alumni and faculty meetups'),
  ('initiative', 'B5', 'collateral', 3000, true, 'Simulated: sponsor landing page and form');
  perform set_config('sgc.skip_log', 'off', true);
end $$;

create or replace function upsert_budget(p_scope text, p_scope_id text, p_budget_inr numeric) returns budgets
language plpgsql as $$
declare r budgets;
begin
  insert into budgets (scope, scope_id, budget_inr, simulated, source, note) values (p_scope, p_scope_id, p_budget_inr, false, 'app', 'Entered in app')
  on conflict (scope, scope_id) do update set budget_inr = excluded.budget_inr, simulated = false, source = 'app', note = 'Entered in app'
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
    elsif TG_TABLE_NAME in ('sponsor_campaigns', 'partner_opportunities') and not coalesce((n->>'created_in_app')::boolean, false) then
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
create trigger log_renewals after update on renewals for each row execute function log_edit('brand_id');
create trigger log_deliverables after update on deliverables for each row execute function log_edit('id');
create trigger log_opp_tiers after insert or update or delete on opportunity_tiers for each row execute function log_edit('opportunity_id');
create trigger log_opps after insert on partner_opportunities for each row execute function log_edit('opportunity_id');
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
  delete from deliverables where true; delete from renewals where true; delete from opportunity_tiers where true;
  delete from edit_snapshots where true; delete from tasks where true; delete from payments where true; delete from costs where true; delete from budgets where true;
  delete from initiatives where true; delete from sponsor_activations where true; delete from opportunity_history where true;
  delete from partner_opportunities where true; delete from brand_qualification where true; delete from sponsor_interactions where true;
  delete from sponsor_contacts where true; delete from sponsor_campaigns_original where true; delete from sponsor_campaigns where true;
  delete from brands where true; delete from targets where true; delete from event where true;
  delete from field_guide where true; delete from read_me where true;
  perform set_config('sgc.skip_log', 'off', true);
end $$;

-- ---------- renewals and deliverables (post-launch) ----------
-- Renewal list = brands whose opportunity stands confirmed at the end of the 2025 data (the 2025 sponsors).
create or replace function seed_renewals() returns void language plpgsql as $$
begin
  perform skip_edit_log();
  delete from renewals where true;
  insert into renewals (brand_id, status, owner_id, owner_name, note)
  select distinct on (o.brand_id) o.brand_id, 'not contacted', o.owner_id, o.owner_name, null
  from opportunities_asof(data_end_date()) o where o.stage = 'partner_confirmed'
  order by o.brand_id, o.confirmed_value_inr desc;
  perform set_config('sgc.skip_log', 'off', true);
end $$;

create or replace function get_renewals()
returns table (brand_id text, brand_name text, industry text, support_type text, value_2025_inr numeric, activation_linked boolean,
               opportunity_id text, owner_id text, owner_name text, status text, note text, last_interaction_at timestamptz, updated_at timestamptz)
language sql stable as $$
  select r.brand_id, b.brand_name, b.industry, o.support_type, o.confirmed_value_inr,
         exists (select 1 from sponsor_activations a where a.brand_id = r.brand_id),
         o.opportunity_id, r.owner_id, r.owner_name, r.status, r.note,
         (select max(i.occurred_at) from sponsor_interactions i where i.brand_id = r.brand_id), r.updated_at
  from renewals r join brands b on b.brand_id = r.brand_id
  left join lateral (select * from opportunities_asof(data_end_date()) x where x.brand_id = r.brand_id and x.stage = 'partner_confirmed'
                     order by x.confirmed_value_inr desc limit 1) o on true
  order by o.confirmed_value_inr desc nulls last, b.brand_name
$$;

create or replace function update_renewal(p_brand_id text, p_patch jsonb) returns renewals
language plpgsql as $$
declare r renewals;
begin
  update renewals set status = coalesce(p_patch->>'status', status),
    note = case when p_patch ? 'note' then nullif(p_patch->>'note', '') else note end, updated_at = now()
  where brand_id = p_brand_id returning * into r;
  if r.brand_id is null then raise exception 'Brand % is not on the renewal list', p_brand_id; end if;
  return r;
end $$;

-- Deliverables (SIMULATED): logo and social posts for every confirmed sponsor, plus an at-event stall for cash deals.
-- Status is deterministic: every 5th item has no proof yet ('delivered'), every 7th is still 'pending'; the rest have proof logged.
create or replace function seed_deliverables() returns int language plpgsql as $$
declare n int;
begin
  perform skip_edit_log();
  delete from deliverables where true;
  insert into deliverables (opportunity_id, brand_id, item, due_date, status, proof_note, simulated)
  select x.opportunity_id, x.brand_id, x.item, x.due,
         case when x.rn % 7 = 0 then 'pending' when x.rn % 5 = 0 then 'delivered' else 'proof logged' end,
         case when x.rn % 7 = 0 or x.rn % 5 = 0 then null else 'Simulated: ' || x.proof end, true
  from (
    select y.*, row_number() over (order by y.opportunity_id, y.due) rn from (
      select o.opportunity_id, o.brand_id, 'Logo on banners and website' item, date '2025-04-05' due, 'banner photo and site screenshot' proof
      from opportunities_asof(data_end_date()) o where o.stage = 'partner_confirmed'
      union all
      select o.opportunity_id, o.brand_id, 'Two social media posts', date '2025-04-10', 'post links'
      from opportunities_asof(data_end_date()) o where o.stage = 'partner_confirmed'
      union all
      select o.opportunity_id, o.brand_id, 'Stall or activation at the event', date '2025-04-12', 'stall photo and footfall count'
      from opportunities_asof(data_end_date()) o where o.stage = 'partner_confirmed' and o.support_type = 'cash'
    ) y
  ) x;
  get diagnostics n = row_count;
  perform set_config('sgc.skip_log', 'off', true);
  return n;
end $$;

create or replace function list_deliverables(as_of date)
returns table (id bigint, opportunity_id text, brand_id text, brand_name text, item text, due_date date, status text, shown_status text,
               proof_note text, simulated boolean, owner_name text)
language sql stable as $$
  select d.id, d.opportunity_id, d.brand_id, b.brand_name, d.item, d.due_date, d.status,
         case when d.due_date > as_of and d.status <> 'proof logged' then 'upcoming' else d.status end,
         d.proof_note, d.simulated, r.owner_name
  from deliverables d join brands b on b.brand_id = d.brand_id left join renewals r on r.brand_id = d.brand_id
  order by d.due_date, b.brand_name, d.item
$$;

create or replace function update_deliverable(p_id bigint, p_patch jsonb) returns deliverables
language plpgsql as $$
declare r deliverables;
begin
  update deliverables set status = coalesce(p_patch->>'status', status),
    proof_note = case when p_patch ? 'proof_note' then nullif(p_patch->>'proof_note', '') else proof_note end, simulated = false
  where id = p_id returning * into r;
  if r.id is null then raise exception 'Unknown deliverable %', p_id; end if;
  return r;
end $$;

-- After the source tables are loaded: seed every app table.
create or replace function seed_app_data() returns int language plpgsql as $$
declare n int;
begin
  perform seed_settings();
  perform seed_assumptions();
  perform seed_flag_thresholds();
  perform seed_decision_rules();
  perform seed_tiers();
  perform seed_team_roles();
  perform seed_initiatives();
  perform seed_budgets_costs();
  perform seed_renewals();
  perform seed_deliverables();
  perform snapshot_campaigns();
  n := seed_payments();
  perform mark_data_clean();  -- the clean seeded state has a fixed data version (sql/09_ops.sql)
  return n;
end $$;

-- "Reset demo data": undo every app edit, keep the source dataset, keep the edit log (and log the reset itself).
create or replace function reset_demo_data() returns int language plpgsql as $$
declare n int; v_actor text := edit_actor(); v_asof date := edit_as_of();
begin
  perform skip_edit_log();
  delete from edit_snapshots where true;
  delete from tasks where true;
  delete from todo_dismissals where true;
  delete from loop_progress where true;
  delete from opportunity_tiers where true;
  delete from opportunity_history where recorded_by = 'app';
  delete from payments where opportunity_id in (select opportunity_id from partner_opportunities where created_in_app);
  delete from partner_opportunities where created_in_app;
  delete from brand_qualification where recorded_by = 'app';
  delete from deal_details where true;
  delete from brands where brand_id like 'UB%';  -- brands created with a new deal (06_deals.sql)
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

create or replace function list_opportunity_tiers()
returns table (opportunity_id text, tier text, addon boolean, price_inr numeric)
language sql stable as $$ select t.opportunity_id, t.tier, t.addon, ti.price_inr from opportunity_tiers t join tiers ti using (tier) $$;
