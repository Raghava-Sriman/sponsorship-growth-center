-- Sponsorship Growth Center: decision flags (slide 3), pace, forecast, initiatives, budgets, data checks,
-- replay/backtest, what-changed, Monday brief. Every function takes an as-of date and reads thresholds from flag_thresholds.

create or replace function th(p_key text, p_default numeric) returns numeric
language sql stable as $$ select coalesce((select value from flag_thresholds where key = p_key), p_default) $$;

-- Week of the season (week 1 starts on settings.season_start, 15 Jan 2025).
create or replace function season_week(as_of date) returns int
language sql stable as $$ select ((as_of - setting_date('season_start', date '2025-01-15')) / 7) + 1 $$;

-- ---------- target pace ----------
-- Pace at T-k = (2025 deals first confirmed by the event start minus k days) x target / 2025 total (28/25).
-- The curve uses dataset rows only, so it is a fixed 2025 benchmark that app edits do not move.
create or replace function pace_needed(p_days_before int) returns numeric
language sql stable as $$
  select (select count(*) from (
            select opportunity_id, min(effective_at) f from opportunity_history
            where stage = 'partner_confirmed' and recorded_by = 'dataset' group by opportunity_id) c
          where c.f <= event_start() - make_interval(days => greatest(p_days_before, 0)))
         * th('pace_target_total', 28) / nullif(th('pace_base_total', 25), 0)
$$;

create or replace function get_pace(as_of date)
returns table (as_of_date date, days_to_event int, confirmed int, pace_needed numeric, pace_ratio numeric,
               pace_t45 numeric, pace_t30 numeric, target_total numeric, flag text, action text)
language sql stable as $$
  with k as (select ist_date(event_start()) - as_of d),
  v as (
    select k.d, (select partnerships_actual from get_targets(as_of)) c, pace_needed(k.d) p,
           (select partnerships_actual from get_targets(as_of - 7)) c1, pace_needed(k.d + 7) p1 from k
  )
  select as_of, v.d, v.c, round(v.p, 2), round(v.c / nullif(v.p, 0), 4), round(pace_needed(45), 2), round(pace_needed(30), 2),
         th('pace_target_total', 28),
         case when v.p = 0 then 'no data'
              when v.d <= th('pace_stop_days_before', 30) and v.c / v.p < th('pace_change_below', 0.8) then 'stop'
              when v.c / v.p < 1 then 'change'
              when v.c / v.p >= 1 and (th('pace_scale_weeks', 2) < 2 or coalesce(v.c1 / nullif(v.p1, 0), 0) >= 1) then 'scale'
              else 'on target' end,
         case when v.p = 0 then 'No 2025 confirmations yet at this point in the season'
              when v.d <= th('pace_stop_days_before', 30) and v.c / v.p < th('pace_change_below', 0.8) then rule_action('whole_target', 'stop')
              when v.c / v.p < 1 then rule_action('whole_target', 'change')
              when v.c / v.p >= 1 and (th('pace_scale_weeks', 2) < 2 or coalesce(v.c1 / nullif(v.p1, 0), 0) >= 1) then rule_action('whole_target', 'scale')
              else rule_action('whole_target', 'hold') end
  from v
$$;

-- ---------- bet 2: 7-day rule ----------
-- (a) Proposal within 7 days of qualifying. Cohort: currently qualified brands first qualified at least 7 days before the cutoff.
--     Success: a proposal_sent version on any of the brand's opportunities within 7 days of first qualifying. 2025 (20 Apr): 1 of 60.
-- (b) Idle qualified brands (qualified, no opportunity); target 0. Escalate when one has waited 7+ days.
create or replace function seven_day_rate(as_of date) returns table (cohort int, proposed_within int, never_proposed int, rate numeric, median_days numeric)
language sql stable as $$
  with q as (
    select * from qualification_asof(as_of)
    where qualification_status = 'qualified'
      and first_qualified_at <= cutoff(as_of) - make_interval(days => th('sla_days', 7)::int)
  ),
  s as (
    select q.brand_id, q.first_qualified_at,
      (select min(h.effective_at) from opportunity_history h join partner_opportunities po on po.opportunity_id = h.opportunity_id
       where po.brand_id = q.brand_id and h.stage = 'proposal_sent' and h.effective_at < cutoff(as_of)) fp
    from q
  )
  select count(*)::int,
         count(*) filter (where fp <= first_qualified_at + make_interval(days => th('sla_days', 7)::int))::int,
         count(*) filter (where fp is null)::int,
         round(count(*) filter (where fp <= first_qualified_at + make_interval(days => th('sla_days', 7)::int))::numeric / nullif(count(*), 0), 4),
         round((percentile_cont(0.5) within group (order by extract(epoch from (fp - first_qualified_at)) / 86400))::numeric, 1)
  from s
$$;

create or replace function get_seven_day_rule(as_of date)
returns table (cohort int, proposed_within int, never_proposed int, rate numeric, rate_prev_week numeric,
               median_days_to_proposal numeric, idle_qualified int, idle_warm int, idle_over_7_days int, flag text, flag_idle text,
               coverage numeric, flag_coverage text)
language sql stable as $$
  with a as (select * from seven_day_rate(as_of)), b as (select * from seven_day_rate(as_of - 7)),
  i as (select count(*)::int n, count(*) filter (where kind = 'warm')::int w,
               count(*) filter (where days_since_qualified >= th('sla_days', 7))::int late from list_idle_qualified(as_of))
  select a.cohort, a.proposed_within, a.never_proposed, a.rate, b.rate, a.median_days, i.n, i.w, i.late,
         case when a.cohort < th('sla_min_cohort', 15) then 'insufficient data'
              when a.rate >= th('sla_need', 0.8) and i.n = 0 then 'scale'
              when a.rate >= th('sla_escalate_below', 0.5) then 'change'
              when coalesce(b.rate, 1) < th('sla_escalate_below', 0.5) then 'stop'
              else 'change' end,
         case when i.n = 0 then 'ok' else 'change' end,
         round((a.cohort - a.never_proposed)::numeric / nullif(a.cohort, 0), 4),
         case when a.cohort < th('sla_min_cohort', 15) then 'insufficient data'
              when (a.cohort - a.never_proposed)::numeric / a.cohort >= th('sla_coverage_need', 0.9) then 'on target'
              else 'change' end
  from a, b, i
$$;

-- Drill-down for every 7-day and idle count: the brands behind the number and why each is in it.
-- kinds: qualified | no_deal | waiting_7d | eligible | sla_met | sla_missed | eventually_proposed
-- Definitions: qualified = latest qualification is qualified; no_deal = qualified with no deal at all; waiting_7d = no_deal for 7+ days;
-- eligible = qualified 7+ days ago (the SLA denominator); sla_met = first proposal within 7 days of qualifying;
-- eventually_proposed = eligible brands that have reached proposal_sent by the as-of date, on time or late.
create or replace function get_population(as_of date, p_kind text)
returns table (brand_id text, brand_name text, owner_id text, owner_name text, campaign_name text, kind text, qualified_at timestamptz,
               days_since_qualified int, first_proposal_at timestamptz, days_to_proposal numeric, opportunity_id text, why text)
language sql stable as $$
  with q as (select * from qualification_asof(as_of) where qualification_status = 'qualified'),
  s as (
    select q.*, (select min(h.effective_at) from opportunity_history h join partner_opportunities po on po.opportunity_id = h.opportunity_id
                 where po.brand_id = q.brand_id and h.stage = 'proposal_sent' and h.effective_at < cutoff(as_of)) fp,
           (select min(o.opportunity_id) from opportunities_asof(as_of) o where o.brand_id = q.brand_id) opp
    from q
  ),
  t as (
    select s.*, (as_of - ist_date(s.first_qualified_at)) age,
           round((extract(epoch from (s.fp - s.first_qualified_at)) / 86400)::numeric, 1) dtp,
           (s.first_qualified_at <= cutoff(as_of) - make_interval(days => th('sla_days', 7)::int)) eligible,
           (s.fp is not null and s.fp <= s.first_qualified_at + make_interval(days => th('sla_days', 7)::int)) ok
    from s
  )
  select t.brand_id, t.brand_name, t.owner_id, t.owner_name, t.campaign_name, t.kind, t.first_qualified_at, t.age, t.fp, t.dtp, t.opp,
         case p_kind
           when 'qualified' then 'Latest qualification is qualified (since ' || to_char(t.first_qualified_at at time zone 'Asia/Kolkata', 'DD Mon YYYY') || ')'
           when 'no_deal' then 'Qualified ' || t.age || ' days ago and has no deal yet'
           when 'waiting_7d' then 'Qualified ' || t.age || ' days ago, no deal: past the ' || th('sla_days', 7)::int || '-day rule'
           when 'eligible' then 'Qualified ' || t.age || ' days ago, so it counts in the 7-day rule'
           when 'sla_met' then 'First proposal ' || t.dtp || ' days after qualifying'
           when 'sla_missed' then case when t.fp is null then 'Qualified ' || t.age || ' days ago and no proposal yet' else 'First proposal came ' || t.dtp || ' days after qualifying (late)' end
           else 'Reached proposal ' || coalesce(t.dtp::text, '?') || ' days after qualifying' end
  from t
  where case p_kind
          when 'qualified' then true
          when 'no_deal' then t.opp is null
          when 'waiting_7d' then t.opp is null and t.age >= th('sla_days', 7)
          when 'eligible' then t.eligible
          when 'sla_met' then t.eligible and t.ok
          when 'sla_missed' then t.eligible and not t.ok
          when 'eventually_proposed' then t.eligible and t.fp is not null
          else false end
  order by t.first_qualified_at, t.brand_id
$$;

-- Auto-assign rule (bet 2): idle qualified brands go only to ACCOUNT OWNERS (people who own at least one opportunity as of the date),
-- never to a brand-list owner who has no opportunities (Brands stall at the handoff: Kabir owns 126 of 180 brands and no opportunities).
-- Load = open opportunities + open tasks. Brands are assigned one at a time to the lowest load, counting the brands already handed out
-- in the same batch (each becomes an open item). Ties go to the owner with fewer brands owned, then the lowest owner_id (deterministic).
-- Escalate = the brand has waited 7+ days since qualifying. p_kind: 'warm' (default), 'cold' or 'all'.
create or replace function get_rebalance_plan(as_of date, p_kind text default 'warm')
returns table (brand_id text, brand_name text, industry text, kind text, campaign_name text, qualified_at timestamptz, days_waiting int,
               current_owner_id text, current_owner_name text, suggested_owner_id text, suggested_owner_name text,
               owner_open_before int, owner_load_after int, escalate boolean, reason text)
language plpgsql stable as $$
declare r record; o record; best text; prev text; load jsonb := '{}'::jsonb; owned jsonb := '{}'::jsonb; names jsonb := '{}'::jsonb; before jsonb := '{}'::jsonb;
begin
  for o in select w.owner_id, w.owner_name, w.open_opportunities + w.open_tasks as total_load, w.brands_owned from get_owner_workload(as_of) w
           where w.owner_id in (select x.owner_id from opportunities_asof(as_of) x where x.owner_id is not null) loop
    load := load || jsonb_build_object(o.owner_id, o.total_load);
    before := before || jsonb_build_object(o.owner_id, o.total_load);
    owned := owned || jsonb_build_object(o.owner_id, o.brands_owned);
    names := names || jsonb_build_object(o.owner_id, o.owner_name);
  end loop;
  for r in select * from list_idle_qualified(as_of) i
           where coalesce(p_kind, 'warm') = 'all' or i.kind = coalesce(p_kind, 'warm')
           order by i.qualified_at, i.brand_id loop
    -- Continuity first: a brand that had an opportunity before (e.g. a renewal) stays with that opportunity's owner if they are an account owner.
    select x.owner_id into prev from opportunities_asof(as_of) x where x.brand_id = r.brand_id and x.owner_id is not null
      order by x.created_at desc limit 1;
    if prev is not null and load ? prev then best := prev;
    else
      select k into best from jsonb_object_keys(load) k
        order by (load->>k)::int, (owned->>k)::int, k limit 1;
    end if;
    load := jsonb_set(load, array[best], to_jsonb((load->>best)::int + 1));
    brand_id := r.brand_id; brand_name := r.brand_name; industry := r.industry; kind := r.kind; campaign_name := r.campaign_name;
    qualified_at := r.qualified_at; days_waiting := r.days_since_qualified;
    current_owner_id := r.owner_id; current_owner_name := r.owner_name;
    suggested_owner_id := best; suggested_owner_name := names->>best;
    owner_open_before := (before->>best)::int; owner_load_after := (load->>best)::int;
    escalate := r.days_since_qualified >= th('sla_days', 7);
    reason := case when prev is not null and prev = best then 'Continuity: ' || (names->>best) || ' owned this brand''s previous opportunity'
                   else 'Lowest load (open opportunities + open tasks): ' || (names->>best) || ' had ' || (before->>best) || ' open (' || (load->>best) || ' after this batch)' end
              || case when r.owner_id = best then '; stays with the current owner' else '; moved from ' || coalesce(r.owner_name, 'no owner') end
              || case when r.days_since_qualified >= th('sla_days', 7) then '. Waiting ' || r.days_since_qualified || ' days: escalate to the head' else '' end;
    return next;
  end loop;
end $$;

-- ---------- bet 5: inbound data room ----------
-- KPI: new inbound brands per week (first web_inbound touch, Partner Interest Form in 2025), average of the last 2 weeks.
-- Bands (deck slide 3): 2+ a week = scale; 1 to under 2 = change; under 1 a week for 3 weeks = stop.
create or replace function get_inbound_page(as_of date)
returns table (total_inbound int, last_week int, prev_week int, per_week numeric, need numeric, season_week int, flag text, third_week int)
language sql stable as $$
  with f as (
    select brand_id, min(occurred_at) first_at from interactions_asof(as_of) where event_type = 'web_inbound' group by brand_id
  ),
  w as (
    select count(*)::int total,
           count(*) filter (where first_at >= cutoff(as_of - 7))::int lw,
           count(*) filter (where first_at >= cutoff(as_of - 14) and first_at < cutoff(as_of - 7))::int pw,
           count(*) filter (where first_at >= cutoff(as_of - 21) and first_at < cutoff(as_of - 14))::int tw
    from f
  )
  select w.total, w.lw, w.pw, round((w.lw + w.pw) / 2.0, 1), th('inbound_need_per_week', 1), season_week(as_of),
         case when season_week(as_of) < th('inbound_min_weeks', 3) then 'insufficient data'
              when greatest(w.lw, w.pw, w.tw) < th('inbound_need_per_week', 1) then 'stop'
              when (w.lw + w.pw) / 2.0 >= th('inbound_scale_per_week', 2) then 'scale'
              else 'change' end,
         w.tw
  from w
$$;

-- ---------- bet 1: payment terms ----------
-- Cohort: cash deals first confirmed by T-35 (the sign-by date). KPI: share of their signed cash RECEIVED by T-7 (simulated payments).
-- Before T-7 nothing can be received yet, so the read is the share SCHEDULED (due) by T-7, labelled as a leading read.
create or replace function get_payment_terms_kpi(as_of date)
returns table (sign_by_date date, t7_date date, deals int, signed_cash_inr numeric, due_by_t7_inr numeric, received_by_t7_inr numeric,
               measured boolean, share numeric, flag text, matured int, paid_on_time int, on_time_share numeric, flag_on_time text)
