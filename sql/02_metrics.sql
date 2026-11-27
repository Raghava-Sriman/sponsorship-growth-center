-- Sponsorship Growth Center: metric functions.
-- Every metric takes as_of (a date). "As of D" = end of day D in IST, i.e. everything strictly before D+1 00:00 +05:30.
-- History tables: latest version with effective_at <= cutoff (tie-break on history_id). Never summed.
-- Interactions: only occurred_at <= cutoff.

-- ---------- helpers ----------
create or replace function cutoff(as_of date) returns timestamptz
language sql immutable as $$ select ((as_of + 1)::text || ' 00:00:00+05:30')::timestamptz $$;

create or replace function ist_date(ts timestamptz) returns date
language sql immutable as $$ select (ts at time zone 'Asia/Kolkata')::date $$;

create or replace function event_start() returns timestamptz
language sql stable as $$ select min(event_starts_at) from event $$;

-- Warm = channels where the brand comes to us through a referral or its own form; cold = we reach out first.
create or replace function campaign_kind(p_channel text) returns text
language sql immutable as $$ select case when p_channel in ('introduction','web_inbound') then 'warm' else 'cold' end $$;

create or replace function default_as_of() returns date
language sql stable as $$ select max(history_end) from event $$;

-- ---------- snapshots ----------
create or replace function interactions_asof(as_of date)
returns setof sponsor_interactions
language sql stable as $$
  select * from sponsor_interactions where occurred_at < cutoff(as_of)
$$;

create or replace function qualification_asof(as_of date)
returns table (brand_id text, brand_name text, industry text, qualification_status text, reason text,
               sponsor_campaign_id text, campaign_name text, channel text, kind text,
               effective_at timestamptz, first_qualified_at timestamptz, history_id text,
               owner_id text, owner_name text)
language sql stable as $$
  with h as (select * from brand_qualification where effective_at < cutoff(as_of)),
  latest as (select distinct on (brand_id) * from h order by brand_id, effective_at desc, history_id desc)
  select l.brand_id, b.brand_name, b.industry, l.qualification_status, l.reason,
         l.sponsor_campaign_id, c.campaign_name, c.channel, campaign_kind(c.channel),
         l.effective_at,
         (select min(h2.effective_at) from h h2 where h2.brand_id = l.brand_id and h2.qualification_status = 'qualified'),
         l.history_id, b.owner_id, b.owner_name
  from latest l
  join brands b on b.brand_id = l.brand_id
  left join sponsor_campaigns c on c.sponsor_campaign_id = l.sponsor_campaign_id
$$;

create or replace function opportunities_asof(as_of date)
returns table (opportunity_id text, opportunity_name text, brand_id text, brand_name text, industry text,
               sponsor_campaign_id text, campaign_name text, channel text, kind text, support_type text,
               created_at timestamptz, stage text, is_open boolean,
               proposed_value_inr numeric, confirmed_value_inr numeric,
               owner_id text, owner_name text, last_change_at timestamptz, days_since_change int,
               ever_proposal boolean, first_confirmed_at timestamptz, days_to_confirm int, history_id text)
language sql stable as $$
  with h as (select * from opportunity_history where effective_at < cutoff(as_of)),
  latest as (select distinct on (opportunity_id) * from h order by opportunity_id, effective_at desc, history_id desc),
  agg as (
    select opportunity_id,
           bool_or(stage = 'proposal_sent') as ever_proposal,
           min(effective_at) filter (where stage = 'partner_confirmed') as first_confirmed_at
    from h group by opportunity_id
  )
  select l.opportunity_id, po.opportunity_name, po.brand_id, b.brand_name, b.industry,
         po.sponsor_campaign_id, c.campaign_name, c.channel, campaign_kind(c.channel), po.support_type,
         po.created_at, l.stage, l.stage in ('prospecting','contacted','proposal_sent','negotiating'),
         coalesce(l.proposed_value_inr, 0), coalesce(l.confirmed_value_inr, 0),
         l.owner_id, l.owner_name, l.effective_at, (as_of - ist_date(l.effective_at)),
         a.ever_proposal, a.first_confirmed_at,
         case when a.first_confirmed_at is not null
              then floor(extract(epoch from (a.first_confirmed_at - po.created_at)) / 86400)::int end,
         l.history_id
  from latest l
  join partner_opportunities po on po.opportunity_id = l.opportunity_id
  join agg a on a.opportunity_id = l.opportunity_id
  left join brands b on b.brand_id = po.brand_id
  left join sponsor_campaigns c on c.sponsor_campaign_id = po.sponsor_campaign_id
$$;

-- Outreach sends numbered per contact (1st, 2nd, 3rd... outreach_sent to the same person), with the reply each got.
create or replace function outreach_touches(as_of date)
returns table (interaction_id text, contact_id text, brand_id text, sponsor_campaign_id text, occurred_at timestamptz,
               touch_number int, replied boolean, positive boolean)
