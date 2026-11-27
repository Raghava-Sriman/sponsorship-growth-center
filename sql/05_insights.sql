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
    select k.d, (select partnerships_actual from get_targets(as_of)) c, pace_needed(k.d) p from k
  )
  select as_of, v.d, v.c, round(v.p, 2), round(v.c / nullif(v.p, 0), 4), round(pace_needed(45), 2), round(pace_needed(30), 2),
         th('pace_target_total', 28),
         case when v.p = 0 then 'no data'
              when v.d <= th('pace_stop_days_before', 30) and v.c / v.p < th('pace_stop_below', 0.6) then 'stop'
              when v.c / v.p < th('pace_change_below', 0.8) then 'change'
              else 'ok' end,
         case when v.p = 0 then 'No 2025 confirmations yet at this point in the season'
              when v.d <= th('pace_stop_days_before', 30) and v.c / v.p < th('pace_stop_below', 0.6) then 'Under 60% of pace at T-30: stop the stretch, protect the base'
              when v.c / v.p < th('pace_change_below', 0.8) then 'Under 80% of pace: change the plan: move inbound-page people to warm intros, send proposals faster'
              else 'On pace' end
  from v
$$;

-- ---------- bet 3: 7-day rule (two metrics) ----------
-- (a) Share of qualified brands (first qualified at least N days before the cutoff) with an opportunity opened within N days.
-- (b) Median days from first qualified to first proposal_sent.
create or replace function seven_day_rate(as_of date) returns table (cohort int, opened_within int, never_opened int, rate numeric, max_days numeric)
language sql stable as $$
  with q as (
    select * from qualification_asof(as_of)
    where qualification_status = 'qualified'
      and first_qualified_at <= cutoff(as_of) - make_interval(days => th('sla_days', 7)::int)
  ),
  o as (
    select q.brand_id, q.first_qualified_at,
      (select min(po.created_at) from partner_opportunities po where po.brand_id = q.brand_id and po.created_at < cutoff(as_of)) opened
    from q
  )
  select count(*)::int,
         count(*) filter (where opened <= first_qualified_at + make_interval(days => th('sla_days', 7)::int))::int,
         count(*) filter (where opened is null)::int,
         round(count(*) filter (where opened <= first_qualified_at + make_interval(days => th('sla_days', 7)::int))::numeric / nullif(count(*), 0), 4),
         round(max(extract(epoch from (opened - first_qualified_at)) / 86400)::numeric, 1)
  from o
$$;

create or replace function get_seven_day_rule(as_of date)
returns table (cohort int, opened_within int, never_opened int, rate numeric, rate_prev_week numeric, max_days_to_open numeric,
               median_days_to_proposal numeric, flag_a text, flag_b text)
language sql stable as $$
  with a as (select * from seven_day_rate(as_of)), b as (select * from seven_day_rate(as_of - 7)),
  m as (select median_days_to_proposal from get_proposal_sla(as_of))
  select a.cohort, a.opened_within, a.never_opened, a.rate, b.rate, a.max_days, m.median_days_to_proposal,
         case when a.cohort = 0 then 'no data'
              when a.rate >= th('sla_opp_need', 0.9) then 'scale'
              when a.rate >= th('sla_opp_escalate_below', 0.7) then 'change'
              when coalesce(b.rate, 1) < th('sla_opp_escalate_below', 0.7) then 'escalate'
              else 'change' end,
         case when m.median_days_to_proposal is null then 'no data'
              when m.median_days_to_proposal <= th('sla_median_target_days', 7) then 'ok' else 'change' end
  from a, b, m
$$;

-- ---------- bet 5: inbound sponsor page ----------
-- KPI: new inbound brands per week (first web_inbound touch, Partner Interest Form in 2025). Need 1 a week; stop if under 3 by week 6.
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
              when (w.lw + w.pw) / 2.0 >= th('inbound_need_per_week', 1) then 'scale'
              else 'change' end
  from w
$$;