language sql stable as $$
  with d as (select event_start() - make_interval(days => assumption_num('sign_by_days_before', 35)::int) sb,
                    event_start() - make_interval(days => th('upfront_measure_days', 7)::int) t7),
  c as (
    select o.opportunity_id, o.confirmed_value_inr v, p.due_date, p.received_at
    from opportunities_asof(as_of) o cross join d left join payments p on p.opportunity_id = o.opportunity_id
    where o.stage = 'partner_confirmed' and o.support_type = 'cash' and o.first_confirmed_at <= d.sb
  ),
  x as (
    select count(*)::int n, coalesce(sum(v), 0) s,
           coalesce(sum(v) filter (where (c.due_date::text || ' 12:00:00+05:30')::timestamptz <= d.t7), 0) due7,
           coalesce(sum(v) filter (where c.received_at <= d.t7 and c.received_at < cutoff(as_of)), 0) rec7,
           cutoff(as_of) > d.t7 measured
    from c, d group by d.t7
  ),
  y as (select x.*, case when x.measured then x.rec7 else x.due7 end / nullif(x.s, 0) sh from x),
  m as (
    select count(*)::int n, count(*) filter (where p.received_at is not null and p.received_at < cutoff(as_of)
                                              and ist_date(p.received_at) <= p.due_date)::int ok
    from payments p join partner_opportunities po on po.opportunity_id = p.opportunity_id
    where p.due_date < as_of and p.invoice_date <= as_of
  )
  select ist_date(d.sb), ist_date(d.t7), coalesce(y.n, 0), coalesce(y.s, 0), coalesce(y.due7, 0), coalesce(y.rec7, 0),
         coalesce(y.measured, cutoff(as_of) > d.t7), round(y.sh, 4),
         case when m.n < th('terms_min_matured', 10) then 'insufficient data'
              when y.sh >= th('upfront_need', 0.85) then 'scale'
              when y.sh >= th('upfront_stop_below', 0.7) then 'change'
              when ist_date(event_start()) - as_of <= th('upfront_stop_days_before', 30) then 'stop'
              else 'change' end,
         m.n, m.ok, round(m.ok::numeric / nullif(m.n, 0), 4),
         case when m.n < th('terms_min_matured', 10) then 'insufficient data'
              when m.ok::numeric / m.n >= th('upfront_need', 0.85) then 'scale'
              when m.ok::numeric / m.n >= th('upfront_stop_below', 0.7) then 'change'
              else 'stop' end
  from d left join y on true cross join m
$$;

-- ---------- whole target: cash received vs the weekly plan ----------
-- Plan curve = the Base scenario's cash before the fest x the share of 2025 cash (simulated, current payment terms) received by the
-- same number of days before the event. Stretch shown alongside.
create or replace function get_cash_plan(as_of date)
returns table (as_of_date date, days_before int, plan_share numeric, plan_base_inr numeric, plan_stretch_inr numeric,
               plan_to_date_inr numeric, received_inr numeric, ratio numeric, flag text)
language sql stable as $$
  with t as (select setting_num('payment_terms_days', 21)::int d),
  c as (select ((ist_date(o.first_confirmed_at) + t.d)::text || ' 12:00:00+05:30')::timestamptz paid, o.confirmed_value_inr v
        from opportunities_asof(data_end_date()) o, t where o.stage = 'partner_confirmed' and o.support_type = 'cash'),
  k as (select ist_date(event_start()) - as_of kd),
  s as (select (select coalesce(sum(v), 0) from c, k where c.paid <= event_start() - make_interval(days => greatest(k.kd, 0)))
               / nullif((select sum(v) from c where c.paid <= event_start()), 0) share from k),
  p as (select max(collected_inr) filter (where scenario = 'Base') b, max(collected_inr) filter (where scenario = 'Stretch') st from plan_scenarios()),
  r as (select received_before_event_inr rec from get_cash_position(as_of))
  select as_of, k.kd, round(s.share, 4), round(p.b, 0), round(p.st, 0), round(p.b * s.share, 0), r.rec,
         round(r.rec / nullif(p.b * s.share, 0), 4),
         case when coalesce(p.b * s.share, 0) = 0 then 'no data'
              when k.kd <= th('pace_stop_days_before', 30) and r.rec / (p.b * s.share) < th('pace_change_below', 0.8) then 'stop'
              when r.rec / (p.b * s.share) < 1 then 'change'
              else 'on target' end
  from k, s, p, r
$$;

-- ---------- decision flags (slide 3) ----------
-- Bands and wording come from decision_rules (deck slide 3, word for word). Bands never overlap.
-- "insufficient data" until each bet's minimum evidence is met (decision_rules.min_evidence; the numbers are editable thresholds).
-- priority: lower = more urgent; used for the top recommended action.
create or replace function get_decision_flags(as_of date)
returns table (key text, bet text, rule text, metric text, need text, threshold text, flag text, action text, priority int, review_mode boolean)
language sql stable as $$
  with rm as (select is_review_mode(as_of) r),
  pace as (select * from get_pace(as_of)),
  cp as (select * from get_cash_plan(as_of)),
  warm as (select * from get_warm_intake(as_of) order by week_ending desc limit 2),
  wagg as (select max(new_warm_brands) mx, min(new_warm_brands) mn,
                  (array_agg(new_warm_brands order by week_ending desc))[1] latest,
                  string_agg('week to ' || to_char(week_ending, 'DD Mon YYYY') || ': ' || new_warm_brands, ', ' order by week_ending) txt from warm),
  mt as (select meeting_held_brands m, prospects p from get_funnel(as_of, null, null, 'warm')),
  pt as (select * from get_payment_terms_kpi(as_of)),
  sd as (select * from get_seven_day_rule(as_of)),
  inb as (select * from get_inbound_page(as_of)),
  ad as (
    select count(*) filter (where t.opportunity_id is not null)::int tiered, count(*) filter (where t.addon)::int addons,
           (select round(avg(confirmed_value_inr), 0) from opportunities_asof(as_of) where stage = 'partner_confirmed' and support_type = 'cash') avg_deal
    from opportunities_asof(as_of) o left join opportunity_tiers t on t.opportunity_id = o.opportunity_id
    where o.ever_proposal
  ),
  rows as (
    select 'pace' key, (select bet from decision_rules where key = 'whole_target') bet, 'Deals confirmed vs pace (2025 curve x 28/25)' rule,
           p.confirmed || ' confirmed vs ' || round(p.pace_needed, 1) || ' needed by now (' || round(coalesce(p.pace_ratio, 0) * 100) || '% of pace); milestones: '
             || round(p.pace_t45) || ' by T-45, ' || round(p.pace_t30) || ' by T-30' metric,
           (select need from decision_rules where key = 'whole_target') need, rule_bands('whole_target') threshold, p.flag,
           rule_action('whole_target', case when p.flag in ('scale', 'change', 'stop') then p.flag else 'hold' end) action,
           case p.flag when 'stop' then 1 when 'change' then 5 else 50 end priority, 'whole_target' rkey
    from pace p
    union all
    select 'cash_plan', 'Whole target', 'Cash received before the fest vs the weekly plan (simulated payments)',
           '₹' || to_char(c.received_inr / 100000.0, 'FM990.0') || 'L received vs ₹' || to_char(c.plan_to_date_inr / 100000.0, 'FM990.0')
             || 'L planned by now (' || round(coalesce(c.ratio, 0) * 100) || '%); plan by the fest ₹' || to_char(c.plan_base_inr / 100000.0, 'FM990.0')
             || 'L base, ₹' || to_char(c.plan_stretch_inr / 100000.0, 'FM990.0') || 'L stretch',
           '100% of the weekly cash plan', rule_bands('whole_target'), c.flag,
           rule_action('whole_target', case when c.flag in ('change', 'stop') then c.flag else 'hold' end),
           case c.flag when 'stop' then 2 when 'change' then 6 else 51 end, 'whole_target'
    from cp c
    union all
    select 'payment_terms', 'Bet 1 Payment terms', 'At T-30: value of signed cash scheduled (due) before T-7 (simulated payments)',
           pt.deals || ' cash deals signed by T-35 (' || to_char(pt.sign_by_date, 'DD Mon YYYY') || '), ₹' || to_char(pt.signed_cash_inr / 100000.0, 'FM990.0') || 'L; '
             || case when pt.measured then round(coalesce(pt.share, 0) * 100) || '% received by T-7 (' || to_char(pt.t7_date, 'DD Mon YYYY') || ')'
                     else round(coalesce(pt.share, 0) * 100) || '% scheduled (due) by T-7 (' || to_char(pt.t7_date, 'DD Mon YYYY') || ')' end
             || '; ' || pt.matured || ' invoices matured so far',
           (select need from decision_rules where key = 'payment_terms'), rule_bands('payment_terms'), pt.flag,
           rule_action('payment_terms', pt.flag),
           case pt.flag when 'stop' then 2 when 'change' then 7 else 45 end, 'payment_terms'
    from pt
    union all
    select 'payment_on_time', 'Bet 1 Payment terms', 'During collection: invoices paid on time (simulated payments)',
           pt.paid_on_time || ' of ' || pt.matured || ' matured invoices paid by their due date'
             || case when pt.matured > 0 then ' (' || round(coalesce(pt.on_time_share, 0) * 100) || '%)' else '' end,
           (select need from decision_rules where key = 'payment_terms'), rule_bands('payment_terms'), pt.flag_on_time,
           rule_action('payment_terms', pt.flag_on_time),
           case pt.flag_on_time when 'stop' then 3 when 'change' then 7 else 47 end, 'payment_terms'
    from pt
    union all
    select 'seven_day', 'Bet 2 7-day rule', 'Proposal sent within 7 days of qualifying',
           s.proposed_within || ' of ' || s.cohort || ' (' || round(coalesce(s.rate, 0) * 100) || '%) brands qualified 7+ days ago; median ' || coalesce(s.median_days_to_proposal::text, '-')
             || ' days to proposal; ' || s.idle_qualified || ' idle qualified brands',
           (select need from decision_rules where key = 'seven_day'), rule_bands('seven_day'), s.flag, rule_action('seven_day', s.flag),
           case s.flag when 'stop' then 3 when 'change' then 6 else 42 end, 'seven_day'
    from sd s
    union all
    select 'seven_day_coverage', 'Bet 2 7-day rule', 'Coverage: qualified brands that get a proposal (any time)',
           (s.cohort - s.never_proposed) || ' of ' || s.cohort || ' (' || round(coalesce(s.coverage, 0) * 100) || '%) brands qualified 7+ days ago',
           '90%', rule_bands('seven_day'), s.flag_coverage,
           rule_action('seven_day', case when s.flag_coverage = 'on target' then 'hold' else s.flag_coverage end),
           case s.flag_coverage when 'change' then 7 else 44 end, 'seven_day'
    from sd s
    union all
    select 'idle_qualified', 'Bet 2 7-day rule', 'Idle qualified brands (qualified, no opportunity); target 0',
           s.idle_qualified || ' idle (' || s.idle_warm || ' warm); ' || s.idle_over_7_days || ' waiting 7+ days',
           '0', rule_bands('seven_day'), s.flag_idle,
           rule_action('seven_day', case when s.flag_idle = 'ok' then 'hold' else s.flag_idle end),
           case s.flag_idle when 'change' then 4 else 43 end, 'seven_day'
    from sd s
    union all
    select 'warm_intros', 'Bet 3 Warm-intro engine', 'New warm brands per week -> decision-maker meetings',
           w.txt || '; ' || mt.m || ' of ' || mt.p || ' warm brands had a meeting',
           (select need from decision_rules where key = 'warm_intros'), rule_bands('warm_intros'), wf.f, rule_action('warm_intros', wf.f),
           case wf.f when 'stop' then 3 when 'change' then 8 else 40 end, 'warm_intros'
    from wagg w, mt, lateral (select case when season_week(as_of) < th('warm_min_weeks', 2) or mt.p < th('warm_min_asks', 10) then 'insufficient data'
                                          when w.mn >= th('warm_need_per_week', 2) then 'scale'
                                          when w.latest < th('warm_stop_below', 1) and season_week(as_of) >= th('warm_stop_by_week', 4) then 'stop'
                                          else 'change' end f) wf
    union all
    select 'addons', 'Bet 4 Outcome add-ons', 'Share of proposals with a +₹50,000 outcome add-on; guardrail: average cash deal >= ₹1.0L',
           a.addons || ' of ' || a.tiered || ' proposals with a 2026 tier have an add-on; average cash deal ₹' || to_char(coalesce(a.avg_deal, 0), 'FM99,99,999')
             || case when a.tiered = 0 then ' (2025 data records no tiers or add-ons)' else '' end,
           (select need from decision_rules where key = 'addons'), rule_bands('addons'), af.f, rule_action('addons', af.f),
           case af.f when 'insufficient data' then 70 when 'stop' then 9 else 20 end, 'addons'
    from ad a, lateral (select case when a.tiered < th('addon_min_offers', 15) then 'insufficient data'
                                    when a.addons::numeric / a.tiered < th('addon_stop_below', 0.1) or coalesce(a.avg_deal, 0) < th('addon_avg_deal_floor', 100000) then 'stop'
                                    when a.addons::numeric / a.tiered >= th('addon_need', 0.25) then 'scale'
                                    else 'change' end f) af
    union all
    select 'renewal_check', 'Renewal check (inside Bet 3)', 'Share of the 2025 sponsors who requalified',
           rn.requal || ' of ' || rn.sponsors || ' 2025 sponsors requalified (' || rn.asks || ' renewal asks so far)',
           (select need from decision_rules where key = 'renewal_check'), rule_bands('renewal_check'), rf.f,
           case when rf.f = 'scale' then 'Keep the renewal pitch' when rf.f = 'change' then 'Change the renewal pitch' when rf.f = 'stop' then 'Escalate'
                when rf.f = 'insufficient data' then 'Not enough evidence yet: needs ' || (select min_evidence from decision_rules where key = 'renewal_check') else 'Hold' end,
           case rf.f when 'stop' then 11 when 'change' then 12 else 48 end, 'renewal_check'
    from (select count(*)::int sponsors, count(*) filter (where status <> 'not contacted')::int asks,
                 count(*) filter (where status in ('in talks', 'renewed'))::int requal from renewals) rn,
         lateral (select case when rn.asks < th('renewal_min_asks', 12) then 'insufficient data'
                              when rn.requal::numeric / nullif(rn.sponsors, 0) >= th('renewal_keep', 0.50) then 'scale'
                              when rn.requal::numeric / nullif(rn.sponsors, 0) >= th('renewal_change', 0.25) then 'change'
                              else 'stop' end f) rf
    union all
    select 'inbound_page', 'Bet 5 Inbound data room', 'New inbound brands per week -> meeting rate',
           n.last_week || ' last week, ' || n.prev_week || ' the week before, ' || n.third_week || ' the week before that (' || n.per_week || ' a week); '
             || n.total_inbound || ' inbound brands so far; season week ' || n.season_week,
           (select need from decision_rules where key = 'inbound_page'), rule_bands('inbound_page'), n.flag, rule_action('inbound_page', n.flag),
           case n.flag when 'stop' then 9 when 'change' then 10 else 46 end, 'inbound_page'
    from inb n
  )
  select r.key, r.bet, r.rule, r.metric, r.need, r.threshold, r.flag,
         case when rm.r then 'Review mode: results only' else r.action end, r.priority, rm.r
  from rows r, rm order by r.priority, r.key
$$;

-- Top recommended action for the date (most urgent flag). Empty in review mode.
create or replace function get_top_action(as_of date)
returns table (key text, bet text, flag text, action text)
language sql stable as $$
  select key, bet, flag, action from get_decision_flags(as_of)
  where not review_mode and flag in ('stop', 'escalate', 'change') order by priority limit 1
$$;