language sql stable as $$
  with ix as (select * from interactions_asof(as_of)),
  sends as (
    select s.*, row_number() over (partition by s.contact_id order by s.occurred_at, s.interaction_id)::int as n
    from ix s where s.event_type = 'outreach_sent'
  ),
  replies as (
    select origin_interaction_id, bool_or(true) as replied, bool_or(outcome = 'positive') as positive
    from ix where event_type = 'replied' group by origin_interaction_id
  )
  select s.interaction_id, s.contact_id, s.brand_id, s.sponsor_campaign_id, s.occurred_at, s.n,
         coalesce(r.replied, false), coalesce(r.positive, false)
  from sends s left join replies r on r.origin_interaction_id = s.interaction_id
$$;

-- ---------- targets ----------
create or replace function get_targets(as_of date)
returns table (as_of_date date, target_version text, target_effective_at timestamptz,
               qualified_goal numeric, qualified_actual int, qualified_gap numeric,
               partnerships_goal numeric, partnerships_actual int, partnerships_gap numeric)
language sql stable as $$
  with t as (select * from targets where effective_at < cutoff(as_of) order by effective_at desc limit 1),
  q as (select count(*)::int n from qualification_asof(as_of) where qualification_status = 'qualified'),
  o as (select count(*)::int n from opportunities_asof(as_of) where stage = 'partner_confirmed')
  select as_of, t.target_version, t.effective_at,
         t.qualified_brands_goal, q.n, t.qualified_brands_goal - q.n,
         t.confirmed_partnerships_goal, o.n, t.confirmed_partnerships_goal - o.n
  from t, q, o
$$;

-- ---------- funnel ----------
-- Scope: campaign_id (e.g. 'SC02'), p_channel (e.g. 'email') or p_kind ('warm'/'cold'). All null = everything.
-- Each population is counted on its own record: interactions -> campaign on the interaction;
-- qualified -> campaign on the latest qualification version; opportunities -> originating campaign.
create or replace function get_funnel(as_of date, campaign_id text default null, p_channel text default null, p_kind text default null)
returns table (
  as_of_date date, scope text,
  prospects int, replied_brands int, positive_reply_brands int, meeting_held_brands int,
  qualified_brands int, opportunities int, proposals int, confirmed int, lost int, withdrawn int, open_opportunities int,
  confirmed_value_inr numeric, confirmed_cash_inr numeric, confirmed_in_kind_inr numeric, open_pipeline_inr numeric,
  outreach_attempts int, contacts_touched int,
  rate_prospect_to_positive numeric, rate_positive_to_qualified numeric, rate_qualified_to_opportunity numeric,
  rate_opportunity_to_proposal numeric, rate_proposal_to_confirmed numeric, rate_prospect_to_confirmed numeric
)
language sql stable as $$
  with camps as (
    select sponsor_campaign_id from sponsor_campaigns c
    where (get_funnel.campaign_id is null or c.sponsor_campaign_id = get_funnel.campaign_id)
      and (p_channel is null or c.channel = p_channel)
      and (p_kind is null or campaign_kind(c.channel) = p_kind)
  ),
  ix as (select * from interactions_asof(as_of) where sponsor_campaign_id in (select sponsor_campaign_id from camps)),
  q as (select * from qualification_asof(as_of) where sponsor_campaign_id in (select sponsor_campaign_id from camps)),
  o as (select * from opportunities_asof(as_of) where sponsor_campaign_id in (select sponsor_campaign_id from camps)),
  n as (
    select
      (select count(distinct brand_id) from ix where event_type in ('outreach_sent','introduction_received','web_inbound'))::int as prospects,
      (select count(distinct brand_id) from ix where event_type = 'replied')::int as replied,
      (select count(distinct brand_id) from ix where outcome = 'positive')::int as positive,
      (select count(distinct brand_id) from ix where event_type = 'meeting_held')::int as meetings,
      (select count(*) from q where qualification_status = 'qualified')::int as qualified,
      (select count(*) from q where qualification_status = 'qualified'
         and exists (select 1 from opportunities_asof(as_of) oo where oo.brand_id = q.brand_id))::int as qualified_with_opp,
      (select count(*) from o)::int as opps,
      (select count(*) from o where ever_proposal)::int as proposals,
      (select count(*) from o where stage = 'partner_confirmed')::int as confirmed,
      (select count(*) from o where stage = 'lost')::int as lost,
      (select count(*) from o where stage = 'withdrawn')::int as withdrawn,
      (select count(*) from o where is_open)::int as open_opps,
      (select coalesce(sum(confirmed_value_inr),0) from o where stage = 'partner_confirmed') as cv,
      (select coalesce(sum(confirmed_value_inr),0) from o where stage = 'partner_confirmed' and support_type = 'cash') as cash,
      (select coalesce(sum(confirmed_value_inr),0) from o where stage = 'partner_confirmed' and support_type = 'in_kind') as inkind,
      (select coalesce(sum(proposed_value_inr),0) from o where is_open) as pipe,
      (select count(distinct attempt_id) from ix where event_type in ('outreach_sent','introduction_received','web_inbound'))::int as attempts,
      (select count(distinct contact_id) from ix where event_type in ('outreach_sent','introduction_received','web_inbound'))::int as contacts
  )
  select as_of,
         coalesce(get_funnel.campaign_id, p_channel, p_kind, 'all'),
         prospects, replied, positive, meetings, qualified, opps, proposals, confirmed, lost, withdrawn, open_opps,
         cv, cash, inkind, pipe, attempts, contacts,
         round(positive::numeric / nullif(prospects,0), 4),
         round(qualified::numeric / nullif(positive,0), 4),
         round(qualified_with_opp::numeric / nullif(qualified,0), 4),
         round(proposals::numeric / nullif(opps,0), 4),
         round(confirmed::numeric / nullif(proposals,0), 4),
         round(confirmed::numeric / nullif(prospects,0), 4)
  from n
