-- 07_todos.sql: My to-dos (rule-suggested items, accept / dismiss), completion progress for the head view.
-- Loaded after 06_deals.sql and before 04_security.sql.

-- ---------- rule-suggested to-dos ----------
-- Four deterministic rules over the snapshot as of the date. Nothing is written until the owner clicks Accept.
--   handoff   Brand owners:   a qualified brand with no opportunity for MORE than 5 days -> hand it to an account owner (owner = brands.owner_id).
--   proposal  Account owners: an open opportunity still before proposal_sent 5+ days after its brand qualified (owner = opportunity owner).
--   escalate  Account owners: an open deal that is not confirmed and past T-30 (MoU lock) -> escalate to the head.
--   chase     Account owners: a confirmed cash deal whose (simulated) invoice is due before T-7, already due on the date, and not received.
-- A suggestion is hidden when (a) an open task with the same rule_key already covers the same brand (handoff) or opportunity (others),
-- or (b) the owner dismissed it (todo_dismissals). No suggestions in review mode (after the event).
create or replace function get_todo_suggestions(as_of date, p_owner_id text default null)
returns table (rule_key text, ref_id text, brand_id text, brand_name text, opportunity_id text, owner_id text, owner_name text,
               title text, detail text, due_date date, simulated boolean)
language sql stable as $$
  with cand as (
    select 'handoff'::text rk, i.brand_id rid, i.brand_id bid, i.brand_name bname, null::text oid, i.owner_id oo, i.owner_name oname,
           'Hand off ' || i.brand_name || ' to an account owner' ttl,
           'Qualified ' || i.days_since_qualified || ' days ago with no opportunity (limit 5 days). Brand owner: ' || coalesce(i.owner_name, 'none') || '.' det,
           false sim
    from list_idle_qualified(as_of) i
    where i.days_since_qualified > 5
    union all
    select 'proposal', o.opportunity_id, o.brand_id, o.brand_name, o.opportunity_id, o.owner_id, o.owner_name,
           'Send the proposal: ' || o.opportunity_name,
           'Still ' || o.stage || ' ' || (as_of - ist_date(q.first_qualified_at)) || ' days after ' || o.brand_name || ' qualified (limit 5 days).',
           false
    from opportunities_asof(as_of) o
    join qualification_asof(as_of) q on q.brand_id = o.brand_id
    where o.is_open and o.stage in ('prospecting', 'contacted') and not o.ever_proposal
      and q.first_qualified_at is not null and as_of - ist_date(q.first_qualified_at) >= 5
    union all
    select 'escalate', d.opportunity_id, d.brand_id, d.brand_name, d.opportunity_id, d.owner_id, d.owner_name,
           'Escalate: ' || d.opportunity_name || ' is past T-30',
           'Not confirmed after T-30 (MoU lock ' || to_char(d.t30_date, 'DD Mon') || '); stage ' || d.stage || '. Close it, or ask the head to decide.',
           false
    from get_deadlines(as_of) d
    where d.red_t30
    union all
    select 'chase', d.opportunity_id, d.brand_id, d.brand_name, d.opportunity_id, d.owner_id, d.owner_name,
           'Chase payment: ' || d.brand_name,
           'Simulated invoice due ' || to_char(d.due_date, 'DD Mon') || ' (before T-7, ' || to_char(d.t7_date, 'DD Mon') || '), not received. Payments are simulated.',
           true
    from get_deadlines(as_of) d
    where d.stage = 'partner_confirmed' and d.support_type = 'cash' and not d.received
      and d.due_date is not null and d.due_date <= as_of and d.due_date < d.t7_date
  )
  select c.rk, c.rid, c.bid, c.bname, c.oid, c.oo, c.oname, c.ttl, c.det, as_of + 2, c.sim
  from cand c
  where not is_review_mode(as_of)
    and (p_owner_id is null or c.oo = p_owner_id)
    and not exists (select 1 from todo_dismissals x where x.rule_key = c.rk and x.ref_id = c.rid)
    and not exists (select 1 from tasks t where t.status <> 'done' and t.rule_key = c.rk
                    and coalesce(t.related_opportunity_id, t.related_brand_id) = coalesce(c.oid, c.bid))
  order by c.oo, c.rk, c.rid