-- ---------- decision flags (slide 3) ----------
-- priority: lower = more urgent; used for the top recommended action.
create or replace function get_decision_flags(as_of date)
returns table (key text, bet text, rule text, metric text, need text, threshold text, flag text, action text, priority int, review_mode boolean)
language sql stable as $$
  with rm as (select is_review_mode(as_of) r),
  pace as (select * from get_pace(as_of)),
  warm as (select * from get_warm_intake(as_of) order by week_ending desc limit 2),
  wagg as (select max(new_warm_brands) mx, min(new_warm_brands) mn,
                  (array_agg(new_warm_brands order by week_ending desc))[1] latest,
                  string_agg('week to ' || to_char(week_ending, 'DD Mon') || ': ' || new_warm_brands, ', ' order by week_ending) txt from warm),
  cash as (select * from get_cash_position(as_of)),
  up as (
    select c.*,
      as_of >= ist_date(c.t7_at) as measured,
      case when as_of >= ist_date(c.t7_at) then c.received_before_t7_inr else c.due_before_t7_inr end / nullif(c.signed_cash_inr, 0) as share,
      ist_date(event_start()) - as_of as days_left
    from cash c
  ),
  sd as (select * from get_seven_day_rule(as_of)),
  inb as (select * from get_inbound_page(as_of)),
  rows as (
    select 'pace' key, 'Whole target' bet, 'Deals confirmed vs pace (2025 curve x 28/25)' rule,
           p.confirmed || ' confirmed vs ' || round(p.pace_needed, 1) || ' needed by now (' || round(coalesce(p.pace_ratio, 0) * 100) || '% of pace); milestones: '
             || round(p.pace_t45) || ' by T-45, ' || round(p.pace_t30) || ' by T-30' metric,
           'pace' need, 'under 80% of pace = change; under 60% at T-30 = stop the stretch' threshold, p.flag, p.action,
           case p.flag when 'stop' then 1 when 'change' then 5 else 50 end priority
    from pace p
    union all
    select 'warm_intros', 'Bet 1 Warm intros', 'New warm brands per week', w.txt, th('warm_need_per_week', 2) || ' per week',
           '2+ for 2 weeks = scale; 1-2 = change; under 1 from week ' || th('warm_stop_by_week', 4) || ' = stop',
           case when w.mn >= th('warm_need_per_week', 2) then 'scale'
                when w.latest < th('warm_stop_below', 1) and season_week(as_of) >= th('warm_stop_by_week', 4) then 'stop'
                else 'change' end,
           case when w.mn >= th('warm_need_per_week', 2) then 'Move 2 more people into warm intros'
                when w.latest < th('warm_stop_below', 1) and season_week(as_of) >= th('warm_stop_by_week', 4) then 'Under 1 new warm brand a week: stop the engine, move people back'
                else 'Switch source: alumni or past sponsors' end,
           case when w.mn >= th('warm_need_per_week', 2) then 40 when w.latest < th('warm_stop_below', 1) then 3 else 8 end
    from wagg w
    union all
    select 'upfront_terms', 'Bet 2 Upfront terms', 'Signed cash received before T-7 (simulated payments)',
           coalesce(round(u.share * 100) || '% ' || case when u.measured then 'received' else 'scheduled (due)' end || ' before T-7; received so far ₹'
             || to_char(u.received_before_event_inr / 100000.0, 'FM990.0') || 'L vs plan ₹' || to_char(u.planned_prefest_collection_inr / 100000.0, 'FM990.0') || 'L by the event'
             || '; due before event ₹' || to_char(u.due_before_event_inr / 100000.0, 'FM990.0') || 'L', 'no signed cash yet'),
           round(th('upfront_need', 0.85) * 100) || '%',
           '85%+ = scale; 70-85% = change; under 70% at T-30 = stop',
           case when u.share is null then 'no data'
                when u.share >= th('upfront_need', 0.85) then 'scale'
                when u.share >= th('upfront_stop_below', 0.7) then 'change'
                when u.days_left <= th('upfront_stop_days_before', 30) then 'stop' else 'change' end,
           case when u.share is null then 'No signed cash yet'
                when u.share >= th('upfront_need', 0.85) then 'Offer upfront terms to every sponsor'
                when u.share >= th('upfront_stop_below', 0.7) then 'Bigger bonus deliverable for late signers'
                when u.days_left <= th('upfront_stop_days_before', 30) then 'Drop the bonus; chase 50% advances'
                else 'Push upfront terms in every new proposal' end,
           case when u.share is null then 60 when u.share < th('upfront_stop_below', 0.7) then 2 when u.share < th('upfront_need', 0.85) then 7 else 45 end
    from up u
    union all
    select 'seven_day_opp', 'Bet 3 7-day rule (a)', 'Qualified brands with an opportunity within 7 days',
           s.opened_within || ' of ' || s.cohort || ' (' || round(coalesce(s.rate, 0) * 100) || '%), all opened within ' || coalesce(s.max_days_to_open::text, '-')
             || ' days; ' || s.never_opened || ' never got one',
           round(th('sla_opp_need', 0.9) * 100) || '%', '90%+ = scale; 70-90% = change; under 70% two weeks running = escalate',
           s.flag_a,
           case s.flag_a when 'scale' then 'Give owners more brands' when 'change' then 'Move idle qualified brands to owners with fewer open deals'
                         when 'escalate' then 'Team heads clear the backlog of qualified brands without an opportunity' else 'Not enough qualified brands yet' end,
           case s.flag_a when 'escalate' then 2 when 'change' then 4 else 42 end
    from sd s
    union all
    select 'seven_day_median', 'Bet 3 7-day rule (b)', 'Median days from qualified to proposal_sent',
           coalesce(s.median_days_to_proposal::text, '-') || ' days', '7 days or fewer', 'target ≤ 7 days', s.flag_b,
           case s.flag_b when 'ok' then 'Proposal speed on target' when 'change' then 'Send proposals faster: draft within 2 days of the opportunity' else '-' end,
           case s.flag_b when 'change' then 6 else 44 end
    from sd s
    union all
    select 'tier_ladder', 'Bet 4 Tier ladder', 'Share of deals choosing Gold', 'not measurable in 2025 data (no tiers recorded)',
           round(th('tier_gold_need', 0.25) * 100) || '%', '25%+ attach', 'no data', 'Record the tier on each 2026 proposal', 70
    union all
    select 'inbound_page', 'Bet 5 Inbound sponsor page', 'New inbound brands per week',
           n.last_week || ' last week, ' || n.prev_week || ' the week before (' || n.per_week || ' a week); ' || n.total_inbound
             || ' inbound brands so far; season week ' || n.season_week,
           th('inbound_need_per_week', 1) || ' per week',
           '1+ a week = scale; under ' || th('inbound_stop_below', 3) || ' in total by week ' || th('inbound_stop_by_week', 6) || ' = stop',
           n.flag,
           case n.flag when 'scale' then 'Keep the page live; route every form lead to an owner within 2 days'
                       when 'stop' then 'Stop the inbound page; move its people to warm intros'
                       else 'Promote the sponsor page in every warm intro and past-sponsor email' end,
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
-- 2025 stage-to-confirmed rates: of opportunities that ever reached the stage, the share whose final state (data end) is partner_confirmed.
create or replace function get_stage_close_rates()
returns table (stage text, reached int, confirmed int, close_rate numeric)
language sql stable as $$
  with fin as (select opportunity_id, stage from opportunities_asof(data_end_date())),
  r as (select distinct opportunity_id, stage from opportunity_history where recorded_by = 'dataset')
  select s.stage, count(r.opportunity_id)::int,
         count(r.opportunity_id) filter (where f.stage = 'partner_confirmed')::int,
         round(count(r.opportunity_id) filter (where f.stage = 'partner_confirmed')::numeric / nullif(count(r.opportunity_id), 0), 4)
  from unnest(array['prospecting','contacted','proposal_sent','negotiating']) with ordinality s(stage, ord)
  left join r on r.stage = s.stage
  left join fin f on f.opportunity_id = r.opportunity_id
  group by s.stage, s.ord order by s.ord
$$;

create or replace function get_forecast_stages(as_of date)
returns table (stage text, open_opportunities int, open_value_inr numeric, open_cash_value_inr numeric, close_rate numeric,
               expected_deals numeric, expected_value_inr numeric, expected_cash_inr numeric)
language sql stable as $$
  with o as (select * from opportunities_asof(as_of) where is_open)
  select r.stage, count(o.opportunity_id)::int, coalesce(sum(o.proposed_value_inr), 0),
         coalesce(sum(o.proposed_value_inr) filter (where o.support_type = 'cash'), 0), r.close_rate,
         round(count(o.opportunity_id) * r.close_rate, 2), round(coalesce(sum(o.proposed_value_inr), 0) * r.close_rate, 2),
         round(coalesce(sum(o.proposed_value_inr) filter (where o.support_type = 'cash'), 0) * r.close_rate, 2)
  from get_stage_close_rates() r left join o on o.stage = r.stage
  group by r.stage, r.close_rate
  order by array_position(array['prospecting','contacted','proposal_sent','negotiating'], r.stage)
$$;

-- Projected cash before the event = simulated invoices already due before the event
--   + expected cash from open deals, only if a deal confirmed today would fall due before the event.
create or replace function get_forecast(as_of date)
returns table (as_of_date date, confirmed int, expected_new_deals numeric, projected_confirmed numeric, target numeric,
               projected_vs_target numeric, confirmed_value_inr numeric, expected_new_value_inr numeric, projected_value_inr numeric,
               cash_due_before_event_inr numeric, expected_new_cash_inr numeric, new_deals_can_pay_before_event boolean,
               projected_cash_before_event_inr numeric, plan_2025_lakh numeric, plan_base_lakh numeric, plan_stretch_lakh numeric, note text)
language sql stable as $$
  with t as (select * from get_targets(as_of)),
  f as (select * from get_funnel(as_of)),
  s as (select sum(expected_deals) d, sum(expected_value_inr) v, sum(expected_cash_inr) c from get_forecast_stages(as_of)),
  c as (select * from get_cash_position(as_of)),
  pl as (select max(collected_lakh) filter (where step = 1) p25, max(collected_lakh) filter (where step = 2) pb,
                max(collected_lakh) filter (where step = 6) ps from plan_2026()),
  ok as (select as_of + setting_num('payment_terms_days', 21)::int < ist_date(event_start()) can_pay)
  select as_of, t.partnerships_actual, round(s.d, 2), round(t.partnerships_actual + s.d, 1), t.partnerships_goal,
         round((t.partnerships_actual + s.d) / nullif(t.partnerships_goal, 0), 4),
         f.confirmed_value_inr, round(s.v, 0), round(f.confirmed_value_inr + s.v, 0),
         c.due_before_event_inr, round(case when ok.can_pay then s.c else 0 end, 0), ok.can_pay,
         round(c.due_before_event_inr + case when ok.can_pay then s.c else 0 end, 0),
         pl.p25, pl.pb, pl.ps,
         'Open deals x 2025 close rate for their current stage. Cash uses simulated payment terms; the Plan page is the 2026 model.'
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
               kpi2 text, need2 text, current_value2 text, flag2 text, stop_rule text, budget_source text)