-- ---------- forecast to event day: ONE engine ----------
-- Every forecast number in the app (command center, Pipeline, Replay backtest, Plan comparison, top actions, Monday brief, the analyst)
-- comes from get_forecast_deals, one row per open deal:
--   p(close)            = (wins + k x prior) / (closed + k) per channel kind and stage, k = forecast_k (5), prior = forecast_prior (0.60, the deck's
--                         Base close rate). Basis: deals closed (confirmed, lost, withdrawn) by the as-of date that had reached the stage;
--                         deals opened in the app are not part of the basis.
--   time factor         = of the historical deals at that stage that were confirmed (before the as-of date) and took longer than this deal has
--                         already spent in the stage, the share confirmed within the days left to the event; smoothed with one pseudo-deal at 0.5
--                         (a deal stalled longer than every past win drops toward 0.5).
--   p(close by event)   = p(close) x time factor. New in-app opportunities use close_rate_new (the Plan page's 0.50 [A]) as p(close).
--   expected cash       = p(close by event) x cash value x P(payment lands before the event | expected sign date + payment terms).
--                         In-kind deals never count toward cash.
-- Raw history (wins / closed) is returned only as raw_rate / raw_basis, for the "raw history" details.
drop function if exists get_stage_close_rates();
drop function if exists get_stage_close_rates(date);
drop function if exists get_forecast_stages(date);

create or replace function forecast_basis(as_of date)
returns table (kind text, stage text, closed_deals int, confirmed_deals int, raw_rate numeric, p_close numeric, win_days numeric[])
language sql stable as $$
  with st as (select unnest(array['prospecting','contacted','proposal_sent','negotiating']) stage),
  k as (select unnest(array['warm','cold']) kind),
  o as (select x.opportunity_id, coalesce(x.kind, 'warm') kind, x.stage, x.first_confirmed_at
        from opportunities_asof(as_of) x join partner_opportunities po on po.opportunity_id = x.opportunity_id
        where x.stage in ('partner_confirmed', 'lost', 'withdrawn') and not po.created_in_app),
  r as (select h.opportunity_id, h.stage, min(h.effective_at) reached_at from opportunity_history h where h.effective_at < cutoff(as_of) group by 1, 2),
  b as (select o.kind, r.stage, (o.stage = 'partner_confirmed') won,
               case when o.stage = 'partner_confirmed' then extract(epoch from (o.first_confirmed_at - r.reached_at)) / 86400 end days
        from o join r on r.opportunity_id = o.opportunity_id),
  per as (select st.stage, k.kind, count(b.stage)::int n, count(*) filter (where b.won)::int w,
                 array_remove(array_agg(round(b.days::numeric, 2) order by b.days), null) d
          from st cross join k left join b on b.stage = st.stage and b.kind = k.kind group by st.stage, k.kind)
  select kind, stage, n, w, round(w::numeric / nullif(n, 0), 4),
         round((w + th('forecast_k', 5) * th('forecast_prior', 0.60)) / (n + th('forecast_k', 5)), 4), d
  from per
$$;

-- Stage factor [A]: how far along the deal is (prospecting 0.60, contacted 0.70, proposal sent 0.85, negotiating 0.95). Editable in flag_thresholds.
create or replace function stage_factor(p_stage text) returns numeric
language sql stable as $$
  select th('stage_factor_' || p_stage, case p_stage when 'prospecting' then 0.60 when 'contacted' then 0.70 when 'proposal_sent' then 0.85 else 0.95 end)
$$;

-- Payment scenario [A]: share of invoices collected before the event. Default 1.0 = the 2025 replay (paid on the due date).
-- A what-if (97% on time, partial and late shares) is applied by the Collections and Plan pages; "Save as default" writes these settings.
create or replace function pay_eff() returns numeric
language sql stable as $$
  select least(1, greatest(0, setting_num('pay_on_time_prob', 1.0) + setting_num('pay_partial_share', 0) * setting_num('pay_partial_fraction', 0.5)))
$$;

-- The deck / PRD forecast formula as one pure function (PRD controlled fixture):
-- verified receipts + unpaid signed balance x p(paid on time) + open value x p(close in time) x p(paid on time | closed).
create or replace function forecast_cash_formula(p_receipts numeric, p_unpaid_signed numeric, p_pay_signed numeric,
                                                 p_open_value numeric, p_close numeric, p_pay_open numeric) returns numeric
language sql immutable as $$
  select p_receipts + p_unpaid_signed * p_pay_signed + p_open_value * p_close * p_pay_open
$$;

create or replace function get_forecast_deals(as_of date)
returns table (opportunity_id text, opportunity_name text, brand_id text, brand_name text, owner_id text, owner_name text, kind text, stage text,
               support_type text, value_inr numeric, cash_value_inr numeric, is_new boolean, p_close numeric, time_factor numeric,
               p_close_by_event numeric, raw_rate numeric, raw_basis text, expected_sign_date date, p_pay_before_event numeric,
               expected_value_inr numeric, expected_cash_before_event_inr numeric, method text,
               shrunk_rate numeric, stage_factor numeric)
language sql stable as $$
  with ev as (select ist_date(event_start()) e, setting_num('payment_terms_days', 21)::int terms),
  o as (select x.*, po.created_in_app is_new, dd.expected_sign_date esd
        from opportunities_asof(as_of) x join partner_opportunities po on po.opportunity_id = x.opportunity_id
        left join deal_details dd on dd.opportunity_id = x.opportunity_id where x.is_open),
  fb as (select * from forecast_basis(as_of)),
  j as (
    select o.*, ev.e, ev.terms, greatest(ev.e - as_of, 0) dleft, fb.closed_deals, fb.confirmed_deals, fb.raw_rate hist_raw, fb.p_close hist_p, fb.win_days,
           coalesce((select value from assumptions where key = 'close_rate_new'), 0.50) cn
    from o cross join ev left join fb on fb.kind = coalesce(o.kind, 'warm') and fb.stage = o.stage
  ),
  m as (
    -- s = days the deal has already spent in its current stage; only past wins that took longer than s say anything about it.
    select j.*, greatest(coalesce(j.days_since_change, 0), 0) s,
      case when j.is_new then j.cn else coalesce(j.hist_p, th('forecast_prior', 0.60)) * stage_factor(j.stage) end pc,
      case when j.dleft <= 0 then 0
           else (coalesce((select count(*) filter (where x > greatest(coalesce(j.days_since_change, 0), 0) and x <= greatest(coalesce(j.days_since_change, 0), 0) + j.dleft) from unnest(j.win_days) x), 0) + 0.5)
                / (coalesce((select count(*) filter (where x > greatest(coalesce(j.days_since_change, 0), 0)) from unnest(j.win_days) x), 0) + 1) end tf,
      coalesce(j.esd, case when j.dleft > 0 then as_of + ceil(coalesce(
           (select percentile_cont(0.5) within group (order by x - greatest(coalesce(j.days_since_change, 0), 0)) from unnest(j.win_days) x
             where x > greatest(coalesce(j.days_since_change, 0), 0) and x <= greatest(coalesce(j.days_since_change, 0), 0) + j.dleft), j.dleft / 2.0))::int end) sign_date
    from j
  ),
  pp as (
    select m.*,
      case when m.esd is not null then case when m.esd + m.terms <= m.e - 1 then 1 else 0 end
           when not exists (select 1 from unnest(m.win_days) x where x > m.s and x <= m.s + m.dleft)
             then case when as_of + m.terms <= m.e - 1 then 1 else 0 end
           else (select count(*) filter (where x > m.s and x <= m.s + m.dleft and as_of + ceil(x - m.s)::int + m.terms <= m.e - 1)::numeric
                        / count(*) filter (where x > m.s and x <= m.s + m.dleft) from unnest(m.win_days) x) end ppay
    from m
  )
  select pp.opportunity_id, pp.opportunity_name, pp.brand_id, pp.brand_name, pp.owner_id, pp.owner_name, coalesce(pp.kind, 'warm'), pp.stage, pp.support_type,
         pp.proposed_value_inr, case when pp.support_type = 'cash' then pp.proposed_value_inr else 0 end, pp.is_new,
         round(pp.pc, 4), round(pp.tf, 4), round(pp.pc * pp.tf, 4), pp.hist_raw,
         case when pp.is_new then 'raw history: none (opened in the app); modelled with the Plan page new-opportunity rate ' || pp.cn || ' [A]'
              else 'raw history: ' || coalesce(pp.kind, 'warm') || ' ' || pp.stage || ', ' || coalesce(pp.confirmed_deals, 0) || ' of ' || coalesce(pp.closed_deals, 0) || ' closed deals confirmed' end,
         pp.sign_date, round(pp.ppay * pay_eff(), 4), round(pp.pc * pp.tf * pp.proposed_value_inr, 2),
         round(pp.pc * pp.tf * case when pp.support_type = 'cash' then pp.proposed_value_inr else 0 end * pp.ppay * pay_eff(), 2),
         'p(close in time) = shrunk rate x stage factor x time factor. Shrunk rate = (wins + ' || th('forecast_k', 5) || ' x ' || th('forecast_prior', 0.60) || ') / (closed + ' || th('forecast_k', 5) || ') per channel and stage, history before the as-of date only; stage factor [A] prospecting 0.60, contacted 0.70, proposal sent 0.85, negotiating 0.95; time factor = share of past wins at that stage confirmed within the days left. Cash = value x p(close in time) x p(paid on time).',
         case when pp.is_new then null else round(pp.hist_p, 4) end, case when pp.is_new then null else stage_factor(pp.stage) end
  from pp
$$;

-- Same engine, per channel kind and stage (rows for every stage, plus "new" for opportunities opened in the app).
create or replace function get_forecast_stages(as_of date)
returns table (stage text, kind text, open_opportunities int, open_value_inr numeric, open_cash_value_inr numeric, close_rate numeric, rate_basis text,
               expected_deals numeric, expected_value_inr numeric, expected_cash_inr numeric, raw_rate numeric, time_factor numeric)
language sql stable as $$
  with d as (select *, case when is_new then 'new' else kind end k from get_forecast_deals(as_of)),
  fb as (select * from forecast_basis(as_of)),
  g as (select fb.stage, fb.kind k, fb.p_close, fb.raw_rate, fb.closed_deals n, fb.confirmed_deals w from fb
        union all select distinct d.stage, 'new', null::numeric, null::numeric, 0, 0 from d where d.is_new)
  select g.stage, g.k, count(d.opportunity_id)::int, coalesce(sum(d.value_inr), 0), coalesce(sum(d.cash_value_inr), 0),
         coalesce(g.p_close, max(d.p_close)),
         case when g.k = 'new' then 'new in-app opportunities: Plan page new-opportunity rate ' || coalesce(max(d.p_close), 0.5) || ' [A]'
              else '(' || g.w || ' wins + ' || th('forecast_k', 5) || ' x ' || th('forecast_prior', 0.60) || ') / (' || g.n || ' closed + ' || th('forecast_k', 5) || ') = ' || g.p_close end,
         round(coalesce(sum(d.p_close_by_event), 0), 2), round(coalesce(sum(d.expected_value_inr), 0), 2), round(coalesce(sum(d.expected_cash_before_event_inr), 0), 2),
         g.raw_rate, round(avg(d.time_factor), 4)
  from g left join d on d.stage = g.stage and d.k = g.k
  group by g.stage, g.k, g.p_close, g.raw_rate, g.n, g.w
  order by case when g.k = 'new' then 1 else 0 end, array_position(array['prospecting','contacted','proposal_sent','negotiating'], g.stage), g.k
$$;

-- The modelled close rate next to the raw history, per channel kind and stage (the "raw history" details panel).
create or replace function get_stage_close_rates(as_of date)
returns table (kind text, stage text, closed_deals int, confirmed_deals int, close_rate numeric, rate_basis text, raw_rate numeric)
language sql stable as $$
  select kind, stage, closed_deals, confirmed_deals, p_close,
         '(' || confirmed_deals || ' wins + ' || th('forecast_k', 5) || ' x ' || th('forecast_prior', 0.60) || ') / (' || closed_deals || ' closed + ' || th('forecast_k', 5) || ')',
         raw_rate
  from forecast_basis(as_of)
  order by array_position(array['prospecting','contacted','proposal_sent','negotiating'], stage), kind
$$;

-- Totals from the same engine. Cash before the fest = cash already scheduled before the event (confirmed deals, simulated payment terms)
-- + the expected cash of open deals. Gaps are against the Plan page's Base and Stretch.
create or replace function get_forecast(as_of date)
returns table (as_of_date date, confirmed int, expected_new_deals numeric, projected_confirmed numeric, target numeric,
               projected_vs_target numeric, confirmed_value_inr numeric, expected_new_value_inr numeric, projected_value_inr numeric,
               cash_due_before_event_inr numeric, expected_new_cash_inr numeric, new_deals_can_pay_before_event boolean,
               projected_cash_before_event_inr numeric, plan_2025_lakh numeric, plan_base_lakh numeric, plan_stretch_lakh numeric, note text,
               coverage numeric, weighted_pipeline_deals numeric, plan_low_lakh numeric,
               received_inr numeric, gap_vs_base_inr numeric, gap_vs_stretch_inr numeric, method text,
               signed_unpaid_inr numeric, pay_share numeric, expected_new_cash_at_full_inr numeric)
language sql stable as $$
  with t as (select * from get_targets(as_of)),
  f as (select * from get_funnel(as_of)),
  s as (select coalesce(sum(p_close_by_event), 0) d, coalesce(sum(expected_value_inr), 0) v, coalesce(sum(expected_cash_before_event_inr), 0) c,
               bool_or(p_pay_before_event > 0) can_pay from get_forecast_deals(as_of)),
  c as (select * from get_cash_position(as_of)),
  u as (select coalesce(sum(greatest(p.invoice_amount_inr - rcpt_gross(p.id, as_of), 0)), 0) unpaid
        from payments p where p.invoice_date <= as_of and (p.due_date::text || ' 12:00:00+05:30')::timestamptz <= event_start()),
  pl as (select max(collected_inr) filter (where scenario = 'Base') base_inr, max(collected_inr) filter (where scenario = 'Stretch') stretch_inr,
                max(collected_lakh) filter (where scenario = '2025') p25, max(collected_lakh) filter (where scenario = 'Base') pb,
                max(collected_lakh) filter (where scenario = 'Stretch') ps, max(collected_lakh) filter (where scenario = 'Low') plo from plan_scenarios())
  select as_of, t.partnerships_actual, round(s.d, 2), round(t.partnerships_actual + s.d, 1), t.partnerships_goal,
         round((t.partnerships_actual + s.d) / nullif(t.partnerships_goal, 0), 4),
         f.confirmed_value_inr, round(s.v, 0), round(f.confirmed_value_inr + s.v, 0),
         round(c.received_before_event_inr + u.unpaid * pay_eff(), 2), round(s.c, 0), coalesce(s.can_pay, false),
         round(forecast_cash_formula(c.received_before_event_inr, u.unpaid, pay_eff(), 0, 0, 0) + s.c, 0), pl.p25, pl.pb, pl.ps,
         'One engine: p(close in time) = (wins + 5 x 0.60) / (closed + 5) per channel and stage x stage factor [A] x time factor; new in-app deals 0.50 [A]; cash x P(paid on time); in-kind never counts as cash.',
         round((t.partnerships_actual + s.d) / nullif(t.partnerships_goal, 0), 4), round(s.d, 2), pl.plo,
         c.received_before_event_inr, round(pl.base_inr - (c.received_before_event_inr + u.unpaid * pay_eff() + s.c), 0), round(pl.stretch_inr - (c.received_before_event_inr + u.unpaid * pay_eff() + s.c), 0),
         'forecast cash = verified receipts before the event + unpaid signed balance x p(paid on time) + open value x p(close in time) x p(paid on time); p(close in time) = shrunk rate x stage factor x time factor',
         u.unpaid, pay_eff(), round(s.c / nullif(pay_eff(), 0), 0)
  from t, f, s, c, u, pl
$$;

-- Weekly cash pace vs plan: verified cash received in the 7 days to the as-of date, against the weekly amount still needed to reach the
-- Plan page Base (2026 comparison [A]) by the event. "Not applicable" (null) once the event has started or when nothing is needed.
create or replace function get_cash_pace(as_of date)
returns table (as_of_date date, received_7d_inr numeric, received_before_event_inr numeric, base_inr numeric, weeks_left numeric,
               needed_per_week_inr numeric, pace_pct numeric, status text)
language sql stable as $$
  with e as (select ist_date(event_start()) ev),
  c as (select * from get_cash_position(as_of)),
  b as (select max(collected_inr) base from plan_scenarios() where scenario = 'Base'),
  w as (select coalesce(sum(rcpt_gross(p.id, as_of, event_start()) - rcpt_gross(p.id, as_of - 7, event_start())), 0) r7 from payments p where p.invoice_date <= as_of)
  select as_of, w.r7, c.received_before_event_inr, b.base, round(greatest(e.ev - as_of, 0) / 7.0, 2),
         case when e.ev - as_of > 0 then round(greatest(b.base - c.received_before_event_inr, 0) / ((e.ev - as_of) / 7.0), 0) end,
         case when e.ev - as_of > 0 and b.base - c.received_before_event_inr > 0
              then round(w.r7 / (greatest(b.base - c.received_before_event_inr, 0) / ((e.ev - as_of) / 7.0)), 4) end,
         case when e.ev - as_of <= 0 then 'not applicable: the event has started'
              when b.base - c.received_before_event_inr <= 0 then 'not applicable: Base already reached' else 'ok' end
  from e, c, b, w
$$;

-- Cash target: attainment and gap against the saved target (setting, default Stretch Rs 28.3L) or a what-if target that is never saved.
create or replace function get_cash_target(as_of date, p_target numeric default null)
returns table (as_of_date date, target_inr numeric, target_source text, received_before_event_inr numeric, forecast_cash_inr numeric,
               attainment_received numeric, attainment_forecast numeric, gap_to_target_inr numeric, still_needed_from_receipts_inr numeric)
language sql stable as $$
  with c as (select * from get_cash_position(as_of)), f as (select * from get_forecast(as_of)),
  t as (select coalesce(p_target, setting_num('cash_target_inr', 2830000)) v,
               case when p_target is not null then 'what-if target (not saved)' when exists (select 1 from settings where key = 'cash_target_inr') then 'saved target [A]' else 'default: Stretch [A]' end src)
  select as_of, t.v, t.src, c.received_before_event_inr, f.projected_cash_before_event_inr,
         round(c.received_before_event_inr / nullif(t.v, 0), 4), round(f.projected_cash_before_event_inr / nullif(t.v, 0), 4),
         greatest(t.v - f.projected_cash_before_event_inr, 0), greatest(t.v - c.received_before_event_inr, 0)
  from c, f, t
$$;

-- ---------- review mode summary (after the event) ----------
create or replace function get_review_summary(as_of date)
returns table (review_mode boolean, confirmed int, target numeric, confirmed_value_inr numeric, never_closed_inr numeric,
               never_closed_deals int, received_before_event_inr numeric, signed_cash_inr numeric)
language sql stable as $$
  select is_review_mode(as_of), t.partnerships_actual, t.partnerships_goal, f.confirmed_value_inr, f.open_pipeline_inr,
         f.open_opportunities, c.received_before_event_inr, c.signed_cash_inr
  from get_targets(as_of) t, get_funnel(as_of) f, get_cash_position(as_of) c
$$;

-- ---------- findings ----------
-- Cold opportunities opened for brands that had never been qualified (by the date).
create or replace function get_cold_unqualified(as_of date)
returns table (cold_opportunities int, never_qualified int)
language sql stable as $$
  select count(*)::int,
         count(*) filter (where not exists (
           select 1 from brand_qualification q where q.brand_id = o.brand_id and q.qualification_status = 'qualified' and q.effective_at < cutoff(as_of)))::int
  from opportunities_asof(as_of) o where o.kind = 'cold'
$$;

-- Warm and cold prospect counts overlap: brands touched by both kinds of campaign.
create or replace function get_kind_overlap(as_of date)
returns table (warm_prospects int, cold_prospects int, warm_plus_cold int, total_prospects int, both_kinds int)
language sql stable as $$
  with r as (
    select i.brand_id, campaign_kind(c.channel) k from interactions_asof(as_of) i
    join sponsor_campaigns c on c.sponsor_campaign_id = i.sponsor_campaign_id
    where i.event_type in ('outreach_sent','introduction_received','web_inbound')
  )
  select count(distinct brand_id) filter (where k = 'warm')::int, count(distinct brand_id) filter (where k = 'cold')::int,
         (count(distinct brand_id) filter (where k = 'warm') + count(distinct brand_id) filter (where k = 'cold'))::int,
         count(distinct brand_id)::int,
         (select count(*) from (select brand_id from r group by brand_id having count(distinct k) = 2) x)::int
  from r
$$;

-- ---------- initiatives ----------
create or replace function get_initiatives(as_of date)
returns table (id text, bet_no int, name text, description text, score_lakh numeric, confidence text, hours_budget numeric,
               owner_id text, owner_name text, kpi text, need text, current_value text, flag text, action text,
               open_tasks int, done_tasks int, budget_inr numeric, cost_inr numeric,
               kpi2 text, need2 text, current_value2 text, flag2 text, stop_rule text, budget_source text,
               owner_role text, mechanism text, standalone_lakh numeric, confidence_weight numeric, action2 text, flag_key text)
language sql stable as $$
  with f as (select * from get_decision_flags(as_of)), pb as (select * from plan_bets())
  select i.id, i.bet_no, i.name, i.description, i.score_lakh, i.confidence, i.hours_budget, i.owner_id, i.owner_name, i.kpi, i.need,
         f.metric, f.flag, f.action,
         (select count(*) from tasks t where t.initiative_id = i.id and t.status <> 'done')::int,
         (select count(*) from tasks t where t.initiative_id = i.id and t.status = 'done')::int,
         (select budget_inr from budgets b where b.scope = 'initiative' and b.scope_id = i.id),
         (select coalesce(sum(amount_inr), 0) from costs c where c.scope = 'initiative' and c.scope_id = i.id),
         i.kpi2, i.need2, f2.metric, f2.flag, i.stop_rule,
         (select source from budgets b where b.scope = 'initiative' and b.scope_id = i.id),
         i.owner_role, i.mechanism, (select adds_lakh from pb where pb.id = i.id), (select confidence from pb where pb.id = i.id), f2.action, i.flag_key
  from initiatives i left join f on f.key = i.flag_key left join f f2 on f2.key = i.flag_key2
  order by i.bet_no
$$;

create or replace function get_considered_bets()
returns table (id text, name text, score numeric, evidence text, reason text)
language sql stable as $$ select id, name, score, evidence, reason from considered_bets order by sort_order
$$;

-- ---------- budgets ----------
create or replace function get_budget_summary(as_of date)
returns table (scope text, scope_id text, name text, budget_inr numeric, collateral_inr numeric, activation_inr numeric,
               stall_inr numeric, travel_inr numeric, total_cost_inr numeric, remaining_inr numeric, raised_inr numeric,
               cash_raised_inr numeric, cost_per_rupee_raised numeric, simulated boolean, budget_source text,
               collected_inr numeric, cost_per_rupee_collected numeric, fulfilment_cost_inr numeric, net_cash_contribution_inr numeric, historical_roi text)
language sql stable as $$
  with items as (
    select 'campaign' scope, c.sponsor_campaign_id scope_id, c.campaign_name nm,
           (select f.confirmed_value_inr from get_funnel(as_of, c.sponsor_campaign_id) f) raised,
           (select f.confirmed_cash_inr from get_funnel(as_of, c.sponsor_campaign_id) f) cash,
           (select coalesce(sum(rcpt_gross(p.id, as_of, event_start())), 0) from payments p join partner_opportunities po on po.opportunity_id = p.opportunity_id
             where po.sponsor_campaign_id = c.sponsor_campaign_id and p.invoice_date <= as_of) collected
    from sponsor_campaigns c
    union all
    select 'initiative', i.id, i.name, null, null, null from initiatives i where i.id <> 'TARGET'
  )
  select it.scope, it.scope_id, it.nm, b.budget_inr,
         coalesce(sum(x.amount_inr) filter (where x.category = 'collateral'), 0),
         coalesce(sum(x.amount_inr) filter (where x.category = 'activation delivery'), 0),
         coalesce(sum(x.amount_inr) filter (where x.category = 'stall'), 0),
         coalesce(sum(x.amount_inr) filter (where x.category = 'travel'), 0),
         coalesce(sum(x.amount_inr), 0), b.budget_inr - coalesce(sum(x.amount_inr), 0), it.raised, it.cash,
         case when count(x.id) = 0 then null else round(coalesce(sum(x.amount_inr), 0) / nullif(it.raised, 0), 4) end,
         coalesce(b.simulated, true) or coalesce(bool_or(x.simulated), false), b.source,
         it.collected, case when count(x.id) = 0 then null else round(coalesce(sum(x.amount_inr), 0) / nullif(it.collected, 0), 4) end,
         coalesce(sum(x.amount_inr) filter (where x.category = 'activation delivery'), 0),
         case when it.collected is null or count(x.id) = 0 then null else it.collected - coalesce(sum(x.amount_inr), 0) end,
         'unknown: the dataset has no historical spend, so a historical ROI cannot be computed; costs here are simulated [S] placeholders'
  from items it
  left join budgets b on b.scope = it.scope and b.scope_id = it.scope_id
  left join costs x on x.scope = it.scope and x.scope_id = it.scope_id
  group by it.scope, it.scope_id, it.nm, b.budget_inr, b.simulated, b.source, it.raised, it.cash, it.collected
  order by it.scope, it.scope_id
$$;

create or replace function list_costs()
returns table (id bigint, scope text, scope_id text, category text, amount_inr numeric, simulated boolean, note text)
language sql stable as $$ select id, scope, scope_id, category, amount_inr, simulated, note from costs order by scope, scope_id, id $$;

-- ---------- data checks (traps in the dataset and how they are handled; live pass/fail) ----------
-- ---------- cycle times ----------
-- Median days: qualified -> first proposal (brands), proposal -> first confirmation and opportunity created -> first confirmation (deals).
create or replace function get_cycle_times(as_of date)
returns table (median_qualified_to_proposal numeric, median_proposal_to_confirm numeric, median_created_to_confirm numeric,
               deals_proposal_to_confirm int, note text)
language sql stable as $$
  with h as (
    select opportunity_id, min(effective_at) filter (where stage = 'proposal_sent') ps, min(effective_at) filter (where stage = 'partner_confirmed') pc
    from opportunity_history where effective_at < cutoff(as_of) group by opportunity_id
  ),
  o as (select h.*, po.created_at from h join partner_opportunities po using (opportunity_id))
  select (select median_days from seven_day_rate(as_of)),
         round((percentile_cont(0.5) within group (order by extract(epoch from (pc - ps)) / 86400) filter (where ps is not null and pc is not null))::numeric, 1),
         round((percentile_cont(0.5) within group (order by extract(epoch from (pc - created_at)) / 86400) filter (where pc is not null))::numeric, 1),
         (count(*) filter (where ps is not null and pc is not null))::int,
         'Deals that ever reached the stage by the date, including ones that later withdrew'
  from o
$$;

-- ---------- segments (industry) ----------
-- Average deal two ways: all confirmed deals (cash + in-kind reported value) and cash-only. Dormant = latest qualification dormant.
create or replace function get_segments(as_of date)
returns table (industry text, brands int, qualified int, dormant int, engaged int, opportunities int, confirmed int, cash_deals int,
               avg_deal_all_inr numeric, avg_deal_cash_inr numeric, confirmed_value_inr numeric, warm_brands int, note text)
language sql stable as $$
  with q as (select * from qualification_asof(as_of)), o as (select * from opportunities_asof(as_of)),
  w as (select distinct i.brand_id from interactions_asof(as_of) i join sponsor_campaigns c using (sponsor_campaign_id) where campaign_kind(c.channel) = 'warm')
  select b.industry, count(*)::int,
         count(*) filter (where q.qualification_status = 'qualified')::int,
         count(*) filter (where q.qualification_status = 'dormant')::int,
         count(*) filter (where q.qualification_status = 'engaged')::int,
         (select count(*) from o where o.industry = b.industry)::int,
         (select count(*) from o where o.industry = b.industry and o.stage = 'partner_confirmed')::int,
         (select count(*) from o where o.industry = b.industry and o.stage = 'partner_confirmed' and o.support_type = 'cash')::int,
         (select round(avg(confirmed_value_inr), 0) from o where o.industry = b.industry and o.stage = 'partner_confirmed'),
         (select round(avg(confirmed_value_inr), 0) from o where o.industry = b.industry and o.stage = 'partner_confirmed' and o.support_type = 'cash'),
         (select coalesce(sum(confirmed_value_inr), 0) from o where o.industry = b.industry and o.stage = 'partner_confirmed'),
         count(*) filter (where b.brand_id in (select brand_id from w))::int,
         'Average deal: "all" includes in-kind reported value; "cash only" counts cash deals'
  from brands b left join q on q.brand_id = b.brand_id
  group by b.industry order by b.industry
$$;

-- ---------- sponsor results report (post-launch) ----------
-- One row per confirmed sponsor: deliverables proof status (simulated), payment (simulated), activation link (association only),
-- renewal status and whether the T+14 renewal task exists. T+14 = event end + 14 days.
create or replace function get_sponsor_report(as_of date)
returns table (opportunity_id text, brand_id text, brand_name text, industry text, support_type text, confirmed_value_inr numeric,
               owner_id text, owner_name text, deliverables int, proof_logged int, delivered_no_proof int, pending int,
               invoice_inr numeric, received_inr numeric, received_at timestamptz, activation_linked boolean, renewal_status text,
               renewal_due date, renewal_task_id bigint, renewal_task_status text)
language sql stable as $$
  select o.opportunity_id, o.brand_id, o.brand_name, o.industry, o.support_type, o.confirmed_value_inr, o.owner_id, o.owner_name,
         (select count(*) from deliverables d where d.opportunity_id = o.opportunity_id)::int,
         (select count(*) from deliverables d where d.opportunity_id = o.opportunity_id and d.status = 'proof logged')::int,
         (select count(*) from deliverables d where d.opportunity_id = o.opportunity_id and d.status = 'delivered')::int,
         (select count(*) from deliverables d where d.opportunity_id = o.opportunity_id and d.status = 'pending')::int,
         p.invoice_amount_inr, case when p.received_at < cutoff(as_of) then p.received_amount_inr end,
         case when p.received_at < cutoff(as_of) then p.received_at end,
         exists (select 1 from sponsor_activations a where a.brand_id = o.brand_id),
         (select status from renewals r where r.brand_id = o.brand_id),
         (select ist_date(event_ends_at) + 14 from event limit 1),
         (select t.id from tasks t where t.related_opportunity_id = o.opportunity_id and t.title like 'Renewal call:%' order by t.id limit 1),
         (select t.status from tasks t where t.related_opportunity_id = o.opportunity_id and t.title like 'Renewal call:%' order by t.id limit 1)
  from opportunities_asof(as_of) o left join payments p on p.opportunity_id = o.opportunity_id
  where o.stage = 'partner_confirmed'
  order by o.confirmed_value_inr desc, o.brand_name
$$;

-- Renewal task at T+14 for one sponsor (or every confirmed sponsor when p_opportunity_id is null). Idempotent: an existing
-- "Renewal call" task for the deal is kept. Linked to bet 3 (renewals feed the warm-intro engine).
create or replace function create_renewal_task(p_opportunity_id text default null, p_as_of date default null)
returns setof tasks language plpgsql as $$
declare d date := coalesce(p_as_of, data_end_date()); due date := (select ist_date(event_ends_at) + 14 from event limit 1);
begin
  return query
  insert into tasks (title, description, owner_id, owner_name, related_opportunity_id, related_brand_id, initiative_id, due_date, status, created_by)
  select 'Renewal call: ' || r.brand_name,
         'Share the results report (deliverables proof, simulated payment status) and ask for 2026 renewal plus 2 warm introductions. Due T+14.',
         r.owner_id, r.owner_name, r.opportunity_id, r.brand_id, 'B3', due, 'todo', 'user'
  from get_sponsor_report(d) r
  where (p_opportunity_id is null or r.opportunity_id = p_opportunity_id) and r.renewal_task_id is null
  returning *;
end $$;

-- ---------- pre-event cutoff snapshot (12 Apr 2025 10:00) ----------
-- Pre-event metrics are read at the event start, not the end of 12 Apr: one brand (Kindred Threads, F&B) went dormant at 18:00 that day.
create or replace function get_cutoff_snapshot()
returns table (cutoff_at timestamptz, confirmed int, confirmed_value_inr numeric, confirmed_cash_inr numeric, confirmed_in_kind_inr numeric,
               qualified int, open_opportunities int, mobility_dormant int, dormant int, received_before_event_inr numeric, note text)
language plpgsql volatile as $$
declare d date := ist_date(event_start());
begin
  perform set_config('sgc.cutoff_at', event_start()::text, true);
  return query
  select event_start(), t.partnerships_actual::int, f.confirmed_value_inr, f.confirmed_cash_inr, f.confirmed_in_kind_inr,
         t.qualified_actual::int, f.open_opportunities::int,
         (select count(*) from qualification_asof(d) q where q.industry = 'Mobility' and q.qualification_status = 'dormant')::int,
         (select count(*) from qualification_asof(d) q where q.qualification_status = 'dormant')::int,
         c.received_before_event_inr,
         'State at the pre-event cutoff, 12 Apr 2025 10:00 IST (event start). Cash uses simulated payments.'
  from get_targets(d) t, get_funnel(d) f, get_cash_position(d) c;
  perform set_config('sgc.cutoff_at', '', true);
end $$;

create or replace function get_data_checks()
returns table (trap text, how_handled text, check_name text, expected text, actual text, pass boolean)
language sql volatile as $$
  with il as (select * from import_log),
  t15 as (select * from get_targets('2025-03-15')), t14 as (select * from get_targets('2025-03-14')),
  t19 as (select * from get_targets('2025-03-19')), t20 as (select * from get_targets('2025-03-20')),
  f20a as (select * from get_funnel('2025-04-20')), t20a as (select * from get_targets('2025-04-20'))
  select 'Duplicate IDs', 'Rows repeated by an import retry are dropped on the stable ID (a repeat with a different payload fails the load)',
         'Interactions: 953 rows with ID -> 950', '3 removed, 950 loaded',
         coalesce((select duplicates_removed || ' removed, ' || rows_loaded || ' loaded' from il where table_name = 'sponsor_interactions'), 'not imported'),
         (select duplicates_removed = 3 and rows_loaded = 950 from il where table_name = 'sponsor_interactions')
  union all
  select 'Duplicate IDs', 'Same rule for version histories', 'Qualification 434 -> 433; opportunity history 230 -> 228', '1 and 2 removed',
         coalesce((select string_agg(duplicates_removed::text, ' and ' order by table_name) from il where table_name in ('brand_qualification','opportunity_history')), 'not imported'),
         (select bool_and(case table_name when 'brand_qualification' then duplicates_removed = 1 and rows_loaded = 433
                                           else duplicates_removed = 2 and rows_loaded = 228 end)
          from il where table_name in ('brand_qualification','opportunity_history'))
  union all
  select 'Trailing blank rows', 'Rows with an empty stable ID are dropped before loading',
         'Blank rows dropped; core tables load 180 brands, 270 contacts, 58 opportunities', '180 / 270 / 58',
         (select count(*) from brands) || ' / ' || (select count(*) from sponsor_contacts) || ' / ' || (select count(*) from partner_opportunities)
           || ' (' || coalesce((select sum(blank_rows_dropped) from il), 0) || ' blank rows dropped)',
         (select count(*) from brands) = 180 and (select count(*) from sponsor_contacts) = 270 and (select count(*) from partner_opportunities) = 58
  union all
  select 'Version histories read as of a date', 'Latest version with effective_at <= end of day IST; never summed',
         '15 Mar 2025: confirmed vs target', '17 / 28', t15.partnerships_actual || ' / ' || t15.partnerships_goal,
         t15.partnerships_actual = 17 and t15.partnerships_goal = 28 from t15
  union all
  select 'Version histories read as of a date', 'Qualification uses the latest version on each date',
         'Qualified brands on 14 vs 15 Mar', '53 vs 55', t14.qualified_actual || ' vs ' || t15.qualified_actual,
         t14.qualified_actual = 53 and t15.qualified_actual = 55 from t14, t15
  union all
  select 'Target change on 15 Mar', 'Targets are versioned: the latest version effective by the date applies',
         'Targets on 14 vs 15 Mar', '20 (launch plan) vs 28 (revised plan)',
         t14.partnerships_goal || ' (' || t14.target_version || ') vs ' || t15.partnerships_goal || ' (' || t15.target_version || ')',
         t14.partnerships_goal = 20 and t15.partnerships_goal = 28 from t14, t15
  union all
  select 'Cobalt Learning withdrawal', 'A confirmed deal that later withdrew drops out from the withdrawal date on',
         'Confirmed on 19 vs 20 Mar', '20 then 19', t19.partnerships_actual || ' then ' || t20.partnerships_actual,
         t19.partnerships_actual = 20 and t20.partnerships_actual = 19 from t19, t20
  union all
  select 'Post-event dates', 'Records run to 20 Apr; dates after 13 Apr open review mode (results only)',
         '20 Apr 2025: final confirmed and value', '24 / 28 and ₹22.4L',
         t20a.partnerships_actual || ' / ' || t20a.partnerships_goal || ' and ₹' || to_char(f20a.confirmed_value_inr / 100000.0, 'FM990.0') || 'L',
         t20a.partnerships_actual = 24 and t20a.partnerships_goal = 28 and f20a.confirmed_value_inr = 2240000 from t20a, f20a
  union all
  select 'In-kind vs cash', 'support_type in_kind never counts as cash; confirmed value is reported, not received',
         '20 Apr: cash vs in-kind confirmed', '₹20.0L cash, ₹2.4L in-kind',
         '₹' || to_char(f20a.confirmed_cash_inr / 100000.0, 'FM990.0') || 'L cash, ₹' || to_char(f20a.confirmed_in_kind_inr / 100000.0, 'FM990.0') || 'L in-kind',
         f20a.confirmed_cash_inr = 2000000 and f20a.confirmed_in_kind_inr = 240000 from f20a
  union all
  select 'Activations are association only', 'Shown with an association note; never used as evidence of uplift',
         'Activation links loaded', '3', (select count(*)::text from sponsor_activations), (select count(*) = 3 from sponsor_activations)
  union all
  select 'Target versions', 'Launch plan before 15 Mar', '1 Mar: confirmed vs target', '10 of 20 (launch plan)',
         t.partnerships_actual || ' of ' || t.partnerships_goal || ' (' || t.target_version || ')',
         t.partnerships_actual = 10 and t.partnerships_goal = 20 from get_targets('2025-03-01') t
  union all
  select 'Default date 15 Mar', 'Revised plan in force; open deals and days left', '15 Mar: qualified, open deals, days left', '55 of 55; 30 open; 28 days',
         t.qualified_actual || ' of ' || t.qualified_goal || '; ' || f.open_opportunities || ' open; ' || p.days_to_event || ' days',
         t.qualified_actual = 55 and t.qualified_goal = 55 and f.open_opportunities = 30 and p.days_to_event = 28
  from get_targets('2025-03-15') t, get_funnel('2025-03-15') f, get_pace('2025-03-15') p
  union all
  select 'Idle qualified brands', 'Qualified with no opportunity, by owner', '15 Mar: idle warm brands by owner', '11 (Kabir 5, Nisha 5, Riya 1)',
         sum(idle_brands) || ' (' || string_agg(split_part(owner_name, ' ', 1) || ' ' || idle_brands, ', ' order by idle_brands desc, owner_name) || ')',
         sum(idle_brands) = 11 and string_agg(split_part(owner_name, ' ', 1) || ' ' || idle_brands, ', ' order by idle_brands desc, owner_name) = 'Kabir 5, Nisha 5, Riya 1'
  from get_idle_qualified_summary('2025-03-15') where level = 'campaign_owner' and kind = 'warm'
  union all
  select 'Pre-event cutoff 12 Apr 10:00', 'Pre-event metrics read at the event start, not the end of the day', 'At the cutoff: confirmed and value',
         '24, ₹22.4L (₹20.0L cash, ₹2.4L in-kind)',
         c.confirmed || ', ₹' || to_char(c.confirmed_value_inr / 100000.0, 'FM990.0') || 'L (₹' || to_char(c.confirmed_cash_inr / 100000.0, 'FM990.0')
           || 'L cash, ₹' || to_char(c.confirmed_in_kind_inr / 100000.0, 'FM990.0') || 'L in-kind)',
         c.confirmed = 24 and c.confirmed_value_inr = 2240000 and c.confirmed_cash_inr = 2000000 from get_cutoff_snapshot() c
  union all
  select 'Pre-event cutoff 12 Apr 10:00', 'A brand that went dormant at 18:00 on 12 Apr is not in the cutoff snapshot', 'Mobility dormant at the cutoff vs 20 Apr', '18 vs 20',
         c.mobility_dormant || ' vs ' || (select count(*) from qualification_asof('2025-04-20') q where q.industry = 'Mobility' and q.qualification_status = 'dormant'),
         c.mobility_dormant = 18 and (select count(*) from qualification_asof('2025-04-20') q where q.industry = 'Mobility' and q.qualification_status = 'dormant') = 20
  from get_cutoff_snapshot() c
  union all
  select 'Populations not mixed', 'Warm and cold counted by opportunity, not by brand or touch', 'Warm vs cold opportunities (20 Apr)',
         'warm 24 of 25 confirmed; cold 33 opportunities, 1 ever signed, 0 kept',
         'warm ' || count(*) filter (where kind = 'warm' and stage = 'partner_confirmed') || ' of ' || count(*) filter (where kind = 'warm')
           || ' confirmed; cold ' || count(*) filter (where kind = 'cold') || ' opportunities, '
           || (select count(distinct h.opportunity_id) from opportunity_history h join opportunities_asof('2025-04-20') x using (opportunity_id) where x.kind = 'cold' and h.stage = 'partner_confirmed')
           || ' ever signed, ' || count(*) filter (where kind = 'cold' and stage = 'partner_confirmed') || ' kept',
         count(*) filter (where kind = 'warm' and stage = 'partner_confirmed') = 24 and count(*) filter (where kind = 'warm') = 25
           and count(*) filter (where kind = 'cold') = 33 and count(*) filter (where kind = 'cold' and stage = 'partner_confirmed') = 0
           and (select count(distinct h.opportunity_id) from opportunity_history h join opportunities_asof('2025-04-20') x using (opportunity_id) where x.kind = 'cold' and h.stage = 'partner_confirmed') = 1
  from opportunities_asof('2025-04-20')
  union all
  select 'Populations not mixed', 'Cold opportunities on brands never qualified', '20 Apr: cold opportunities on never-qualified brands', '15 of 33',
         never_qualified || ' of ' || cold_opportunities, never_qualified = 15 and cold_opportunities = 33 from get_cold_unqualified('2025-04-20')
  union all
  select 'Repeated outreach is not a new brand', 'Touch number per contact; follow-up = touch 2+', 'Follow-ups sent, replies, positive', '166, 6, 0',
         follow_up_sends || ', ' || follow_up_replies || ', ' || follow_up_positive,
         follow_up_sends = 166 and follow_up_replies = 6 and follow_up_positive = 0 from get_follow_up_summary('2025-04-20')
  union all
  select '7-day rule', 'Qualified brands without an opportunity; proposal within 7 days of qualifying', '20 Apr: never got an opportunity; proposal in 7 days',
         '18 of 60 (12 warm); 1 of 60',
         (select count(*) from list_idle_qualified('2025-04-20')) || ' of ' || s.cohort || ' (' || (select count(*) from list_idle_qualified('2025-04-20') where kind = 'warm')
           || ' warm); ' || s.proposed_within || ' of ' || s.cohort,
         (select count(*) from list_idle_qualified('2025-04-20')) = 18 and (select count(*) from list_idle_qualified('2025-04-20') where kind = 'warm') = 12
           and s.proposed_within = 1 and s.cohort = 60
  from seven_day_rate('2025-04-20') s
  union all
  select 'Cycle times', 'Medians from history versions', 'Qualified -> proposal; proposal -> confirm (median days)', '10; 5',
         trim_scale(c.median_qualified_to_proposal) || '; ' || trim_scale(c.median_proposal_to_confirm),
         c.median_qualified_to_proposal = 10 and c.median_proposal_to_confirm = 5 from get_cycle_times('2025-04-20') c
  union all
  select 'Average deal definition', 'All deals (cash + in-kind reported value) vs cash only', 'F&B average confirmed deal', '₹91,667 all; ₹97,500 cash only',
         '₹' || to_char(avg_deal_all_inr, 'FM99,999') || ' all; ₹' || to_char(avg_deal_cash_inr, 'FM99,999') || ' cash only',
         avg_deal_all_inr = 91667 and avg_deal_cash_inr = 97500 from get_segments('2025-04-20') where industry = 'Food and beverage'
  union all
  select 'Owners from the data', 'Brand ownership from brands.owner_id', 'Kabir Shah brands owned', '126 of 180',
         (select count(*) from brands where owner_id = 'T02') || ' of ' || (select count(*) from brands),
         (select count(*) from brands where owner_id = 'T02') = 126 and (select count(*) from brands) = 180
  union all
  select 'Payments are simulated', 'Terms test on 2025 signing dates (invoice on confirmation, paid on the due date)', '14 / 21 / 30 days: received before 12 Apr 10:00',
         '₹17.45L / ₹14.2L (71%) / ₹11.8L',
         string_agg('₹' || trim_scale(round(received_before_event_inr / 100000.0, 2))::text || 'L', ' / ' order by terms_days),
         string_agg(received_before_event_inr::text, ',' order by terms_days) = '1745000,1420000,1180000'
  from get_payment_terms_test()
  union all
  select 'Model v5 port', 'plan_scenarios() reproduces sponsor_model_v5.py', 'Cash before fest (signed cash): 2025 / Low / Base / Stretch',
         '14.0 (20.0) / 6.2 (10.4) / 16.4 (23.5) / 28.3 (33.3)',
         string_agg(to_char(collected_lakh, 'FM990.0') || ' (' || to_char(signed_cash_lakh, 'FM990.0') || ')', ' / ' order by sort),
         string_agg(to_char(collected_lakh, 'FM990.0') || ' (' || to_char(signed_cash_lakh, 'FM990.0') || ')', ' / ' order by sort)
           = '14.0 (20.0) / 6.2 (10.4) / 16.4 (23.5) / 28.3 (33.3)'
  from plan_scenarios()
  union all
  select 'Model v5 port', 'Stacked contributions', '7-day, warm, inbound, add-ons, payment terms', '+2.1 +3.1 +1.5 +2.6 +5.0',
         string_agg('+' || to_char(contribution_lakh, 'FM990.0'), ' ' order by step) filter (where step > 1),
         string_agg('+' || to_char(contribution_lakh, 'FM990.0'), ' ' order by step) filter (where step > 1) = '+2.1 +3.1 +1.5 +2.6 +5.0'
  from plan_2026()
  union all
  select 'Model v5 port', 'Standalone ₹ lakh and score (standalone x confidence)', 'Payment terms, 7-day, warm, add-ons, inbound',
         '3.4 / 2.1 / 3.1 / 2.0 / 1.5; scores 2.38 / 2.1 / 3.1 / 0.8 / 0.75',
         string_agg(to_char(adds_lakh, 'FM990.0'), ' / ' order by sort) || '; scores ' || string_agg(trim_scale(score)::text, ' / ' order by sort),
         string_agg(to_char(adds_lakh, 'FM990.0'), ' / ' order by sort) = '3.4 / 2.1 / 3.1 / 2.0 / 1.5'
           and string_agg(trim_scale(score)::text, ' / ' order by sort) = '2.38 / 2.1 / 3.1 / 0.8 / 0.75'
  from plan_bets() where chosen
  union all
  select 'Model v5 port', 'Hours and ceiling', 'Hours used; ceiling = min(inventory, hours)', '424 + 394 = 818 of 1,200; min(31.9, 37.7) = 31.9',
         round(c.base_hours) || ' + ' || round(c.bet_hours) || ' = ' || round(c.plan_hours) || ' of ' || to_char(c.capacity_hours, 'FM9,999')
           || '; min(' || c.inventory_ceiling_lakh || ', ' || c.ceiling_cash_lakh || ') = ' || c.ceiling_lakh,
         round(c.plan_hours) = 818 and c.capacity_hours = 1200 and c.ceiling_lakh = 31.9 and c.ceiling_cash_lakh = 37.7
  from plan_capacity() c
$$;

-- ---------- what changed between two dates ----------
create or replace function explain_change(date_a date, date_b date)
returns table (change_type text, entity_id text, entity text, campaign text, detail text, from_value text, to_value text, value_inr numeric)
language sql stable as $$
  with oa as (select * from opportunities_asof(date_a)), ob as (select * from opportunities_asof(date_b)),
  qa as (select * from qualification_asof(date_a)), qb as (select * from qualification_asof(date_b)),
  ta as (select * from get_targets(date_a)), tb as (select * from get_targets(date_b)),
  fa as (select * from get_funnel(date_a)), fb as (select * from get_funnel(date_b))
  -- summary rows (computed here, so nobody has to subtract)
  select 'summary', null, 'Confirmed partnerships', null, null, ta.partnerships_actual::text, tb.partnerships_actual::text,
         (tb.partnerships_actual - ta.partnerships_actual)::numeric from ta, tb
  union all select 'summary', null, 'Confirmed value', null, null, fa.confirmed_value_inr::text, fb.confirmed_value_inr::text,
         fb.confirmed_value_inr - fa.confirmed_value_inr from fa, fb
  union all select 'summary', null, 'Qualified brands', null, null, ta.qualified_actual::text, tb.qualified_actual::text,
         (tb.qualified_actual - ta.qualified_actual)::numeric from ta, tb
  union all select 'summary', null, 'Opportunities', null, null, fa.opportunities::text, fb.opportunities::text,
         (fb.opportunities - fa.opportunities)::numeric from fa, fb
  union all select 'summary', null, 'Target (partnerships)', null, null, ta.partnerships_goal::text, tb.partnerships_goal::text,
         tb.partnerships_goal - ta.partnerships_goal from ta, tb
  union all
  -- deals that moved stage (or appeared)
  select case when b.stage = 'withdrawn' then 'withdrawal' when a.opportunity_id is null then 'new opportunity' else 'stage move' end,
         b.opportunity_id, b.opportunity_name, b.campaign_name,
         case when b.stage = 'partner_confirmed' then 'confirmed' when b.stage in ('lost','withdrawn') then b.stage else 'moved' end,
         coalesce(a.stage, '(none)'), b.stage,
         case when b.stage = 'partner_confirmed' then b.confirmed_value_inr
              when a.stage = 'partner_confirmed' then -a.confirmed_value_inr else b.proposed_value_inr end
  from ob b left join oa a on a.opportunity_id = b.opportunity_id
  where a.opportunity_id is null or a.stage is distinct from b.stage
  union all
  -- new qualified brands, and brands that stopped being qualified
  select 'new qualified', b.brand_id, b.brand_name, b.campaign_name, b.kind, coalesce(a.qualification_status, '(none)'), 'qualified', null
  from qb b left join qa a on a.brand_id = b.brand_id
  where b.qualification_status = 'qualified' and a.qualification_status is distinct from 'qualified'
  union all
  select 'no longer qualified', a.brand_id, a.brand_name, a.campaign_name, a.kind, 'qualified', b.qualification_status, null
  from qa a join qb b on b.brand_id = a.brand_id
  where a.qualification_status = 'qualified' and b.qualification_status <> 'qualified'
  union all
  -- campaign deltas
  select 'campaign', c.sponsor_campaign_id, c.campaign_name, c.campaign_name,
         'prospects ' || a.prospects || '->' || b.prospects || ', positive ' || a.positive_reply_brands || '->' || b.positive_reply_brands
           || ', qualified ' || a.qualified_brands || '->' || b.qualified_brands || ', opps ' || a.opportunities || '->' || b.opportunities
           || ', confirmed ' || a.confirmed || '->' || b.confirmed,
         a.confirmed::text, b.confirmed::text, b.confirmed_value_inr - a.confirmed_value_inr
  from sponsor_campaigns c
  cross join lateral get_funnel(date_a, c.sponsor_campaign_id) a
  cross join lateral get_funnel(date_b, c.sponsor_campaign_id) b
  where (a.prospects, a.positive_reply_brands, a.qualified_brands, a.opportunities, a.confirmed)
        is distinct from (b.prospects, b.positive_reply_brands, b.qualified_brands, b.opportunities, b.confirmed)
$$;

-- ---------- replay / backtest ----------
create or replace function replay_weeks() returns table (week_end date)
language sql stable as $$
  select d::date from generate_series(date '2025-01-20', date '2025-04-07', interval '7 days') d
  union select date '2025-04-12' order by 1
$$;

-- Backtest: the forecast made at each weekly snapshot (confirmed + expected from open deals, rates from history before that date)
-- against the final result (partnerships confirmed at the end of the data). error = forecast - final. 15 Mar (the default date) is included.
create or replace function get_forecast_backtest()
returns table (week_end date, confirmed int, expected_new numeric, forecast numeric, actual_final int, error numeric, error_pct numeric)
language sql stable as $$
  with fin as (select partnerships_actual a from get_targets(data_end_date()))
  select w.week_end, t.partnerships_actual, round(s.d, 1), round(t.partnerships_actual + s.d, 1), fin.a,
         round(t.partnerships_actual + s.d - fin.a, 1), round((t.partnerships_actual + s.d - fin.a) / nullif(fin.a, 0), 4)
  from (select week_end from replay_weeks() union select date '2025-03-15') w cross join fin
  cross join lateral (select * from get_targets(w.week_end)) t
  cross join lateral (select coalesce(sum(expected_deals), 0) d from get_forecast_stages(w.week_end)) s
  order by w.week_end
$$;

create or replace function get_replay_week(as_of date)
returns table (as_of_date date, confirmed int, pace_needed numeric, pace_ratio numeric, target numeric,
               flags jsonb, top_action text, next_week_confirmed_change numeric, next_week_value_change numeric,
               next_week_new_qualified int, next_week_withdrawals int, next_week_lost int, next_week_summary text)
language sql stable as $$
  with p as (select * from get_pace(as_of)),
  t as (select * from get_targets(as_of)),
  f as (select jsonb_object_agg(key, flag) j from get_decision_flags(as_of)),
  ta as (select * from get_top_action(as_of)),
  ch as (select * from explain_change(as_of, as_of + 7))
  select as_of, p.confirmed, round(p.pace_needed, 1), p.pace_ratio, t.partnerships_goal, f.j,
         coalesce((select bet || ': ' || action from ta), 'No red or amber flag'),
         (select value_inr from ch where change_type = 'summary' and entity = 'Confirmed partnerships'),
         (select value_inr from ch where change_type = 'summary' and entity = 'Confirmed value'),
         (select count(*)::int from ch where change_type = 'new qualified'),
         (select count(*)::int from ch where change_type = 'withdrawal'),
         (select count(*)::int from ch where change_type = 'stage move' and to_value = 'lost'),
         (select string_agg(entity || ' (' || from_value || ' -> ' || to_value || ')', '; ' order by entity) from ch
          where change_type in ('stage move','withdrawal') and to_value in ('partner_confirmed','lost','withdrawn'))
  from p, t, f
$$;

-- First week each rule would have fired (amber or red), plus team-hours the cold stop rule would have saved.
-- Hours (GHC effort model): 1 h per brand touched + 7.5 h per lost opportunity, counted after the first firing week.
create or replace function get_backtest()
returns table (rule_key text, rule text, first_fired date, flag_then text, first_red date, hours_saved numeric, how text)
language sql stable as $$
  with w as (select week_end from replay_weeks()),
  f as (select w.week_end, d.* from w cross join lateral get_decision_flags(w.week_end) d),
  first as (
    select key, min(week_end) fw, min(week_end) filter (where flag in ('stop', 'escalate')) fr from f
    where flag in ('stop', 'escalate', 'change') group by key
  ),
  cold as (
    select min(w.week_end) fw from w cross join lateral get_follow_up_summary(w.week_end) s
    where s.follow_up_sends >= 30 and s.follow_up_positive = 0
  ),
  saved as (
    select c.fw,
      (select count(distinct i.brand_id) from sponsor_interactions i join sponsor_campaigns sc on sc.sponsor_campaign_id = i.sponsor_campaign_id
       where campaign_kind(sc.channel) = 'cold' and i.event_type = 'outreach_sent' and i.occurred_at >= cutoff(c.fw)) brands_after,
      (select count(*) from opportunities_asof(data_end_date()) o where o.kind = 'cold' and o.stage = 'lost' and o.created_at >= cutoff(c.fw)) lost_after
    from cold c
  )
  select d.key, d.bet || ': ' || d.rule, fi.fw,
         (select flag from f where f.key = d.key and f.week_end = fi.fw), fi.fr, null::numeric,
         'First weekly snapshot (20 Jan - 12 Apr) where the flag was amber or red'
  from (select distinct on (key) key, bet, rule from f order by key) d left join first fi on fi.key = d.key
  union all
  select 'cold_follow_ups', 'Stop cold follow-ups after touch 2 (30 sends, 0 positive)', s.fw, 'stop', s.fw,
         s.brands_after * 1 + s.lost_after * 7.5,
         s.brands_after || ' cold brands touched after that week x 1 h + ' || s.lost_after || ' cold opportunities opened after it and lost x 7.5 h'
  from saved s
$$;

-- ---------- top actions, with reasoning ----------
-- Each candidate action carries: the expected cash it could unlock (from the forecast engine: p(close by the event) x cash value x
-- P(payment before the event) for the linked deals; for idle brands the new-opportunity rate 0.50 [A] x the average cash deal; null = unknown),
-- the estimated hours (GHC effort model [G]: a new deal p x 15.5 h + (1 - p) x 7.5 h; a stale deal one 2.5 h meeting; a payment chase 1 h),
-- the urgency (days to the next deadline marker: T-40, T-35, T-30, T-7, event) and the linked records.
-- What a proposal sent on `as_of` is worth to the forecast: exactly the get_forecast_deals arithmetic for a deal opened in the app
-- (new-deal close rate x time factor x value x P(payment before the event)), so sending it moves the forecast by the amount shown.
drop function if exists new_proposal_odds(date);
create or replace function new_proposal_odds(as_of date, p_send date default null) returns table (p_close numeric, time_factor numeric, p_pay numeric)
language sql stable as $$
  with ev as (select ist_date(event_start()) e, setting_num('payment_terms_days', 21)::int terms),
  w as (select coalesce((select win_days from forecast_basis(as_of) b where b.kind = 'warm' and b.stage = 'proposal_sent'), '{}'::numeric[]) d),
  n as (select coalesce(p_send, as_of) sent, greatest(ev.e - coalesce(p_send, as_of), 0) dleft, ev.e, ev.terms, w.d from ev, w)
  select coalesce((select value from assumptions where key = 'close_rate_new'), 0.50),
         case when n.dleft <= 0 then 0
              else ((select count(*) from unnest(n.d) x where x > 0 and x <= n.dleft) + 0.5) / ((select count(*) from unnest(n.d) x where x > 0) + 1) end,
         pay_eff() * case when not exists (select 1 from unnest(n.d) x where x > 0 and x <= n.dleft) then case when n.sent + n.terms <= n.e - 1 then 1 else 0 end
              else (select count(*) filter (where n.sent + ceil(x)::int + n.terms <= n.e - 1)::numeric / count(*) from unnest(n.d) x where x > 0 and x <= n.dleft) end
  from n
$$;

-- What-if for the proposals still to be sent: the most valuable p_brands of them, sent p_delay_days later, at close rate p_rate.
-- Uses only what was known on `as_of`; with no overrides it equals the "send proposals" action.
create or replace function what_if_proposals(as_of date, p_brands int default null, p_delay_days int default 0, p_rate numeric default null)
returns table (brands int, idle_total int, send_date date, close_rate numeric, added_cash_inr numeric, current_cash_inr numeric, records jsonb)
language sql stable as $$
  with po as (select * from new_proposal_odds(as_of, as_of + greatest(coalesce(p_delay_days, 0), 0))),
  iv as (select o.industry, percentile_cont(0.5) within group (order by o.confirmed_value_inr)::numeric v
         from opportunities_asof(as_of) o where o.stage = 'partner_confirmed' group by o.industry),
  items as (select r.brand_id, r.brand_name, r.suggested_owner_name owner, coalesce(iv.v, 100000) value_inr,
                   coalesce(p_rate, po.p_close) * po.time_factor * coalesce(iv.v, 100000) * po.p_pay cash
            from get_rebalance_plan(as_of) r left join iv on iv.industry = r.industry cross join po),
  top as (select * from items order by cash desc, value_inr desc, brand_id limit greatest(coalesce(p_brands, 1000), 0))
  select (select count(*)::int from top), (select count(*)::int from items), as_of + greatest(coalesce(p_delay_days, 0), 0),
         (select coalesce(p_rate, po.p_close) from po),
         round(coalesce((select sum(cash) from top), 0)), (select projected_cash_before_event_inr from get_forecast(as_of)),
         coalesce((select jsonb_agg(jsonb_build_object('id', brand_id, 'name', brand_name, 'owner', owner, 'value_inr', value_inr, 'cash_inr', round(cash)) order by cash desc, brand_id) from top), '[]'::jsonb)
$$;

-- One row per kind of action, ranked by the rupees of cash before the event that depend on it. Hours are shown but do not set the order.
--   idle:    cash a proposal to each idle qualified warm brand would ADD to the forecast
--   stale, close: cash the forecast already counts from deals with no change in 14+ days, before / in negotiation (AT RISK)
--   payment: overdue or part-paid invoices due before the event (TO COLLECT)
-- `owners` splits the row by owner, so one task per owner can be drafted from it.
drop function if exists get_top_actions(date, text);
create or replace function get_top_actions(as_of date, p_owner_id text default null)
returns table (rank int, kind text, title text, detail text, owner_id text, owner_name text, expected_cash_inr numeric, hours numeric,
               cash_per_hour numeric, next_deadline text, days_to_deadline int, linked text[], initiative_id text, due_date date, link text,
               impact text, owners jsonb)
language sql stable as $$
  with fd as (select * from get_forecast_deals(as_of)),
  ev as (select ist_date(event_start()) e),
  nxt as (select m.lbl, (ev.e - m.d) - as_of dd from (values ('T-40 last proposal', 40), ('T-35 sign-by', 35), ('T-30 MoU lock', 30), ('T-7 cash chase', 7), ('the event', 0)) m(lbl, d), ev
          where ev.e - m.d >= as_of order by ev.e - m.d limit 1),
  hs as (select assumption_num('hours_per_signed', 15.5) s, assumption_num('hours_per_lost', 7.5) l),
  po as (select * from new_proposal_odds(as_of)),
  -- the value a new proposal gets if none is typed (the same default as open_opportunity)
  iv as (select o.industry, percentile_cont(0.5) within group (order by o.confirmed_value_inr)::numeric v
         from opportunities_asof(as_of) o where o.stage = 'partner_confirmed' group by o.industry),
  items as (
    select 'idle' k, r.suggested_owner_id oid, r.suggested_owner_name oname, r.brand_id id,
           po.p_close * po.time_factor * coalesce(iv.v, 100000) * po.p_pay cash, po.p_close * hs.s + (1 - po.p_close) * hs.l hrs
    from get_rebalance_plan(as_of) r left join iv on iv.industry = r.industry cross join po cross join hs
    union all
    select case when fd.stage = 'negotiating' then 'close' else 'stale' end, fd.owner_id, fd.owner_name, fd.opportunity_id, fd.expected_cash_before_event_inr, 2.5
    from fd join list_stale_opportunities(as_of, 14) s on s.opportunity_id = fd.opportunity_id
    union all
    select 'payment', o.owner_id, o.owner_name, p.id::text,
           (p.invoice_amount_inr - coalesce(p.received_amount_inr, 0)) * assumption_num('on_time_payment_rate', 0.97), 1.0
    from list_payments(as_of) p join opportunities_asof(as_of) o on o.opportunity_id = p.opportunity_id
    where p.status in ('overdue', 'part paid') and p.due_date < (select e from ev)
  ),
  mine as (select * from items where p_owner_id is null or items.oid = p_owner_id),
  -- what the idle brands are worth as signatures, and the last day a proposal usually still pays before the fest
  iw as (
    select coalesce(sum(po.p_close * po.time_factor), 0) deals, coalesce(sum(po.p_close * po.time_factor * coalesce(iv.v, 100000)), 0) signed,
           (select ev.e - 1 - setting_num('payment_terms_days', 21)::int - ceil(coalesce(percentile_cont(0.5) within group (order by x), 0))::int
            from ev, forecast_basis(as_of) b cross join unnest(b.win_days) x where b.kind = 'warm' and b.stage = 'proposal_sent' and x > 0 group by ev.e) last_send
    from mine m join get_rebalance_plan(as_of) r on r.brand_id = m.id left join iv on iv.industry = r.industry cross join po where m.k = 'idle'
  ),
  per as (select k, oid, oname, count(*) n, sum(cash) cash, sum(hrs) hrs, array_agg(id order by id) ids from mine group by k, oid, oname),
  grp as (
    select per.k, sum(n)::int n, sum(cash) cash, sum(hrs) hrs,
           jsonb_agg(jsonb_build_object('owner_id', oid, 'owner_name', oname, 'n', n, 'cash_inr', round(cash), 'ids', ids) order by cash desc, oname) who,
           (array_agg(oid order by cash desc, oname))[1] lead_id,
           string_agg(oname || ' ' || n, ', ' order by cash desc, oname) names, count(*)::int owners_n, (array_agg(oname))[1] one_name
    from per group by per.k
  ),
  cand as (
    select g.k kind,
           case g.k when 'idle' then 'Send proposals to ' || g.n || ' warm brand' when 'stale' then 'Move or close ' || g.n || ' quiet deal'
                when 'close' then 'Get a yes or no on ' || g.n || ' stalled negotiation'
                else 'Chase ' || g.n || ' unpaid invoice' end || case when g.n > 1 then 's' else '' end || case g.k when 'payment' then ' (simulated)' else '' end title,
           case g.k when 'idle' then 'Interested brands from warm campaigns, with no deal yet. Worth about ' || round(iw.deals, 1) || ' signed deals (₹' || to_char(round(iw.signed / 100000, 1), 'FM990.0') || 'L). '
                  || case when iw.last_send is null then 'No past wins yet to time the payment from'
                          when as_of <= iw.last_send then 'Send by ' || to_char(iw.last_send, 'DD Mon YYYY') || ': after that, most would pay after the fest on standard terms'
                          else 'On standard terms most would now pay after the fest, so ask for payment in advance' end
                when 'stale' then 'No stage change in 14+ days and not yet negotiating: send the proposal, start negotiating or mark lost'
                when 'close' then 'In negotiation with no change in 14+ days: ask for the signature or mark lost'
                else 'Past due or part paid, and due before the event' end detail,
           case when g.owners_n = 1 then g.lead_id end oid, case when g.owners_n = 1 then g.one_name else g.names end oname,
           round(g.cash) cash, round(g.hrs, 1) hrs,
           (select array_agg(m.id order by m.id) from mine m where m.k = g.k) ids,
           case g.k when 'idle' then 'B2' when 'payment' then 'B1' end ini, case g.k when 'payment' then '/payments' else '/pipeline' end link,
           case g.k when 'idle' then 'adds' when 'stale' then 'at risk' when 'close' then 'at risk' else 'to collect' end impact, g.who
    from grp g cross join iw
    union all
    select 'warm', 'Ask each signed sponsor for 2 warm introductions', 'Warm intros are below 2 new brands a week', i.owner_id, i.owner_name,
           null, round((select count(*) from opportunities_asof(as_of) where stage = 'partner_confirmed') * 0.5, 1), null, 'B3', '/campaigns', 'not estimated',
           jsonb_build_array(jsonb_build_object('owner_id', i.owner_id, 'owner_name', i.owner_name, 'n', 1))
    from initiatives i where i.id = 'B3' and (p_owner_id is null or i.owner_id = p_owner_id)
      and exists (select 1 from get_decision_flags(as_of) where key = 'warm_intros' and flag in ('change', 'stop'))
  )
  select (row_number() over (order by c.cash desc nulls last, c.hrs, c.title))::int, c.kind, c.title, c.detail, c.oid, c.oname, c.cash, c.hrs,
         round(c.cash / nullif(c.hrs, 0), 0), nxt.lbl, nxt.dd, c.ids, c.ini, as_of + least(7, greatest(nxt.dd, 1)), c.link, c.impact, c.who
  from cand c cross join nxt
  where not is_review_mode(as_of)
  order by 1
$$;



-- Rule-based actions (PRD section 5). Each row is a suggested task; nothing is written until the user confirms.
--   1 qualified 7+ days without a deal -> review          5 forecast gap -> prioritise collectible deals
--   2 signed deal without invoice -> contracts follow-up   6 overspend vs budget -> review discretionary spend
--   3 overdue invoice -> finance escalation                7 underperforming bet -> diagnose before changing
--   4 deal untouched 14+ days -> review the next action
create or replace function get_rule_actions(as_of date)
returns table (rule_key text, title text, detail text, owner_id text, owner_name text, related_ids text[], suggested_task jsonb, hours numeric)
language sql stable as $$
  with rm as (select is_review_mode(as_of) r),
  w as (select owner_id, owner_name, count(*) n, array_agg(brand_id order by brand_id) ids from get_population(as_of, 'waiting_7d') group by 1, 2),
  nsi as (select o.owner_id, o.owner_name, array_agg(o.opportunity_id order by o.opportunity_id) ids, count(*) n
          from opportunities_asof(as_of) o
          where o.stage = 'partner_confirmed' and o.support_type = 'cash'
            and not exists (select 1 from payments p where p.opportunity_id = o.opportunity_id and p.invoice_date <= as_of) group by 1, 2),
  od as (select o.owner_id, o.owner_name, array_agg(p.opportunity_id order by p.opportunity_id) ids, count(*) n, sum(p.invoice_amount_inr - coalesce(p.received_amount_inr, 0)) amt
         from list_payments(as_of) p join opportunities_asof(as_of) o on o.opportunity_id = p.opportunity_id
         where p.status = 'overdue' group by 1, 2),
  st as (select s.owner_id, s.owner_name, array_agg(s.opportunity_id order by s.opportunity_id) ids, count(*) n from list_stale_opportunities(as_of, 14) s group by 1, 2),
  gap as (select f.gap_vs_base_inr g from get_forecast(as_of) f),
  coll as (select array_agg(x.opportunity_id order by x.expected_cash_before_event_inr desc) ids, count(*) n
           from (select * from get_forecast_deals(as_of) where expected_cash_before_event_inr > 0 order by expected_cash_before_event_inr desc limit 5) x),
  ov as (select string_agg(b.name, ', ') names, count(*) n, array_agg(b.scope_id) ids from get_budget_summary(as_of) b where b.budget_inr > 0 and b.total_cost_inr > b.budget_inr),
  uf as (select string_agg(bet, '; ') names, count(*) n, array_agg(key) ids from get_decision_flags(as_of) where flag in ('stop', 'change') and key not in ('pace', 'cash_plan')),
  hd as (select owner_id, owner_name from list_owners() order by owner_id limit 1),
  rows as (
    select '7d_review' k, 'Review ' || w.n || ' qualified brand' || case when w.n > 1 then 's' else '' end || ' waiting 7+ days' t,
           'Qualified 7 or more days ago with no deal (7-day rule)' d, w.owner_id oid, w.owner_name oname, w.ids ids, (w.n * 1.0) h from w
    union all
    select 'signed_no_invoice', 'Contracts follow-up: ' || nsi.n || ' signed deal' || case when nsi.n > 1 then 's' else '' end || ' without an invoice or schedule',
           'Confirmed cash deals with no invoice raised yet', nsi.owner_id, nsi.owner_name, nsi.ids, nsi.n * 1.0 from nsi
    union all
    select 'overdue_invoice', 'Finance escalation: ' || od.n || ' overdue invoice' || case when od.n > 1 then 's' else '' end || ' (simulated)',
           'Past the due date and unpaid', od.owner_id, od.owner_name, od.ids, od.n * 1.0 from od
    union all
    select 'stale_14d', 'Review the next action on ' || st.n || ' deal' || case when st.n > 1 then 's' else '' end || ' untouched for 14+ days',
           'No stage change in 14 days', st.owner_id, st.owner_name, st.ids, st.n * 2.5 from st
    union all
    select 'forecast_gap', 'Prioritise the ' || coll.n || ' most collectible open deals',
           'Forecast is below the Base comparison; these deals add the most expected cash before the event', null, null, coll.ids, coll.n * 2.0
    from coll, gap where gap.g > 0 and coll.n > 0
    union all
    select 'overspend', 'Review discretionary spend: ' || ov.names, 'Cost is above the budget set for it', null, null, ov.ids, 1.0 from ov where ov.n > 0
    union all
    select 'underperformance', 'Diagnose before changing: ' || uf.names, 'A bet is flagged change or stop: find the cause in the data first (stage leakage, owner load, sample size)', null, null, uf.ids, 2.0
    from uf where uf.n > 0
  )
  select r.k, r.t, r.d, r.oid, r.oname, r.ids,
         jsonb_build_object('title', r.t, 'description', r.d, 'owner_id', coalesce(r.oid, (select owner_id from hd)), 'due_date', as_of + 3, 'rule_key', r.k),
         r.h
  from rows r, rm where not rm.r
  order by case r.k when 'overdue_invoice' then 1 when 'signed_no_invoice' then 2 when '7d_review' then 3 when 'stale_14d' then 4 when 'forecast_gap' then 5 when 'overspend' then 6 else 7 end, r.oname
$$;

-- ---------- Monday brief ----------
create or replace function get_monday_brief(as_of date)
returns table (section text, ord int, title text, detail text, flag text, owner_id text, owner_name text,
               related_brand_id text, related_opportunity_id text, related_campaign_id text, initiative_id text, due_date date)
language sql stable as $$
  with rm as (select is_review_mode(as_of) r),
  p as (select * from get_pace(as_of)), t as (select * from get_targets(as_of)), rv as (select * from get_review_summary(as_of)),
  fl as (select * from get_decision_flags(as_of)),
  idle as (select owner_id, owner_name, sponsor_campaign_id, campaign_name, count(*) n from list_idle_qualified(as_of)
           where kind = 'warm' group by 1,2,3,4),
  stale as (select owner_id, owner_name, count(*) n from list_stale_opportunities(as_of, 14) group by 1,2),
  cand as (
    select 1 pri, i.n, 'Send proposals to ' || i.n || ' idle warm qualified brands (' || i.sponsor_campaign_id || ' ' || i.campaign_name || ')' title,
           'Qualified but no opportunity; the 7-day rule asks for a proposal within 7 days of qualifying. Rebalance: Pipeline > Assign idle brands' detail,
           i.owner_id, i.owner_name, i.sponsor_campaign_id camp, 'B2' ini
    from idle i
    union all
    select 2, s.n, 'Move or close ' || s.n || ' stale opportunities (no stage change in 14+ days)', 'Decide: send the proposal, negotiate, or mark lost',
           s.owner_id, s.owner_name, null, null from stale s
    union all
    select 3, 0, 'Ask each signed sponsor for 2 warm introductions', 'Warm intros are below 2 new brands a week',
           c.owner_id, c.owner_name, c.sponsor_campaign_id, 'B3'
    from sponsor_campaigns c, fl where c.sponsor_campaign_id = 'SC02' and fl.key = 'warm_intros' and fl.flag in ('change','stop')
    union all
    select 4, 0, 'Put the payment terms (net-14, sign by T-35) in every new proposal', 'Cash signed by T-35 and received by T-7 is below 85% (simulated payments)',
           i.owner_id, i.owner_name, null, 'B1'
    from initiatives i, fl where i.id = 'B1' and fl.key = 'payment_terms' and fl.flag in ('change','stop')
  ),
  ranked as (select cand.*, row_number() over (partition by pri order by n desc, title) rk from cand),
  top3 as (select * from ranked where not (select r from rm) order by rk, pri limit 3)
  select 'pace', 1, case when (select r from rm) then 'Review mode: event over' else 'Pace vs target' end,
         case when (select r from rm) then
           'Final: ' || rv.confirmed || ' of ' || rv.target || ' partnerships; ₹' || to_char(rv.never_closed_inr / 100000.0, 'FM990.0')
             || 'L of open pipeline never closed; ₹' || to_char(rv.received_before_event_inr / 100000.0, 'FM990.0') || 'L cash received before the event (simulated)'
         else p.confirmed || ' confirmed of ' || t.partnerships_goal || ' (' || t.target_version || '); pace needs ' || round(p.pace_needed, 1)
           || ' by now (' || round(coalesce(p.pace_ratio, 0) * 100) || '%); ' || p.days_to_event || ' days to the event' end,
         p.flag, null, null, null, null, null, null, null::date
  from p, t, rv
  union all
  select 'flag', 10 + row_number() over (order by priority)::int, bet || ': ' || rule, metric || ' → ' || action, flag,
         null, null, null, null, null, null, null::date
  from fl where flag in ('stop', 'escalate', 'change')
  union all
  select 'overdue', 100 + row_number() over (order by owner_name)::int, coalesce(owner_name, 'Unassigned') || ': ' || count(*) || ' overdue task(s)',
         string_agg(title, '; '), null, owner_id, owner_name, null, null, null, null, null::date
  from tasks where status <> 'done' and due_date < as_of group by owner_id, owner_name
  union all
  select 'action', 200 + t.rank, t.title, t.detail || case when t.expected_cash_inr is null then ' · cash: not estimated' else ' · ' || case t.impact when 'adds' then 'adds ₹' || to_char(t.expected_cash_inr, 'FM99,99,99,999') || ' to the forecast'
           when 'at risk' then '₹' || to_char(t.expected_cash_inr, 'FM99,99,99,999') || ' of forecast cash at risk' else '₹' || to_char(t.expected_cash_inr, 'FM99,99,99,999') || ' to collect' end end || ' · ' || t.hours || ' h [G]', null, t.owner_id, t.owner_name,
         null, null, null, t.initiative_id, t.due_date
  from get_top_actions(as_of) t where t.rank <= 3
  order by 2
$$;

-- ---------- audience (attendee dataset) ----------
-- Rules: check-ins deduplicated on event_id (at load); external people only (person_type = 'external');
-- a visit counts only if result = 'admitted' AND verification = 'verified'. Visitor-days = distinct (person, IST day).
-- Registered = external registrations created by the date (later cancellations still count as registrations created).
-- Visitor target = latest attendee Targets version effective by the date.
create or replace function get_audience(as_of date)
returns table (unique_visitors int, visitor_days int, day1_visitors int, day2_visitors int, registered int,
               visitor_goal numeric, registration_goal numeric, target_version text, event_held boolean, has_data boolean)
language sql stable as $$
  with v as (
    select c.person_id, ist_date(c.occurred_at) d
    from att_checkins c join att_people p on p.person_id = c.person_id
    where p.person_type = 'external' and c.result = 'admitted' and c.verification = 'verified' and c.occurred_at < cutoff(as_of)
  ),
  t as (select * from att_targets where effective_at < cutoff(as_of) order by effective_at desc limit 1)
  select (select count(distinct person_id) from v)::int,
         (select count(*) from (select distinct person_id, d from v) x)::int,
         (select count(distinct person_id) from v where d = ist_date(event_start()))::int,
         (select count(distinct person_id) from v where d = ist_date(event_start()) + 1)::int,
         (select count(*) from att_registrations r join att_people p on p.person_id = r.person_id
           where p.person_type = 'external' and r.registered_at < cutoff(as_of))::int,
         (select unique_external_visitors_goal from t), (select registration_goal from t), (select target_version from t),
         as_of >= ist_date(event_start()),
         exists (select 1 from att_people)
$$;

-- ---------- deadlines (T-40 last proposal, T-30 MoU lock, T-7 cash chase) ----------
-- One row per opportunity that is open on the date, plus confirmed cash deals whose (simulated) invoice is not yet received.
-- Red when: still before proposal (prospecting/contacted) on or after T-40; not confirmed on or after T-30;
-- confirmed cash but unpaid on or after T-7. Before T-30, an open deal is "at risk of missing T-30" if it is before proposal
-- or has had no stage change for 14+ days; from T-30 on, every open deal has missed it.
create or replace function get_deadlines(as_of date)
returns table (opportunity_id text, opportunity_name text, brand_id text, brand_name text, owner_id text, owner_name text,
               stage text, support_type text, value_inr numeric, created_date date, event_date date,
               t40_date date, t30_date date, t7_date date, due_date date, received boolean, days_since_change int,
               red_t40 boolean, red_t30 boolean, red_t7 boolean, is_red boolean, at_risk_t30 boolean, reasons text,
               t35_date date, red_t35 boolean)
language sql stable as $$
  with d as (
    select ist_date(event_start()) ev,
           ist_date(event_start()) - th('deadline_last_proposal_days', 40)::int t40,
           ist_date(event_start()) - th('deadline_sign_by_days', 35)::int t35,
           ist_date(event_start()) - th('deadline_mou_lock_days', 30)::int t30,
           ist_date(event_start()) - th('deadline_cash_chase_days', 7)::int t7
  ),
  o as (
    select o.*, case when o.stage = 'partner_confirmed' then p.due_date end pay_due, -- an open deal has no invoice yet on this date
           (p.received_at is not null and p.received_at < cutoff(as_of)) got_paid
    from opportunities_asof(as_of) o left join payments p on p.opportunity_id = o.opportunity_id
    where o.is_open or (o.stage = 'partner_confirmed' and o.support_type = 'cash')
  ),
  f as (
    select o.*, d.*,
      (o.is_open and o.stage in ('prospecting','contacted') and as_of >= d.t40) r40,
      (o.is_open and as_of >= d.t30) r30,
      (o.is_open and as_of >= d.t35) r35,
      (o.stage = 'partner_confirmed' and not coalesce(o.got_paid, false) and as_of >= d.t7) r7
    from o, d
  )
  select f.opportunity_id, f.opportunity_name, f.brand_id, f.brand_name, f.owner_id, f.owner_name, f.stage, f.support_type,
         case when f.stage = 'partner_confirmed' then f.confirmed_value_inr else f.proposed_value_inr end,
         ist_date(f.created_at), f.ev, f.t40, f.t30, f.t7, f.pay_due, coalesce(f.got_paid, false), f.days_since_change,
         f.r40, f.r30, f.r7, f.r40 or f.r35 or f.r30 or f.r7,
         f.is_open and (as_of >= f.t30 or f.stage in ('prospecting','contacted') or f.days_since_change >= 14),
         nullif(concat_ws('; ',
           case when f.r40 then 'still ' || f.stage || ' after T-40 (last proposal date ' || to_char(f.t40, 'DD Mon YYYY') || ')' end,
           case when f.r35 and not f.r30 then 'not signed by T-35 (sign-by date ' || to_char(f.t35, 'DD Mon YYYY') || '; net-14 cash would fall due after T-21)' end,
           case when f.r30 then 'not confirmed after T-30 (MoU lock ' || to_char(f.t30, 'DD Mon YYYY') || ')' end,
           case when f.r7 then 'cash unpaid after T-7 (cash chase ' || to_char(f.t7, 'DD Mon YYYY') || '; simulated payment)' end), ''),
         f.t35, f.r35
  from f
  where f.is_open or not coalesce(f.got_paid, false)
  order by (f.r40 or f.r35 or f.r30 or f.r7) desc, f.r7 desc, f.r40 desc, f.created_at
$$;

-- Strategy flag for the Deadlines page: too many red deals is a strategy problem, not a task problem.
-- change = red share >= 30% (and 3+ red deals); stop = >= 50%. The dominant reason picks the matching initiative:
-- before proposal at T-40 -> B2 (7-day rule), not signed by T-35 or cash unpaid at T-7 -> B1 (payment terms), not confirmed at T-30 -> TARGET (pace).
create or replace function get_deadline_strategy(as_of date)
returns table (open_deals int, red_deals int, red_share numeric, red_t40 int, red_t35 int, red_t30 int, red_t7 int,
               flag text, initiative_id text, initiative_name text, action text)
language sql stable as $$
  with d as (select * from get_deadlines(as_of)),
  c as (
    select count(*)::int n, count(*) filter (where is_red)::int r,
           count(*) filter (where red_t40)::int r40, count(*) filter (where red_t35)::int r35,
           count(*) filter (where red_t30)::int r30, count(*) filter (where red_t7)::int r7 from d
  ),
  k as (
    select c.*, round(c.r::numeric / nullif(c.n, 0), 4) share,
           case when c.n = 0 then 'insufficient data'
                when c.r >= 3 and c.r::numeric / c.n >= th('deadline_red_stop', 0.5) then 'stop'
                when c.r >= 3 and c.r::numeric / c.n >= th('deadline_red_change', 0.3) then 'change'
                else 'on target' end flag,
           case when greatest(c.r40, c.r35 + c.r7, c.r30) = c.r35 + c.r7 and c.r35 + c.r7 > 0 then 'B1'
                when greatest(c.r40, c.r35 + c.r7, c.r30) = c.r40 and c.r40 > 0 then 'B2'
                when c.r30 > 0 then 'TARGET' end init
    from c
  )
  select k.n, k.r, k.share, k.r40, k.r35, k.r30, k.r7, k.flag, k.init, i.name,
         case when is_review_mode(as_of) then null
              when k.flag in ('change', 'stop') then initcap(k.flag) || ': ' || k.r || ' of ' || k.n || ' open deals are red (' || round(k.share * 100) || '%). Most are '
                || case k.init when 'B1' then 'unsigned at T-35 or unpaid at T-7' when 'B2' then 'still pre-proposal after T-40' else 'unconfirmed after T-30' end
                || '. Review the matching initiative: ' || coalesce(i.name, 'whole target') || '.'
              else null end
  from k left join initiatives i on i.id = k.init
$$;


-- Team view for the sponsorship head: per owner, brands, open deals, tasks, overdue tasks, deals at risk of missing T-30.
-- Team view. Estimated weekly hours per person (vs the 10 h/week capacity [A]): qualified brands awaiting handoff x 1 h
-- + open deals x the meeting hours left at their stage this week [G] (prospecting / contacted 2.5 h, proposal sent 2 h, negotiating 1 h)
-- + open tasks x 1 h.
create or replace function get_team(as_of date)
returns table (owner_id text, owner_name text, brands_owned int, open_deals int, open_pipeline_inr numeric, confirmed_deals int,
               open_tasks int, overdue_tasks int, at_risk_t30 int, red_deadlines int, t30_passed boolean,
               est_hours_week numeric, capacity_hours numeric, overloaded boolean,
               handoffs_waiting int, followups_due int, handoff_hours numeric, load_label text)
language sql stable as $$
  with dl as (select * from get_deadlines(as_of)),
  idle as (select owner_id, count(*) n from list_idle_qualified(as_of) group by 1),
  meet as (select owner_id, sum(case stage when 'prospecting' then 2.5 when 'contacted' then 2.5 when 'proposal_sent' then 2 when 'negotiating' then 1 else 0 end) h
           from opportunities_asof(as_of) where is_open group by 1),
  t as (select w.*, coalesce((select n from idle where idle.owner_id = w.owner_id), 0) * assumption_num('handoff_hours', 1)
                    + coalesce((select h from meet where meet.owner_id = w.owner_id), 0) + w.open_tasks * 1.0 hrs,
               assumption_num('team_hours_per_week', 10) cap
        from get_owner_workload(as_of) w)
  select t.owner_id, t.owner_name, t.brands_owned, t.open_opportunities, t.open_pipeline_inr, t.confirmed_deals, t.open_tasks, t.overdue_tasks,
         (select count(*) from dl where dl.owner_id = t.owner_id and dl.at_risk_t30)::int,
         (select count(*) from dl where dl.owner_id = t.owner_id and dl.is_red)::int,
         as_of >= ist_date(event_start()) - th('deadline_mou_lock_days', 30)::int,
         round(t.hrs, 1), t.cap, t.hrs > t.cap,
         coalesce((select n from idle where idle.owner_id = t.owner_id), 0)::int,
         (t.overdue_tasks + (select count(*) from list_stale_opportunities(as_of, 14) s where s.owner_id = t.owner_id))::int,
         coalesce((select n from idle where idle.owner_id = t.owner_id), 0) * assumption_num('handoff_hours', 1),
         case when t.hrs > t.cap then 'over capacity'
              when t.hrs >= 0.8 * t.cap then 'near capacity'
              else 'has room' end
           || case when coalesce((select n from idle where idle.owner_id = t.owner_id), 0) * assumption_num('handoff_hours', 1) * 2 >= t.hrs and t.hrs > 0 then ' (mostly handoffs)' else '' end
  from t
  order by t.open_opportunities desc, t.owner_name
$$;

-- ---------- copilot: context for draft_outreach ----------
-- Everything the analyst needs to draft an email and proposal outline for one brand (matched by id or name).
-- Suggested tier [A]: Title if the brand's 2025 deal (or, without one, its industry's median confirmed deal) is >= ₹2,50,000;
-- Gold if >= ₹1,50,000 or it had an activation; Partner if >= ₹95,000; else Associate. Prices from the tiers table [A].
create or replace function get_outreach_context(p_brand text, as_of date)
returns table (brand_id text, brand_name text, industry text, owner_id text, owner_name text, contact_name text, contact_title text,
               qualification_status text, last_interaction_at timestamptz, last_interaction_type text, last_interaction_outcome text,
               last_interaction_summary text, deal_2025_stage text, deal_2025_value_inr numeric, deal_2025_support_type text,
               activation_linked boolean, renewal_status text, industry_median_deal_inr numeric, suggested_tier text,
               tier_price_inr numeric, tier_basis text)
