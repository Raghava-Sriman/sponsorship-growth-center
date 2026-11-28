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
              when v.d <= th('pace_stop_days_before', 30) and v.c / v.p < th('pace_stop_below', 0.6) then 'stop'
              when v.c / v.p < th('pace_change_below', 0.8) then 'change'
              when v.c / v.p >= 1 and (th('pace_scale_weeks', 2) < 2 or coalesce(v.c1 / nullif(v.p1, 0), 0) >= 1) then 'scale'
              else 'on target' end,
         case when v.p = 0 then 'No 2025 confirmations yet at this point in the season'
              when v.d <= th('pace_stop_days_before', 30) and v.c / v.p < th('pace_stop_below', 0.6) then 'Under 60% of pace at T-30: stop the stretch, protect the base'
              when v.c / v.p < th('pace_change_below', 0.8) then 'Under 80% of pace: change the plan: move inbound-page people to warm intros, send proposals faster'
              when v.c / v.p >= 1 and (th('pace_scale_weeks', 2) < 2 or coalesce(v.c1 / nullif(v.p1, 0), 0) >= 1)
                then 'Ahead 2 weeks running: re-check the target against slots, hours and the cash forecast (never raised automatically)'
              when v.c / v.p >= 1 then 'Ahead of pace this week; scale only if it holds next week'
              else 'On pace (80% to under 100%)' end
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
              when a.rate >= th('sla_need', 0.8) then 'scale'
              when a.rate >= th('sla_escalate_below', 0.5) then 'change'
              when coalesce(b.rate, 1) < th('sla_escalate_below', 0.5) then 'escalate'
              else 'change' end,
         case when i.n = 0 then 'ok' when i.late > 0 then 'escalate' else 'change' end,
         round((a.cohort - a.never_proposed)::numeric / nullif(a.cohort, 0), 4),
         case when a.cohort < th('sla_min_cohort', 15) then 'insufficient data'
              when (a.cohort - a.never_proposed)::numeric / a.cohort >= th('sla_coverage_need', 0.9) then 'on target'
              when (a.cohort - a.never_proposed)::numeric / a.cohort >= 0.7 then 'change'
              else 'escalate' end
  from a, b, i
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
declare r record; o record; best text; load jsonb := '{}'::jsonb; owned jsonb := '{}'::jsonb; names jsonb := '{}'::jsonb; before jsonb := '{}'::jsonb;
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
    select k into best from jsonb_object_keys(load) k
      order by (load->>k)::int, (owned->>k)::int, k limit 1;
    load := jsonb_set(load, array[best], to_jsonb((load->>best)::int + 1));
    brand_id := r.brand_id; brand_name := r.brand_name; industry := r.industry; kind := r.kind; campaign_name := r.campaign_name;
    qualified_at := r.qualified_at; days_waiting := r.days_since_qualified;
    current_owner_id := r.owner_id; current_owner_name := r.owner_name;
    suggested_owner_id := best; suggested_owner_name := names->>best;
    owner_open_before := (before->>best)::int; owner_load_after := (load->>best)::int;
    escalate := r.days_since_qualified >= th('sla_days', 7);
    reason := 'Lowest load (open opportunities + open tasks): ' || (names->>best) || ' had ' || (before->>best) || ' open (' || (load->>best) || ' after this batch)'
              || case when r.owner_id = best then '; stays with the current owner' else '; moved from ' || coalesce(r.owner_name, 'no owner') end
              || case when r.days_since_qualified >= th('sla_days', 7) then '. Waiting ' || r.days_since_qualified || ' days: escalate to the head' else '' end;
    return next;
  end loop;
end $$;