language sql stable as $$
  with f as (select * from get_decision_flags(as_of))
  select i.id, i.bet_no, i.name, i.description, i.score_lakh, i.confidence, i.hours_budget, i.owner_id, i.owner_name, i.kpi, i.need,
         f.metric, f.flag, f.action,
         (select count(*) from tasks t where t.initiative_id = i.id and t.status <> 'done')::int,
         (select count(*) from tasks t where t.initiative_id = i.id and t.status = 'done')::int,
         (select budget_inr from budgets b where b.scope = 'initiative' and b.scope_id = i.id),
         (select coalesce(sum(amount_inr), 0) from costs c where c.scope = 'initiative' and c.scope_id = i.id),
         i.kpi2, i.need2, f2.metric, f2.flag, i.stop_rule,
         (select source from budgets b where b.scope = 'initiative' and b.scope_id = i.id)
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
    select 'initiative', i.id, i.name, null, null from initiatives i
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
create or replace function get_data_checks()
returns table (trap text, how_handled text, check_name text, expected text, actual text, pass boolean)
language sql stable as $$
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
    select 1 pri, i.n, 'Open opportunities for ' || i.n || ' idle warm qualified brands (' || i.sponsor_campaign_id || ' ' || i.campaign_name || ')' title,
           'Qualified but no opportunity; the 7-day rule asks for one within 7 days of qualifying' detail,
           i.owner_id, i.owner_name, i.sponsor_campaign_id camp, 'B3' ini
    from idle i
    union all
    select 2, s.n, 'Move or close ' || s.n || ' stale opportunities (no stage change in 14+ days)', 'Decide: send the proposal, negotiate, or mark lost',
           s.owner_id, s.owner_name, null, null from stale s
    union all
    select 3, 0, 'Ask each signed sponsor for 2 warm introductions', 'Warm intros are below 2 new brands a week',
           c.owner_id, c.owner_name, c.sponsor_campaign_id, 'B1'
    from sponsor_campaigns c, fl where c.sponsor_campaign_id = 'SC02' and fl.key = 'warm_intros' and fl.flag in ('change','stop')
    union all
    select 4, 0, 'Put upfront terms in every new proposal', 'Signed cash received before T-7 is below 85% (simulated payments)',
           i.owner_id, i.owner_name, null, 'B2'
    from initiatives i, fl where i.id = 'B2' and fl.key = 'upfront_terms' and fl.flag in ('change','stop')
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
               red_t40 boolean, red_t30 boolean, red_t7 boolean, is_red boolean, at_risk_t30 boolean, reasons text)