language sql stable as $$
  with b as (
    select * from brands x
    where x.brand_id = p_brand or x.brand_name ilike '%' || p_brand || '%'
    order by (x.brand_id = p_brand) desc, (lower(x.brand_name) = lower(p_brand)) desc, length(x.brand_name)
    limit 1
  ),
  o as (
    select x.* from opportunities_asof(as_of) x, b where x.brand_id = b.brand_id
    order by (x.stage = 'partner_confirmed') desc, x.created_at desc limit 1
  ),
  med as (
    select percentile_cont(0.5) within group (order by x.confirmed_value_inr) m
    from opportunities_asof(data_end_date()) x, b where x.stage = 'partner_confirmed' and x.industry = b.industry
  ),
  li as (
    select i.* from interactions_asof(as_of) i, b where i.brand_id = b.brand_id order by i.occurred_at desc limit 1
  ),
  ct as (
    select c.* from sponsor_contacts c, b where c.brand_id = b.brand_id
    order by (c.contact_id = (select primary_contact_id from partner_opportunities p where p.opportunity_id = (select opportunity_id from o))) desc nulls last,
             c.created_at limit 1
  ),
  v as (
    select b.*, (select case when stage = 'partner_confirmed' then confirmed_value_inr else proposed_value_inr end from o) dv,
           exists (select 1 from sponsor_activations a where a.brand_id = b.brand_id) act,
           (select round(m) from med) mv
    from b
  ),
  t as (
    select v.*, coalesce(v.dv, v.mv, 0) basis_v,
           case when coalesce(v.dv, v.mv, 0) >= 250000 then 'Title'
                when v.act or coalesce(v.dv, v.mv, 0) >= 150000 then 'Gold'
                when coalesce(v.dv, v.mv, 0) >= 95000 then 'Partner' else 'Associate' end tier
    from v
  )
  select t.brand_id, t.brand_name, t.industry, t.owner_id, t.owner_name, (select contact_name from ct), (select job_title from ct),
         (select q.qualification_status from qualification_asof(as_of) q where q.brand_id = t.brand_id),
         (select occurred_at from li), (select event_type from li), (select outcome from li), (select summary from li),
         (select stage from o), t.dv, (select support_type from o), t.act,
         coalesce((select r.status from renewals r where r.brand_id = t.brand_id), 'not a 2025 sponsor'), t.mv, t.tier,
         (select price_inr from tiers where tiers.tier = t.tier),
         case when t.act then 'had an activation in 2025'
              when t.dv is not null then '2025 deal value ' || t.dv
              when t.mv is not null then 'median confirmed deal in ' || t.industry || ' = ' || t.mv
              else 'no deal history; entry tier' end
  from t