-- ---------- bet 5: inbound sponsor page ----------
-- KPI: new inbound brands per week (first web_inbound touch, Partner Interest Form in 2025), average of the last 2 weeks.
-- Bands: 2+ a week = scale; 1 to under 2 = on target; under 1 = change; under 3 in total by week 6 = stop.
create or replace function get_inbound_page(as_of date)
returns table (total_inbound int, last_week int, prev_week int, per_week numeric, need numeric, season_week int, flag text)
language sql stable as $$
  with f as (
    select brand_id, min(occurred_at) first_at from interactions_asof(as_of) where event_type = 'web_inbound' group by brand_id
  ),
  w as (
    select count(*)::int total,
           count(*) filter (where first_at >= cutoff(as_of - 7))::int lw,
           count(*) filter (where first_at >= cutoff(as_of - 14) and first_at < cutoff(as_of - 7))::int pw
    from f
  )
  select w.total, w.lw, w.pw, round((w.lw + w.pw) / 2.0, 1), th('inbound_need_per_week', 1), season_week(as_of),
         case when season_week(as_of) >= th('inbound_stop_by_week', 6) and w.total < th('inbound_stop_below', 3) then 'stop'
              when season_week(as_of) < th('inbound_min_weeks', 3) then 'insufficient data'
              when (w.lw + w.pw) / 2.0 >= th('inbound_scale_per_week', 2) then 'scale'
              when (w.lw + w.pw) / 2.0 >= th('inbound_need_per_week', 1) then 'on target'
              else 'change' end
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
         case when coalesce(y.n, 0) < th('min_sample', 10) then 'insufficient data'
              when y.sh >= th('upfront_need', 0.85) then 'scale'
              when y.sh >= th('upfront_stop_below', 0.7) then 'change'
              when ist_date(event_start()) - as_of <= th('upfront_stop_days_before', 30) then 'stop'
              else 'change' end,
         m.n, m.ok, round(m.ok::numeric / nullif(m.n, 0), 4),
         case when m.n < th('terms_min_matured', 10) then 'insufficient data'
              when m.ok::numeric / m.n >= assumption_num('on_time_payment_rate', 0.97) then 'on target'
              else 'change' end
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
              when k.kd <= th('pace_stop_days_before', 30) and r.rec / (p.b * s.share) < th('pace_stop_below', 0.6) then 'stop'
              when r.rec / (p.b * s.share) < th('pace_change_below', 0.8) then 'change'
              when r.rec / (p.b * s.share) >= 1 then 'scale'
              else 'on target' end
  from k, s, p, r
$$;