language sql stable as $$
  with d as (
    select ist_date(event_start()) ev,
           ist_date(event_start()) - th('deadline_last_proposal_days', 40)::int t40,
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
      (o.stage = 'partner_confirmed' and not coalesce(o.got_paid, false) and as_of >= d.t7) r7
    from o, d
  )
  select f.opportunity_id, f.opportunity_name, f.brand_id, f.brand_name, f.owner_id, f.owner_name, f.stage, f.support_type,
         case when f.stage = 'partner_confirmed' then f.confirmed_value_inr else f.proposed_value_inr end,
         ist_date(f.created_at), f.ev, f.t40, f.t30, f.t7, f.pay_due, coalesce(f.got_paid, false), f.days_since_change,
         f.r40, f.r30, f.r7, f.r40 or f.r30 or f.r7,
         f.is_open and (as_of >= f.t30 or f.stage in ('prospecting','contacted') or f.days_since_change >= 14),
         nullif(concat_ws('; ',
           case when f.r40 then 'still ' || f.stage || ' after T-40 (last proposal date ' || to_char(f.t40, 'DD Mon') || ')' end,
           case when f.r30 then 'not confirmed after T-30 (MoU lock ' || to_char(f.t30, 'DD Mon') || ')' end,
           case when f.r7 then 'cash unpaid after T-7 (cash chase ' || to_char(f.t7, 'DD Mon') || '; simulated payment)' end), '')
  from f
  where f.is_open or not coalesce(f.got_paid, false)
  order by (f.r40 or f.r30 or f.r7) desc, f.r7 desc, f.r40 desc, f.created_at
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
-- Suggested tier [A]: Gold if the brand's 2025 deal (or, without one, its industry's median confirmed deal) is >= ₹1,50,000
-- or it had an activation; Silver if >= ₹1,00,000; else Bronze. Prices [A]: Bronze ₹50,000, Silver ₹1,00,000, Gold ₹1,50,000.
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
           case when v.act or coalesce(v.dv, v.mv, 0) >= 150000 then 'Gold'
                when coalesce(v.dv, v.mv, 0) >= 100000 then 'Silver' else 'Bronze' end tier
    from v
  )
  select t.brand_id, t.brand_name, t.industry, t.owner_id, t.owner_name, (select contact_name from ct), (select job_title from ct),
         (select q.qualification_status from qualification_asof(as_of) q where q.brand_id = t.brand_id),
         (select occurred_at from li), (select event_type from li), (select outcome from li), (select summary from li),
         (select stage from o), t.dv, (select support_type from o), t.act,
         coalesce((select r.status from renewals r where r.brand_id = t.brand_id), 'not a 2025 sponsor'), t.mv, t.tier,
         case t.tier when 'Gold' then 150000 when 'Silver' then 100000 else 50000 end,
         case when t.act then 'had an activation in 2025'
              when t.dv is not null then '2025 deal value ' || t.dv
              when t.mv is not null then 'median confirmed deal in ' || t.industry || ' = ' || t.mv
              else 'no deal history; entry tier' end
  from t
$$;