$$;

-- ---------- reply rate by touch ----------
create or replace function get_reply_rates_by_touch(as_of date, campaign_id text default null)
returns table (touch text, sends int, replies int, positive_replies int, reply_rate numeric, positive_rate numeric)
language sql stable as $$
  with t as (
    select case when touch_number >= 3 then '3+' else touch_number::text end as touch, replied, positive
    from outreach_touches(as_of)
    where get_reply_rates_by_touch.campaign_id is null or sponsor_campaign_id = get_reply_rates_by_touch.campaign_id
  )
  select touch, count(*)::int, count(*) filter (where replied)::int, count(*) filter (where positive)::int,
         round(count(*) filter (where replied)::numeric / nullif(count(*),0), 4),
         round(count(*) filter (where positive)::numeric / nullif(count(*),0), 4)
  from t group by touch order by touch
$$;

-- Follow-up touches = 2nd or later outreach_sent to the same contact.
create or replace function get_follow_up_summary(as_of date, campaign_id text default null)
returns table (scope text, follow_up_sends int, follow_up_replies int, follow_up_positive int,
               first_touch_sends int, first_touch_positive int)
language sql stable as $$
  select coalesce(get_follow_up_summary.campaign_id, 'all'),
         count(*) filter (where touch_number >= 2)::int,
         count(*) filter (where touch_number >= 2 and replied)::int,
         count(*) filter (where touch_number >= 2 and positive)::int,
         count(*) filter (where touch_number = 1)::int,
         count(*) filter (where touch_number = 1 and positive)::int
  from outreach_touches(as_of)
  where get_follow_up_summary.campaign_id is null or sponsor_campaign_id = get_follow_up_summary.campaign_id
$$;

-- ---------- idle & stale ----------
-- Idle qualified brand: latest qualification = qualified and no opportunity exists for the brand as of the date.
create or replace function list_idle_qualified(as_of date)
returns table (brand_id text, brand_name text, industry text, sponsor_campaign_id text, campaign_name text,
               channel text, kind text, qualified_at timestamptz, days_since_qualified int,
               owner_id text, owner_name text, reason text)
language sql stable as $$
  select q.brand_id, q.brand_name, q.industry, q.sponsor_campaign_id, q.campaign_name, q.channel, q.kind,
         q.first_qualified_at, (as_of - ist_date(q.first_qualified_at)), q.owner_id, q.owner_name, q.reason
  from qualification_asof(as_of) q
  where q.qualification_status = 'qualified'
    and not exists (select 1 from opportunities_asof(as_of) o where o.brand_id = q.brand_id)
  order by q.kind desc, q.first_qualified_at
$$;

-- Idle qualified brands counted by kind, and by kind + campaign + brand owner (so nobody has to count rows by hand).
create or replace function get_idle_qualified_summary(as_of date)
returns table (level text, kind text, sponsor_campaign_id text, campaign_name text, owner_id text, owner_name text, idle_brands int)
language sql stable as $$
  select case when grouping(i.sponsor_campaign_id) = 1 then 'kind' else 'campaign_owner' end,
         i.kind, i.sponsor_campaign_id, i.campaign_name, i.owner_id, i.owner_name, count(*)::int
  from list_idle_qualified(as_of) i
  group by grouping sets ((i.kind), (i.kind, i.sponsor_campaign_id, i.campaign_name, i.owner_id, i.owner_name))
  order by 1 desc, 2 desc, 3, 5
$$;

create or replace function list_stale_opportunities(as_of date, days int default 14)
returns table (opportunity_id text, opportunity_name text, brand_id text, brand_name text, stage text,
               proposed_value_inr numeric, owner_id text, owner_name text, sponsor_campaign_id text, campaign_name text,
               kind text, last_change_at timestamptz, days_since_change int, has_open_task boolean)
language sql stable as $$
  select o.opportunity_id, o.opportunity_name, o.brand_id, o.brand_name, o.stage, o.proposed_value_inr,
         o.owner_id, o.owner_name, o.sponsor_campaign_id, o.campaign_name, o.kind, o.last_change_at, o.days_since_change,
         exists (select 1 from tasks t where t.related_opportunity_id = o.opportunity_id and t.status <> 'done')
  from opportunities_asof(as_of) o
  where o.is_open and o.days_since_change >= days
  order by o.days_since_change desc