-- ---------- decision flags (slide 3) ----------
-- Bands never overlap: e.g. >= 85% scale / 70% to < 85% change / < 70% stop.
-- "insufficient data" when a rate rests on fewer than 10 cases (min_sample) or a weekly KPI has under 3 weeks (min_weeks).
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
                  string_agg('week to ' || to_char(week_ending, 'DD Mon') || ': ' || new_warm_brands, ', ' order by week_ending) txt from warm),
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
    select 'pace' key, 'Whole target' bet, 'Deals confirmed vs pace (2025 curve x 28/25)' rule,
           p.confirmed || ' confirmed vs ' || round(p.pace_needed, 1) || ' needed by now (' || round(coalesce(p.pace_ratio, 0) * 100) || '% of pace); milestones: '
             || round(p.pace_t45) || ' by T-45, ' || round(p.pace_t30) || ' by T-30' metric,
           '100% of pace' need, '>= 100% two weeks running scale (re-check the target, never auto-raise); 80% to < 100% on target; < 80% change; < 60% at T-30 stop' threshold, p.flag, p.action,
           case p.flag when 'stop' then 1 when 'change' then 5 else 50 end priority
    from pace p
    union all
    select 'cash_plan', 'Whole target', 'Cash received before the fest vs the weekly plan (simulated payments)',
           '₹' || to_char(c.received_inr / 100000.0, 'FM990.0') || 'L received vs ₹' || to_char(c.plan_to_date_inr / 100000.0, 'FM990.0')
             || 'L planned by now (' || round(coalesce(c.ratio, 0) * 100) || '%); plan by the fest ₹' || to_char(c.plan_base_inr / 100000.0, 'FM990.0')
             || 'L base, ₹' || to_char(c.plan_stretch_inr / 100000.0, 'FM990.0') || 'L stretch',
           '100% of the weekly plan', '>= 100% scale; 80% to < 100% on target; < 80% change; < 60% at T-30 stop', c.flag,
           case c.flag when 'stop' then 'Under 60% of the cash plan at T-30: chase every unpaid invoice, offer the bonus for upfront payment'
                       when 'change' then 'Under 80% of the cash plan: invoice the day the MoU is signed, push the advance-payment offer'
                       when 'scale' then 'Ahead of the cash plan: keep the terms, open Title-tier talks'
                       when 'on target' then 'On the cash plan' else 'No cash plan yet' end,
           case c.flag when 'stop' then 2 when 'change' then 6 else 51 end
    from cp c
    union all
    select 'payment_terms', 'Bet 1 Payment terms', 'At T-30: value of signed cash scheduled (due) before T-7 (simulated payments)',
           pt.deals || ' cash deals signed by T-35 (' || to_char(pt.sign_by_date, 'DD Mon') || '), ₹' || to_char(pt.signed_cash_inr / 100000.0, 'FM990.0') || 'L; '
             || case when pt.measured then round(coalesce(pt.share, 0) * 100) || '% received by T-7 (' || to_char(pt.t7_date, 'DD Mon') || ')'
                     else round(coalesce(pt.share, 0) * 100) || '% scheduled (due) by T-7 (' || to_char(pt.t7_date, 'DD Mon') || '), leading read until T-7' end,
           round(th('upfront_need', 0.85) * 100) || '%',
           '>= 85% scale; 70% to < 85% change; < 70% at T-30 stop', pt.flag,
           case pt.flag when 'insufficient data' then 'Fewer than 10 cash deals signed by T-35 yet: keep pushing the sign-by date'
                        when 'scale' then 'Offer the terms to every sponsor'
                        when 'change' then 'Richer bonus for late signers'
                        when 'stop' then 'Drop the bonus; chase 50% advances'
                        else '-' end,
           case pt.flag when 'stop' then 2 when 'change' then 7 else 45 end
    from pt
    union all
    select 'payment_on_time', 'Bet 1 Payment terms', 'During collection: matured invoices paid on time (simulated payments)',
           pt.paid_on_time || ' of ' || pt.matured || ' matured invoices paid by their due date'
             || case when pt.matured > 0 then ' (' || round(coalesce(pt.on_time_share, 0) * 100) || '%)' else '' end,
           round(assumption_num('on_time_payment_rate', 0.97) * 100) || '% [A]',
           '>= 97% on target; < 97% change; insufficient data under ' || th('terms_min_matured', 10) || ' matured invoices', pt.flag_on_time,
           case pt.flag_on_time when 'insufficient data' then 'Fewer than ' || th('terms_min_matured', 10) || ' invoices have matured: no verdict yet'
                                when 'on target' then 'Collection on time: keep invoicing the day the MoU is signed'
                                else 'Chase every invoice past its due date; call the sponsor finance contact' end,
           case pt.flag_on_time when 'change' then 7 else 47 end
    from pt
    union all
    select 'seven_day', 'Bet 2 7-day rule', 'Proposal sent within 7 days of qualifying',
           s.proposed_within || ' of ' || s.cohort || ' (' || round(coalesce(s.rate, 0) * 100) || '%); median ' || coalesce(s.median_days_to_proposal::text, '-')
             || ' days to proposal; ' || s.never_proposed || ' never got one',
           round(th('sla_need', 0.8) * 100) || '%', '>= 80% scale; 50% to < 80% change; < 50% two weeks running escalate; insufficient data under ' || th('sla_min_cohort', 15) || ' qualified brands', s.flag,
           case s.flag when 'scale' then 'Give owners more brands' when 'change' then 'Proposal templates; draft within 2 days of qualifying'
                       when 'escalate' then 'Head clears the backlog: every qualified brand gets a proposal this week'
                       else 'Fewer than ' || th('sla_min_cohort', 15) || ' qualified brands old enough to judge' end,
           case s.flag when 'escalate' then 3 when 'change' then 6 else 42 end
    from sd s
    union all
    select 'seven_day_coverage', 'Bet 2 7-day rule', 'Coverage: qualified brands that get a proposal (any time)',
           (s.cohort - s.never_proposed) || ' of ' || s.cohort || ' (' || round(coalesce(s.coverage, 0) * 100) || '%)',
           round(th('sla_coverage_need', 0.9) * 100) || '%', '>= 90% on target; 70% to < 90% change; < 70% escalate', s.flag_coverage,
           case s.flag_coverage when 'on target' then 'Coverage on target' when 'change' then 'Every idle qualified brand gets an owner and a proposal date'
                                when 'escalate' then 'Head reviews every qualified brand without a proposal this week' else 'Not enough qualified brands yet' end,
           case s.flag_coverage when 'escalate' then 4 when 'change' then 7 else 44 end
    from sd s
    union all
    select 'idle_qualified', 'Bet 2 7-day rule', 'Idle qualified brands (qualified, no opportunity); target 0',
           s.idle_qualified || ' idle (' || s.idle_warm || ' warm); ' || s.idle_over_7_days || ' waiting 7+ days',
           '0', '0 ok; any idle = change; any waiting 7+ days = escalate', s.flag_idle,
           case s.flag_idle when 'ok' then 'No idle qualified brands'
                            when 'change' then 'Assign each to the account owner with the lowest load (open opportunities + open tasks)'
                            else 'Escalate: assign each to the account owner with the lowest load (open opportunities + open tasks) and send the proposal this week' end,
           case s.flag_idle when 'escalate' then 3 when 'change' then 4 else 43 end
    from sd s
    union all
    select 'warm_intros', 'Bet 3 Warm-intro engine', 'New warm brands per week -> decision-maker meetings',
           w.txt || '; ' || mt.m || ' of ' || mt.p || ' warm brands had a meeting',
           th('warm_need_per_week', 2) || ' per week',
           '>= 2 a week for 2 weeks scale; 1 to < 2 change; < 1 from week ' || th('warm_stop_by_week', 4) || ' stop',
           case when season_week(as_of) < th('warm_min_weeks', 2) or mt.p < th('warm_min_asks', 10) then 'insufficient data'
                when w.mn >= th('warm_need_per_week', 2) then 'scale'
                when w.latest < th('warm_stop_below', 1) and season_week(as_of) >= th('warm_stop_by_week', 4) then 'stop'
                else 'change' end,
           case when season_week(as_of) < th('warm_min_weeks', 2) or mt.p < th('warm_min_asks', 10) then 'Under 2 weeks of data or fewer than 10 intro asks: no verdict yet'
                when w.mn >= th('warm_need_per_week', 2) then 'Move 2 more people into warm intros'
                when w.latest < th('warm_stop_below', 1) and season_week(as_of) >= th('warm_stop_by_week', 4) then 'Under 1 new warm brand a week: move people back to in-kind'
                else 'Switch source: renewals of 2025 sponsors, alumni, faculty' end,
           case when w.mn >= th('warm_need_per_week', 2) then 40 when w.latest < th('warm_stop_below', 1) then 3 else 8 end
    from wagg w, mt
    union all
    select 'addons', 'Bet 4 Outcome add-ons', 'Share of proposals with a +₹50,000 outcome add-on; guardrail: average cash deal >= ₹1.0L',
           a.addons || ' of ' || a.tiered || ' proposals with a 2026 tier have an add-on; average cash deal ₹' || to_char(coalesce(a.avg_deal, 0), 'FM99,99,999')
             || case when a.tiered = 0 then ' (2025 data records no tiers or add-ons)' else '' end,
           round(th('addon_need', 0.25) * 100) || '%', '>= 25% scale; 10% to < 25% change; < 10% stop; average deal < ₹1.0L = change; insufficient data under 15 offers',
           case when a.tiered < th('addon_min_offers', 15) then 'insufficient data'
                when coalesce(a.avg_deal, 0) < th('addon_avg_deal_floor', 100000) then 'change'
                when a.addons::numeric / a.tiered >= th('addon_need', 0.25) then 'scale'
                when a.addons::numeric / a.tiered >= th('addon_stop_below', 0.1) then 'change'
                else 'stop' end,
           case when a.tiered < th('addon_min_offers', 15) then 'Fewer than 15 offers: record the tier and add-on on every 2026 proposal'
                when coalesce(a.avg_deal, 0) < th('addon_avg_deal_floor', 100000) then 'Average deal under ₹1.0L: stop discounting the base package'
                when a.addons::numeric / a.tiered >= th('addon_need', 0.25) then 'Keep the add-on in every proposal'
                when a.addons::numeric / a.tiered >= th('addon_stop_below', 0.1) then 'Tie the add-on to one sponsor goal, price it upfront'
                else 'Drop the add-on' end,
           case when a.tiered < th('addon_min_offers', 15) then 70 else 20 end
    from ad a
    union all
    select 'inbound_page', 'Bet 5 Inbound sponsor page', 'New inbound brands per week -> meeting rate',
           n.last_week || ' last week, ' || n.prev_week || ' the week before (' || n.per_week || ' a week); ' || n.total_inbound
             || ' inbound brands so far; season week ' || n.season_week,
           th('inbound_need_per_week', 1) || ' per week',
           '>= 2 a week scale; 1 to < 2 on target; < 1 change; < ' || th('inbound_stop_below', 3) || ' in total by week ' || th('inbound_stop_by_week', 6) || ' stop',
           n.flag,
           case n.flag when 'scale' then 'Link the page from every fest channel'
                       when 'on target' then 'Keep the page live; route every form lead to an owner within 2 days'
                       when 'stop' then 'Stop promoting the page; move its people to warm intros'
                       when 'insufficient data' then 'Under 3 weeks of data: no verdict yet'
                       else 'Add the rate card to every outreach mail' end,
           case n.flag when 'stop' then 9 when 'change' then 10 else 46 end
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