$$;

-- Accept: the suggestion becomes a task (source 'rule', created_by 'user'), due 2 days after the as-of date.
create or replace function todo_accept(p_rule_key text, p_ref_id text, p_as_of date default null, p_owner_id text default null)
returns tasks language plpgsql as $$
declare s record; r tasks; d date := coalesce(p_as_of, default_as_of());
begin
  select * into s from get_todo_suggestions(d, p_owner_id) g where g.rule_key = p_rule_key and g.ref_id = p_ref_id;
  if s.ref_id is null then raise exception 'No such suggestion (already accepted, dismissed or no longer applies)'; end if;
  select * into r from create_tasks(jsonb_build_array(jsonb_build_object(
    'title', s.title, 'description', s.detail, 'owner_id', s.owner_id, 'due_date', s.due_date, 'source', 'rule', 'rule_key', s.rule_key,
    'related_brand_id', s.brand_id, 'related_opportunity_id', s.opportunity_id)), 'user');
  return r;
end $$;

-- Dismiss: remembered, so the suggestion does not come back (reset_demo_data clears dismissals).
create or replace function todo_dismiss(p_rule_key text, p_ref_id text) returns int language plpgsql as $$
begin
  insert into todo_dismissals (rule_key, ref_id) values (p_rule_key, p_ref_id) on conflict do nothing;
  return 1;
end $$;

-- ---------- completion progress ----------
-- "This week" = the 7 calendar days ending on the as-of date (as_of - 6 .. as_of, inclusive).
-- Planned this week = the owner's tasks (any status) due in that window. Done this week = those of them with status done.
-- Overdue = open tasks due before the as-of date (any age). Completion % = done / planned (null when nothing was planned).
-- Counts only: no task titles or lists, so the head view can show it.
create or replace function get_todo_progress(as_of date, p_owner_id text default null)
returns table (owner_id text, owner_name text, planned_week int, done_week int, completion_pct numeric, open_tasks int, overdue_tasks int)
language sql stable as $$
  select w.owner_id, w.owner_name,
    (select count(*) from tasks t where t.owner_id = w.owner_id and t.due_date between as_of - 6 and as_of)::int,
    (select count(*) from tasks t where t.owner_id = w.owner_id and t.due_date between as_of - 6 and as_of and t.status = 'done')::int,
    round(100.0 * (select count(*) from tasks t where t.owner_id = w.owner_id and t.due_date between as_of - 6 and as_of and t.status = 'done')
      / nullif((select count(*) from tasks t where t.owner_id = w.owner_id and t.due_date between as_of - 6 and as_of), 0), 0),
    (select count(*) from tasks t where t.owner_id = w.owner_id and t.status <> 'done')::int,
    (select count(*) from tasks t where t.owner_id = w.owner_id and t.status <> 'done' and t.due_date < as_of)::int
  from list_owners() w
  where p_owner_id is null or w.owner_id = p_owner_id
  order by w.owner_id
$$;

-- Head view: per-person completion %, overdue count and at-risk deals (T-30), counts only.
create or replace function get_team_completion(as_of date)
returns table (owner_id text, owner_name text, planned_week int, done_week int, completion_pct numeric, overdue_tasks int, at_risk_t30 int, red_deadlines int)
language sql stable as $$
  select p.owner_id, p.owner_name, p.planned_week, p.done_week, p.completion_pct, p.overdue_tasks, t.at_risk_t30, t.red_deadlines
  from get_todo_progress(as_of) p join get_team(as_of) t on t.owner_id = p.owner_id
  order by p.owner_id
$$;