$$;

-- ---------- lost-deal pricing ----------
-- For each lost opportunity: did the ask (proposed_value_inr) go up at some point in its history?
create or replace function get_lost_deal_pricing(as_of date)
returns table (opportunity_id text, opportunity_name text, brand_name text, campaign_name text,
               first_ask_inr numeric, peak_ask_inr numeric, ask_raised boolean, stages text)
language sql stable as $$
  with o as (select * from opportunities_asof(as_of) where stage = 'lost'),
  h as (select * from opportunity_history where effective_at < cutoff(as_of))
  select o.opportunity_id, o.opportunity_name, o.brand_name, o.campaign_name,
         (select h.proposed_value_inr from h where h.opportunity_id = o.opportunity_id order by effective_at, history_id limit 1),
         (select max(h.proposed_value_inr) from h where h.opportunity_id = o.opportunity_id),
         (select max(h.proposed_value_inr) from h where h.opportunity_id = o.opportunity_id) >
           (select h.proposed_value_inr from h where h.opportunity_id = o.opportunity_id order by effective_at, history_id limit 1),
         (select string_agg(h.stage, ' > ' order by effective_at, history_id) from h where h.opportunity_id = o.opportunity_id)
  from o order by o.opportunity_id
$$;

-- ---------- deal stats ----------
-- group_by: null/'all', 'industry', 'campaign', 'owner', 'support_type', 'kind'. Confirmed = latest stage partner_confirmed.
create or replace function get_deal_stats(as_of date, group_by text default null)
returns table (group_key text, group_label text, deals int, total_value_inr numeric, cash_value_inr numeric,
               in_kind_value_inr numeric, avg_deal_inr numeric, median_deal_inr numeric,
               avg_days_to_confirm numeric, median_days_to_confirm numeric)
language sql stable as $$
  with c as (
    select o.*,
      case coalesce(group_by,'all')
        when 'industry' then o.industry when 'campaign' then o.sponsor_campaign_id
        when 'owner' then o.owner_id when 'support_type' then o.support_type when 'kind' then o.kind else 'all' end as k,
      case coalesce(group_by,'all')
        when 'industry' then o.industry when 'campaign' then o.campaign_name
        when 'owner' then o.owner_name when 'support_type' then o.support_type when 'kind' then o.kind else 'All confirmed deals' end as lbl
    from opportunities_asof(as_of) o where o.stage = 'partner_confirmed'
  )
  select k, max(lbl), count(*)::int, sum(confirmed_value_inr),
         coalesce(sum(confirmed_value_inr) filter (where support_type = 'cash'),0),
         coalesce(sum(confirmed_value_inr) filter (where support_type = 'in_kind'),0),
         round(avg(confirmed_value_inr), 2),
         percentile_cont(0.5) within group (order by confirmed_value_inr)::numeric,
         round(avg(days_to_confirm), 2),
         percentile_cont(0.5) within group (order by days_to_confirm)::numeric
  from c group by k order by sum(confirmed_value_inr) desc
$$;

-- ---------- cash (payments are SIMULATED) ----------
create or replace function get_cash_position(as_of date)
returns table (as_of_date date, simulated boolean, signed_cash_inr numeric, signed_in_kind_inr numeric,
               invoices int, invoiced_inr numeric, received_inr numeric, received_before_event_inr numeric,
               invoiced_unpaid_inr numeric, overdue_unpaid_inr numeric, paid_invoices int, paid_before_event_invoices int,
               prefest_collection_rate numeric,
               planned_prefest_collection_inr numeric, collected_vs_plan numeric, note text)
language sql stable as $$
  with o as (select * from opportunities_asof(as_of) where stage = 'partner_confirmed'),
  p as (select * from payments where invoice_date <= as_of),
  r as (select coalesce((select value from assumptions where key = 'prefest_collection_base'), 0.70) v),
  x as (
    select
      (select coalesce(sum(confirmed_value_inr),0) from o where support_type = 'cash') sc,
      (select coalesce(sum(confirmed_value_inr),0) from o where support_type = 'in_kind') sk,
      (select count(*) from p)::int n,
      (select coalesce(sum(invoice_amount_inr),0) from p) inv,
      (select coalesce(sum(received_amount_inr),0) from p where received_at < cutoff(as_of)) rec,
      (select coalesce(sum(received_amount_inr),0) from p where received_at < cutoff(as_of) and received_at <= event_start()) recb,
      (select coalesce(sum(invoice_amount_inr - coalesce(case when received_at < cutoff(as_of) then received_amount_inr end,0)),0) from p) unpaid,
      (select coalesce(sum(invoice_amount_inr - coalesce(case when received_at < cutoff(as_of) then received_amount_inr end,0)),0) from p where due_date < as_of) overdue,
      (select count(*) from p where received_at < cutoff(as_of))::int npaid,
      (select count(*) from p where received_at < cutoff(as_of) and received_at <= event_start())::int npaidb
  )
  select as_of, true, sc, sk, n, inv, rec, recb, unpaid, overdue, npaid, npaidb, r.v, round(sc * r.v, 2),
         round(recb / nullif(sc * r.v, 0), 4),
         'Payments are SIMULATED (deterministic seed rule), not source data. confirmed_value_inr is a reported value, not cash received.'
  from x, r