-- ---------- forecast to event day ----------
-- Stage close rates, split by channel kind (warm = warm intros and inbound, cold = outreach), computed ONLY from history before the as-of date:
-- of the deals closed (confirmed, lost or withdrawn) by the date that had reached the stage by the date, the share that were confirmed.
-- A kind with fewer than forecast_min_closed (5) closed deals for a stage falls back to all channels together; the basis column says which.
-- Light additive smoothing: rate = (confirmed + a) / (closed + 2a), a = forecast_smoothing (0.1, editable), so no rate is exactly 1.0 or 0
-- (16 of 16 warm -> 16.1 / 16.2 = 0.994; 1 of 5 cold -> 1.1 / 5.2 = 0.212).
-- raw_rate keeps the unsmoothed share. Opportunities created in the app (created_in_app: rebalancing, Open opportunity, New deal)
-- have no history of their own, so get_forecast_stages gives them the Plan page's new-opportunity close rate (close_rate_new, 0.50 [A]).
-- Nothing here reads tasks or any later history, so only opportunity creation and stage changes move the forecast.
drop function if exists get_stage_close_rates();
drop function if exists get_stage_close_rates(date);
create or replace function get_stage_close_rates(as_of date)
returns table (kind text, stage text, closed_deals int, confirmed_deals int, close_rate numeric, rate_basis text, raw_rate numeric)
language sql stable as $$
  with st as (select unnest(array['prospecting','contacted','proposal_sent','negotiating']) stage),
  k as (select unnest(array['warm','cold']) kind),
  o as (select x.opportunity_id, coalesce(x.kind, 'warm') kind, x.stage from opportunities_asof(as_of) x
        join partner_opportunities po on po.opportunity_id = x.opportunity_id
        where x.stage in ('partner_confirmed', 'lost', 'withdrawn') and not po.created_in_app),
  r as (select distinct h.opportunity_id, h.stage from opportunity_history h where h.effective_at < cutoff(as_of)),
  b as (select o.kind, r.stage, (o.stage = 'partner_confirmed') won from o join r on r.opportunity_id = o.opportunity_id),
  per as (select st.stage, k.kind, count(b.stage)::int n, count(*) filter (where b.won)::int w
          from st cross join k left join b on b.stage = st.stage and b.kind = k.kind group by st.stage, k.kind),
  allk as (select stage, sum(n)::int n, sum(w)::int w from per group by stage)
  select per.kind, per.stage,
         case when per.n >= th('forecast_min_closed', 5) then per.n else a.n end,
         case when per.n >= th('forecast_min_closed', 5) then per.w else a.w end,
         round(case when per.n >= th('forecast_min_closed', 5) then (per.w + th('forecast_smoothing', 0.1)) / (per.n + 2 * th('forecast_smoothing', 0.1))
                    else (a.w + th('forecast_smoothing', 0.1)) / (a.n + 2 * th('forecast_smoothing', 0.1)) end, 4),
         case when per.n >= th('forecast_min_closed', 5) then per.kind || ' deals: (' || per.w || ' confirmed + ' || th('forecast_smoothing', 0.1) || ') / (' || per.n || ' closed + ' || 2 * th('forecast_smoothing', 0.1) || ')'
              when a.n > 0 then 'all channels (only ' || per.n || ' closed ' || per.kind || ' deals so far): (' || a.w || ' + ' || th('forecast_smoothing', 0.1) || ') / (' || a.n || ' + ' || 2 * th('forecast_smoothing', 0.1) || ')'
              else 'no closed deals yet: 0.5' end,
         round(case when per.n >= th('forecast_min_closed', 5) then per.w::numeric / per.n when a.n > 0 then a.w::numeric / a.n else 0 end, 4)
  from per join allk a on a.stage = per.stage
  order by array_position(array['prospecting','contacted','proposal_sent','negotiating'], per.stage), per.kind