$$;

-- ---------- written findings (Campaigns, Budgets): generated from the same as-of functions as the tables beside them ----------
create or replace function get_findings(as_of date)
returns table (key text, text text, value numeric, value_inr numeric)
language sql stable as $$
  with c as (select * from compare_campaigns(as_of) where kind = 'cold'),
  conf as (select o.brand_name, o.campaign_name, o.confirmed_value_inr from opportunities_asof(as_of) o where o.kind = 'cold' and o.stage = 'partner_confirmed'),
  wd as (select o.brand_name, o.campaign_name from opportunities_asof(as_of) o where o.kind = 'cold' and o.stage = 'withdrawn'),
  cu as (select * from get_cold_unqualified(as_of)),
  b as (select coalesce(sum(raised_inr), 0) r from get_budget_summary(as_of) where scope = 'campaign' and scope_id in (select sponsor_campaign_id from c))
  select 'cold_confirmed',
         case when (select count(*) from conf) > 0 then
           'Cold campaigns had ' || (select count(*) from conf) || ' confirmed deal' || case when (select count(*) from conf) > 1 then 's' else '' end || ' on ' || to_char(as_of, 'DD Mon YYYY') || ': '
             || (select string_agg(brand_name || ' (' || campaign_name || ', ₹' || to_char(confirmed_value_inr, 'FM99,99,99,999') || ')', '; ') from conf)
             || ', against ' || (select sum(opportunities) from c) || ' cold opportunities.'
         else 'Cold campaigns had 0 confirmed deals on ' || to_char(as_of, 'DD Mon YYYY') || ' (0 kept)'
              || coalesce('; ' || (select string_agg(brand_name || ' (' || campaign_name || ') signed and then withdrew', '; ') from wd), '') || '.' end,
         (select coalesce(sum(confirmed), 0) from c), (select coalesce(sum(confirmed_value_inr), 0) from c)
  union all
  select 'cold_unqualified', cu.never_qualified || ' of ' || cu.cold_opportunities || ' cold opportunities were opened for brands that were never qualified.',
         cu.never_qualified, null from cu
  union all
  select 'cold_raised', case when b.r > 0 then 'Cold campaigns raised ₹' || to_char(b.r, 'FM99,99,99,999') || ' in confirmed value.' else 'Cold campaigns raised nothing.' end,
         null, b.r from b
$$;