$$;

-- ---------- owners ----------
-- Owners come from the data: brands, campaigns and opportunity history (plus anyone assigned a task).
create or replace function list_owners()
returns table (owner_id text, owner_name text)
language sql stable as $$
  select owner_id, max(owner_name) from (
    select owner_id, owner_name from brands
    union all select owner_id, owner_name from sponsor_campaigns
    union all select owner_id, owner_name from opportunity_history
  ) s where owner_id is not null group by owner_id order by owner_id
$$;

create or replace function get_owner_workload(as_of date)
returns table (owner_id text, owner_name text, open_opportunities int, open_pipeline_inr numeric,
               stale_opportunities int, confirmed_deals int, brands_owned int, idle_qualified_brands_owned int,
               open_tasks int, overdue_tasks int)
language sql stable as $$
  with o as (select * from opportunities_asof(as_of)),
  idle as (select * from list_idle_qualified(as_of))
  select w.owner_id, w.owner_name,
    (select count(*) from o where o.owner_id = w.owner_id and o.is_open)::int,
    (select coalesce(sum(proposed_value_inr),0) from o where o.owner_id = w.owner_id and o.is_open),
    (select count(*) from o where o.owner_id = w.owner_id and o.is_open and o.days_since_change >= 14)::int,
    (select count(*) from o where o.owner_id = w.owner_id and o.stage = 'partner_confirmed')::int,
    (select count(*) from brands b where b.owner_id = w.owner_id)::int,
    (select count(*) from idle i where i.owner_id = w.owner_id)::int,
    (select count(*) from tasks t where t.owner_id = w.owner_id and t.status <> 'done')::int,
    (select count(*) from tasks t where t.owner_id = w.owner_id and t.status <> 'done' and t.due_date < as_of)::int
  from list_owners() w
$$;

-- ---------- projection ----------
-- Expected value of the open pipeline = open proposed value x historical close rate for that stage and campaign kind.
-- Close rate for (kind, stage) = of opportunities of that kind that are closed (confirmed/lost/withdrawn) as of the date
-- and ever reached the stage, the share now partner_confirmed. Falls back to the all-kinds rate if the kind has no closed deals.
create or replace function get_projection(as_of date)
returns table (kind text, stage text, open_opportunities int, open_value_inr numeric,
               closed_basis int, confirmed_basis int, close_rate numeric, rate_basis text, expected_value_inr numeric)
language sql stable as $$
  with o as (select * from opportunities_asof(as_of)),
  reached as (
    select distinct h.opportunity_id, h.stage from opportunity_history h where h.effective_at < cutoff(as_of)
  ),
  closed as (select * from o where stage in ('partner_confirmed','lost','withdrawn')),
  rates as (
    select k.kind, s.stage,
      (select count(*) from closed c join reached r on r.opportunity_id = c.opportunity_id and r.stage = s.stage where c.kind = k.kind)::int nb,
      (select count(*) from closed c join reached r on r.opportunity_id = c.opportunity_id and r.stage = s.stage where c.kind = k.kind and c.stage = 'partner_confirmed')::int cb,
      (select count(*) from closed c join reached r on r.opportunity_id = c.opportunity_id and r.stage = s.stage)::int nall,
      (select count(*) from closed c join reached r on r.opportunity_id = c.opportunity_id and r.stage = s.stage where c.stage = 'partner_confirmed')::int call
    from (values ('warm'),('cold')) k(kind),
         (values ('prospecting'),('contacted'),('proposal_sent'),('negotiating')) s(stage)
  ),
  openg as (select o.kind, o.stage, count(*)::int n, sum(proposed_value_inr) v from o where is_open group by o.kind, o.stage)
  select r.kind, r.stage, coalesce(g.n,0), coalesce(g.v,0),
         case when r.nb > 0 then r.nb else r.nall end,
         case when r.nb > 0 then r.cb else r.call end,
         round(case when r.nb > 0 then r.cb::numeric / r.nb else r.call::numeric / nullif(r.nall,0) end, 4),
         case when r.nb > 0 then r.kind || ' closed deals' else 'all closed deals (no closed ' || r.kind || ' deals)' end,
         round(coalesce(g.v,0) * coalesce(case when r.nb > 0 then r.cb::numeric / r.nb else r.call::numeric / nullif(r.nall,0) end, 0), 2)
  from rates r left join openg g on g.kind = r.kind and g.stage = r.stage
  order by r.kind desc, array_position(array['prospecting','contacted','proposal_sent','negotiating'], r.stage)