$$;

drop function if exists get_forecast_stages(date);
create or replace function get_forecast_stages(as_of date)
returns table (stage text, kind text, open_opportunities int, open_value_inr numeric, open_cash_value_inr numeric, close_rate numeric, rate_basis text,
               expected_deals numeric, expected_value_inr numeric, expected_cash_inr numeric)
language sql stable as $$
  with o as (select x.opportunity_id, coalesce(x.kind, 'warm') kind, x.stage, x.proposed_value_inr, x.support_type, po.created_in_app new_opp
             from opportunities_asof(as_of) x join partner_opportunities po on po.opportunity_id = x.opportunity_id where x.is_open),
  cn as (select coalesce((select value from assumptions where key = 'close_rate_new'), 0.50) rate),
  hist as (
    select r.stage, r.kind, count(o.opportunity_id)::int n, coalesce(sum(o.proposed_value_inr), 0) v,
           coalesce(sum(o.proposed_value_inr) filter (where o.support_type = 'cash'), 0) cv, r.close_rate rate, r.rate_basis basis, 0 sort
    from get_stage_close_rates(as_of) r left join o on o.stage = r.stage and o.kind = r.kind and not o.new_opp
    group by r.stage, r.kind, r.close_rate, r.rate_basis
  ),
  nw as (
    select o.stage, 'new' kind, count(*)::int n, coalesce(sum(o.proposed_value_inr), 0) v,
           coalesce(sum(o.proposed_value_inr) filter (where o.support_type = 'cash'), 0) cv, cn.rate,
           'new opportunity (opened in the app): Plan page new-opportunity close rate ' || cn.rate || ' [A]' basis, 1 sort
    from o, cn where o.new_opp group by o.stage, cn.rate
  ),
  u as (select * from hist union all select * from nw)
  select u.stage, u.kind, u.n, u.v, u.cv, u.rate, u.basis, round(u.n * u.rate, 2), round(u.v * u.rate, 2), round(u.cv * u.rate, 2)
  from u
  order by u.sort, array_position(array['prospecting','contacted','proposal_sent','negotiating'], u.stage), u.kind
$$;

-- Projected cash before the event = simulated invoices already due before the event
--   + expected cash from open deals, only if a deal confirmed today would fall due before the event.
create or replace function get_forecast(as_of date)
returns table (as_of_date date, confirmed int, expected_new_deals numeric, projected_confirmed numeric, target numeric,
               projected_vs_target numeric, confirmed_value_inr numeric, expected_new_value_inr numeric, projected_value_inr numeric,
               cash_due_before_event_inr numeric, expected_new_cash_inr numeric, new_deals_can_pay_before_event boolean,
               projected_cash_before_event_inr numeric, plan_2025_lakh numeric, plan_base_lakh numeric, plan_stretch_lakh numeric, note text,
               coverage numeric, weighted_pipeline_deals numeric, plan_low_lakh numeric)
language sql stable as $$
  with t as (select * from get_targets(as_of)),
  f as (select * from get_funnel(as_of)),
  s as (select sum(expected_deals) d, sum(expected_value_inr) v, sum(expected_cash_inr) c from get_forecast_stages(as_of)),
  c as (select * from get_cash_position(as_of)),
  pl as (select max(collected_lakh) filter (where scenario = '2025') p25, max(collected_lakh) filter (where scenario = 'Base') pb,
                max(collected_lakh) filter (where scenario = 'Stretch') ps, max(collected_lakh) filter (where scenario = 'Low') plo from plan_scenarios()),
  ok as (select as_of + setting_num('payment_terms_days', 21)::int < ist_date(event_start()) can_pay)
  select as_of, t.partnerships_actual, round(s.d, 2), round(t.partnerships_actual + s.d, 1), t.partnerships_goal,
         round((t.partnerships_actual + s.d) / nullif(t.partnerships_goal, 0), 4),
         f.confirmed_value_inr, round(s.v, 0), round(f.confirmed_value_inr + s.v, 0),
         c.due_before_event_inr, round(case when ok.can_pay then s.c else 0 end, 0), ok.can_pay,
         round(c.due_before_event_inr + case when ok.can_pay then s.c else 0 end, 0),
         pl.p25, pl.pb, pl.ps,
         'Open deals x close rate for their stage and channel (warm / cold) = (confirmed + 0.1) / (closed + 0.2) (light smoothing, editable), from deals closed before this date only; opportunities opened in the app use the Plan page new-opportunity close rate (0.50 [A]). Coverage = (signed + weighted pipeline) / target. Cash uses simulated payment terms; the Plan page is the 2026 model.',
         round((t.partnerships_actual + s.d) / nullif(t.partnerships_goal, 0), 4), round(s.d, 2), pl.plo
  from t, f, s, c, pl, ok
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
               cash_raised_inr numeric, cost_per_rupee_raised numeric, simulated boolean, budget_source text)