$$;

-- ---------- decision thresholds (Slide 3) ----------
-- Qualified -> proposal within 7 days. Cohort: brands whose first 'qualified' version is at least 7 days before the as-of
-- cutoff. Success: the brand has an opportunity with a proposal_sent version within 7 days after it was qualified.
create or replace function get_proposal_sla(as_of date, campaign_id text default null)
returns table (scope text, cohort int, proposed_within_7d int, rate numeric, with_any_proposal int,
               median_days_to_proposal numeric, flag text)
language sql stable as $$
  with q as (
    select * from qualification_asof(as_of)
    where qualification_status = 'qualified' and first_qualified_at <= cutoff(as_of) - interval '7 days'
      and (get_proposal_sla.campaign_id is null or sponsor_campaign_id = get_proposal_sla.campaign_id)
  ),
  s as (
    select q.brand_id, fp.first_proposal,
      fp.first_proposal is not null and fp.first_proposal <= q.first_qualified_at + interval '7 days' as ok,
      extract(epoch from (fp.first_proposal - q.first_qualified_at)) / 86400 as days
    from q
    left join lateral (
      select min(h.effective_at) first_proposal
      from opportunity_history h join partner_opportunities po on po.opportunity_id = h.opportunity_id
      where po.brand_id = q.brand_id and h.stage = 'proposal_sent' and h.effective_at < cutoff(as_of)
    ) fp on true
  )
  select coalesce(get_proposal_sla.campaign_id, 'all'), count(*)::int, count(*) filter (where ok)::int,
         round(count(*) filter (where ok)::numeric / nullif(count(*),0), 4),
         count(first_proposal)::int,
         round((percentile_cont(0.5) within group (order by days))::numeric, 1),
         case when count(*) = 0 then 'no data'
              when count(*) filter (where ok)::numeric / count(*) >= 0.8 then 'scale'
              when count(*) filter (where ok)::numeric / count(*) >= 0.5 then 'change'
              else 'escalate' end
  from s
$$;

-- New warm brands per week: brands whose first root touch in a warm campaign falls in each of the
-- two 7-day windows ending at the as-of cutoff.
create or replace function get_warm_intake(as_of date)
returns table (week_ending date, new_warm_brands int)
language sql stable as $$
  with firsts as (
    select i.brand_id, min(i.occurred_at) first_at
    from interactions_asof(as_of) i join sponsor_campaigns c on c.sponsor_campaign_id = i.sponsor_campaign_id
    where campaign_kind(c.channel) = 'warm' and i.event_type in ('outreach_sent','introduction_received','web_inbound')
    group by i.brand_id
  )
  select (as_of - 7 * w), count(f.brand_id)::int
  from generate_series(0, 7) w
  left join firsts f on f.first_at < cutoff(as_of - 7 * w) and f.first_at >= cutoff(as_of - 7 * (w + 1))
  group by w order by w desc
$$;

-- Activations link confirmed deals to attendee campaigns. Association only, never causal uplift.
create or replace function list_activations(as_of date)
returns table (activation_id text, brand_id text, brand_name text, opportunity_id text, opportunity_name text,
               attendee_campaign_id text, attendee_campaign_name text, linked_at timestamptz, stage text,
               confirmed_value_inr numeric, note text)
language sql stable as $$
  select a.activation_id, a.brand_id, b.brand_name, a.opportunity_id, o.opportunity_name, a.attendee_campaign_id,
         a.attendee_campaign_name, a.linked_at, o.stage, o.confirmed_value_inr,
         'Association only: the link records that a sponsor supported an attendee campaign, not that it caused extra visitors.'
  from sponsor_activations a
  join brands b on b.brand_id = a.brand_id
  left join opportunities_asof(as_of) o on o.opportunity_id = a.opportunity_id
  where a.linked_at < cutoff(as_of)
$$;