language sql stable as $$
  with items as (
    select 'campaign' scope, c.sponsor_campaign_id scope_id, c.campaign_name nm,
           (select f.confirmed_value_inr from get_funnel(as_of, c.sponsor_campaign_id) f) raised,
           (select f.confirmed_cash_inr from get_funnel(as_of, c.sponsor_campaign_id) f) cash
    from sponsor_campaigns c
    union all
    select 'initiative', i.id, i.name, null, null from initiatives i where i.id <> 'TARGET'
  )
  select it.scope, it.scope_id, it.nm, b.budget_inr,
         coalesce(sum(x.amount_inr) filter (where x.category = 'collateral'), 0),
         coalesce(sum(x.amount_inr) filter (where x.category = 'activation delivery'), 0),
         coalesce(sum(x.amount_inr) filter (where x.category = 'stall'), 0),
         coalesce(sum(x.amount_inr) filter (where x.category = 'travel'), 0),
         coalesce(sum(x.amount_inr), 0), b.budget_inr - coalesce(sum(x.amount_inr), 0), it.raised, it.cash,
         round(coalesce(sum(x.amount_inr), 0) / nullif(it.raised, 0), 4),
         coalesce(b.simulated, true) or coalesce(bool_or(x.simulated), false), b.source
  from items it
  left join budgets b on b.scope = it.scope and b.scope_id = it.scope_id
  left join costs x on x.scope = it.scope and x.scope_id = it.scope_id
  group by it.scope, it.scope_id, it.nm, b.budget_inr, b.simulated, b.source, it.raised, it.cash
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
  select 'action', 200 + row_number() over (order by rk, pri)::int, title, detail, null, owner_id, owner_name,
         null, null, camp, ini, as_of + 7
  from top3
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
    select o.*, p.due_date pay_due, (p.received_at is not null and p.received_at < cutoff(as_of)) got_paid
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
           case when f.r40 then 'still ' || f.stage || ' after T-40 (last proposal date ' || to_char(f.t40, 'DD Mon') || ')' end,
           case when f.r35 and not f.r30 then 'not signed by T-35 (sign-by date ' || to_char(f.t35, 'DD Mon') || '; net-14 cash would fall due after T-21)' end,
           case when f.r30 then 'not confirmed after T-30 (MoU lock ' || to_char(f.t30, 'DD Mon') || ')' end,
           case when f.r7 then 'cash unpaid after T-7 (cash chase ' || to_char(f.t7, 'DD Mon') || '; simulated payment)' end), ''),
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
create or replace function get_team(as_of date)
returns table (owner_id text, owner_name text, brands_owned int, open_deals int, open_pipeline_inr numeric, confirmed_deals int,
               open_tasks int, overdue_tasks int, at_risk_t30 int, red_deadlines int, t30_passed boolean)
language sql stable as $$
  with dl as (select * from get_deadlines(as_of))
  select w.owner_id, w.owner_name, w.brands_owned, w.open_opportunities, w.open_pipeline_inr, w.confirmed_deals, w.open_tasks, w.overdue_tasks,
         (select count(*) from dl where dl.owner_id = w.owner_id and dl.at_risk_t30)::int,
         (select count(*) from dl where dl.owner_id = w.owner_id and dl.is_red)::int,
         as_of >= ist_date(event_start()) - th('deadline_mou_lock_days', 30)::int
  from get_owner_workload(as_of) w
  order by w.open_opportunities desc, w.owner_name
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