-- Decision flags: Slide 3 of the deck + CLAUDE.md thresholds.
-- flag: scale | change | stop | escalate | ok | watch | no data
create or replace function get_decision_flags(as_of date)
returns table (bet text, rule text, scope text, metric text, threshold text, flag text, action text)
language sql stable as $$
  -- Bet 1: upfront terms. Share of signed cash invoiced with a due date before the fest, checked at T-30
  -- (or at the as-of date if that is earlier). CLAUDE.md: >=70% else push the advance-payment offer;
  -- slide 3 splits the passing band: >=85% scale, 70-85% change.
  select '1 Upfront terms', 'Signed cash due before the fest (at T-30)', 'all cash deals', x.metric,
         '>=85% scale; 70-85% change; <70% stop (push advance payment)', x.flag, x.action
  from (
    select
      coalesce(round(100 * inv / nullif(sc,0)) || '% (Rs ' || to_char(inv / 100000.0, 'FM990.00') || 'L of Rs ' || to_char(sc / 100000.0, 'FM990.00') || 'L signed cash, checked ' || to_char(chk, 'DD Mon YYYY') || '; simulated payments)', 'no signed cash'),
      case when sc = 0 then 'no data' when inv / sc >= 0.85 then 'scale' when inv / sc >= 0.70 then 'change' else 'stop' end,
      case when sc = 0 then 'No signed cash yet'
           when inv / sc >= 0.85 then 'Offer upfront terms to every sponsor'
           when inv / sc >= 0.70 then 'Bigger bonus deliverable for late signers'
           else 'Push the advance-payment offer: chase 50% advances' end
    from (
      select chk,
        (select coalesce(sum(confirmed_value_inr),0) from opportunities_asof(chk) where stage = 'partner_confirmed' and support_type = 'cash') sc,
        (select coalesce(sum(p.invoice_amount_inr),0) from payments p
           join opportunities_asof(chk) o on o.opportunity_id = p.opportunity_id and o.stage = 'partner_confirmed' and o.support_type = 'cash'
           where p.invoice_date <= chk and p.due_date < ist_date(event_start())) inv
      from (select least(as_of, ist_date(event_start() - interval '30 days')) chk) d
    ) y
  ) x(metric, flag, action)
  union all
  -- Bet 2: proposal within 7 days of qualifying
  select '2 7-day proposals', 'Qualified brands with a proposal within 7 days', s.scope,
         s.proposed_within_7d || ' of ' || s.cohort || ' (' || round(coalesce(s.rate,0) * 100) || '%); median '
           || coalesce(s.median_days_to_proposal::text, '-') || ' days to first proposal; '
           || (s.cohort - s.with_any_proposal) || ' never got one',
         '>=80% scale; 50-80% change; <50% escalate', s.flag,
         case s.flag when 'scale' then 'Give owners more brands'
                     when 'change' then 'Move brands to owners with fewer open deals'
                     when 'escalate' then 'Escalate: team heads clear the proposal backlog'
                     else 'Not enough qualified brands yet' end
  from get_proposal_sla(as_of) s
  union all
  -- Bet 3: warm intros per week (two most recent 7-day windows)
  select '3 Warm intros', 'New warm brands per week', 'warm campaigns',
         string_agg('week to ' || to_char(w.week_ending, 'DD Mon') || ': ' || w.new_warm_brands, ', ' order by w.week_ending),
         '>=2/week for 2 weeks scale; 1-2 change; <1/week for 2 weeks stop (change sourcing)',
         case when max(w.new_warm_brands) < 1 then 'stop'
              when min(w.new_warm_brands) >= 2 then 'scale' else 'change' end,
         case when max(w.new_warm_brands) < 1 then 'Below 1 new warm brand a week for 2 weeks: change sourcing'
              when min(w.new_warm_brands) >= 2 then 'Move 2 more people into warm intros'
              else 'Switch source: alumni or past sponsors' end
  from (select * from get_warm_intake(as_of) order by week_ending desc limit 2) w
  union all
  -- Cold follow-ups (stop doing): per cold campaign
  select 'Stop doing', 'Cold follow-ups after touch 2', c.sponsor_campaign_id || ' ' || c.campaign_name,
         f.follow_up_sends || ' follow-up sends, ' || f.follow_up_replies || ' replies, ' || f.follow_up_positive || ' positive',
         'stop if 0 positive after 30 follow-up sends',
         case when f.follow_up_positive > 0 then 'ok'
              when f.follow_up_sends >= 30 then 'stop'
              else 'watch' end,
         case when f.follow_up_positive > 0 then 'Follow-ups are producing positive replies'
              when f.follow_up_sends >= 30 then 'Stop follow-ups after touch 2 (first touch only)'
              else 'Below 30 follow-up sends; keep watching' end
  from sponsor_campaigns c, lateral get_follow_up_summary(as_of, c.sponsor_campaign_id) f
  where campaign_kind(c.channel) = 'cold'
  union all
  -- Stale opportunities -> tasks
  select 'Execution', 'Open opportunities with no stage change in 14+ days', 'all open opportunities',
         count(*) || ' stale, ' || count(*) filter (where not has_open_task) || ' without an open task',
         'any stale opportunity becomes a task for its owner',
         case when count(*) filter (where not has_open_task) > 0 then 'escalate' else 'ok' end,
         case when count(*) filter (where not has_open_task) > 0 then 'Create a follow-up task for each owner (Pipeline page)'
              else 'All stale opportunities have open tasks' end
  from list_stale_opportunities(as_of, 14)
  union all
  select '4 Activation bundles', 'Attach rate; close rate bundled vs not', 'n/a',
         (select count(*) from list_activations(as_of)) || ' activation links in 2025 (association only, not causal uplift)',
         '>=25% attach scale; <15% after 8 offers change; bundled close rate 15 pts lower stop',
         'no data', 'Bundles are a 2026 bet; the 2025 dataset has no bundle offers to measure'
  union all
  select '5 CSR / hiring track', 'CSR and HR meetings booked; proposals sent', 'n/a',
         'No CSR or HR budget field in the dataset',
         '1+ signed by week 6 scale; <3 meetings by week 4 stop',
         'no data', 'Track CSR/HR meetings as tasks or a new campaign once the 2026 test starts'
$$;

-- One row per sponsor campaign with every stage count, conversion, value, reply rate by touch, and a decision flag.
create or replace function compare_campaigns(as_of date)
returns table (
  sponsor_campaign_id text, campaign_name text, channel text, kind text, owner_id text, owner_name text,
  prospects int, replied_brands int, positive_reply_brands int, meeting_held_brands int, qualified_brands int,
  opportunities int, proposals int, confirmed int, lost int, open_opportunities int,
  confirmed_value_inr numeric, confirmed_cash_inr numeric, confirmed_in_kind_inr numeric, open_pipeline_inr numeric,
  idle_qualified_brands int,
  rate_prospect_to_positive numeric, rate_qualified_to_opportunity numeric, rate_opportunity_to_confirmed numeric,
  rate_prospect_to_confirmed numeric,
  touch1_sends int, touch1_reply_rate numeric, touch2_sends int, touch2_reply_rate numeric, touch3_sends int, touch3_reply_rate numeric,
  follow_up_sends int, follow_up_positive int, proposal_sla_rate numeric,
  flag text, flag_reason text
)
language sql stable as $$
  with base as (
    select c.*, f.*, fu.follow_up_sends fus, fu.follow_up_positive fup, sla.rate sla_rate, sla.cohort sla_cohort,
      (select count(*) from list_idle_qualified(as_of) i where i.sponsor_campaign_id = c.sponsor_campaign_id)::int idle,
      (select t.sends from get_reply_rates_by_touch(as_of, c.sponsor_campaign_id) t where t.touch = '1') t1s,
      (select t.reply_rate from get_reply_rates_by_touch(as_of, c.sponsor_campaign_id) t where t.touch = '1') t1r,
      (select t.sends from get_reply_rates_by_touch(as_of, c.sponsor_campaign_id) t where t.touch = '2') t2s,
      (select t.reply_rate from get_reply_rates_by_touch(as_of, c.sponsor_campaign_id) t where t.touch = '2') t2r,
      (select t.sends from get_reply_rates_by_touch(as_of, c.sponsor_campaign_id) t where t.touch = '3+') t3s,
      (select t.reply_rate from get_reply_rates_by_touch(as_of, c.sponsor_campaign_id) t where t.touch = '3+') t3r
    from sponsor_campaigns c
    cross join lateral get_funnel(as_of, c.sponsor_campaign_id) f
    cross join lateral get_follow_up_summary(as_of, c.sponsor_campaign_id) fu
    cross join lateral get_proposal_sla(as_of, c.sponsor_campaign_id) sla
  )
  select b.sponsor_campaign_id, b.campaign_name, b.channel, campaign_kind(b.channel), b.owner_id, b.owner_name,
    b.prospects, b.replied_brands, b.positive_reply_brands, b.meeting_held_brands, b.qualified_brands,
    b.opportunities, b.proposals, b.confirmed, b.lost, b.open_opportunities,
    b.confirmed_value_inr, b.confirmed_cash_inr, b.confirmed_in_kind_inr, b.open_pipeline_inr, b.idle,
    b.rate_prospect_to_positive, b.rate_qualified_to_opportunity,
    round(b.confirmed::numeric / nullif(b.opportunities,0), 4), b.rate_prospect_to_confirmed,
    b.t1s, b.t1r, b.t2s, b.t2r, b.t3s, b.t3r, b.fus, b.fup, b.sla_rate,
    case
      when campaign_kind(b.channel) = 'cold' and b.fus >= 30 and b.fup = 0 then 'stop'
      when campaign_kind(b.channel) = 'cold' and b.confirmed = 0 and b.opportunities > 0 then 'change'
      when b.confirmed > 0 and b.idle > 0 then 'change'
      when b.confirmed > 0 then 'scale'
      else 'change' end,
    case
      when campaign_kind(b.channel) = 'cold' and b.fus >= 30 and b.fup = 0 then
        'Stop follow-ups after touch 2: ' || b.fus || ' follow-up sends, 0 positive replies; ' || b.confirmed || ' confirmed from ' || b.opportunities || ' opportunities'
      when campaign_kind(b.channel) = 'cold' and b.confirmed = 0 and b.opportunities > 0 then
        '0 confirmed from ' || b.opportunities || ' opportunities; ' || b.fus || ' follow-up sends (below the 30-send stop rule), ' || b.fup || ' positive'
      when b.confirmed > 0 and b.idle > 0 then
        'Converts (' || b.confirmed || ' of ' || b.opportunities || ' opportunities confirmed) but ' || b.idle || ' qualified brands have no opportunity: send proposals before adding volume'
      when b.confirmed > 0 then
        'Converts (' || b.confirmed || ' of ' || b.opportunities || ' opportunities confirmed) and no idle qualified brands: scale intake'
      else 'No confirmed partnerships yet' end
  from base b order by b.sponsor_campaign_id
$$;
