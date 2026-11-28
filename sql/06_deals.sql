-- 06_deals.sql: New deal (user-created brands and opportunities, ids prefixed "U") and mark lost / withdrawn with a required reason.
-- Loaded after 05_insights.sql and before 04_security.sql.
-- Id scheme (one sequence, user_seq): brand UB0001, opportunity UO0002, opportunity history UH0003, qualification history UQ0004.
-- Rows are shaped like the source data (brands, brand_qualification, partner_opportunities, opportunity_history) and flagged
-- created_in_app / recorded_by = 'app', so reset_demo_data() removes them and the as-of views read them like any other row.

create sequence if not exists user_seq;

-- App-only details per opportunity: the expected sign date entered with a new deal and the reason a deal was closed lost / withdrawn.
-- Applies to source opportunities too (a reason can be recorded for any deal), so reset_demo_data() clears the whole table.
create table if not exists deal_details (
  opportunity_id text primary key references partner_opportunities(opportunity_id) on delete cascade,
  expected_sign_date date,
  close_reason text,
  updated_at timestamptz not null default now()
);
drop trigger if exists log_deal_details on deal_details;
create trigger log_deal_details after insert or update on deal_details for each row execute function log_edit('opportunity_id');

create or replace function list_deal_details()
returns table (opportunity_id text, expected_sign_date date, close_reason text)
language sql stable as $$ select opportunity_id, expected_sign_date, close_reason from deal_details $$;

-- Brand picker: every brand, optionally filtered by a case-insensitive name search. user_created = added in the app (UB ids).
create or replace function list_brands(p_q text default null)
returns table (brand_id text, brand_name text, industry text, owner_id text, owner_name text, user_created boolean)
language sql stable as $$
  select b.brand_id, b.brand_name, b.industry, b.owner_id, b.owner_name, b.brand_id like 'UB%'
  from brands b
  where p_q is null or btrim(p_q) = '' or b.brand_name ilike '%' || btrim(p_q) || '%'
  order by b.brand_name, b.brand_id
$$;

-- New deal. Either an existing brand (p_brand_id) or a new one (p_brand_name + p_industry + p_brand_owner_id; duplicate names rejected,
-- ignoring case and extra spaces). Writes: brand (new only), a 'qualified' qualification version (only if the brand is not already
-- qualified on the date), the opportunity, and its first history version dated p_effective_at. Value = p_value_inr, else the tier price.
-- A tier (Associate 60k / Partner 95k / Gold 1.5L / Title 2.5L) is assigned through assign_tier, so Gold/Title category exclusivity and slot
-- limits apply. A cash deal created at partner_confirmed gets its simulated invoice, like confirming it later does.
create or replace function new_deal(
  p_brand_id text default null, p_brand_name text default null, p_industry text default null, p_brand_owner_id text default null,
  p_campaign_id text default null, p_tier text default null, p_value_inr numeric default null, p_support_type text default 'cash',
  p_owner_id text default null, p_stage text default 'proposal_sent', p_expected_sign_date date default null,
  p_effective_at timestamptz default null)
returns opportunity_history language plpgsql as $$
declare
  eff timestamptz := coalesce(p_effective_at, now()); d date := ist_date(coalesce(p_effective_at, now()));
  b brands; camp sponsor_campaigns; v_bid text; v_name text; v_bowner text; v_bowner_name text; v_acct text; v_acct_name text;
  v_val numeric; v_price numeric; v_id text; v_cur text; v_later int; r opportunity_history; terms int := setting_num('payment_terms_days', 21)::int;
begin
  if is_review_mode(d) then raise exception 'Review mode (% is after the event): results only, no new deals', d; end if;
  if p_stage not in ('prospecting','contacted','proposal_sent','negotiating','partner_confirmed') then raise exception 'Invalid stage for a new deal'; end if;
  if p_support_type not in ('cash','in_kind') then raise exception 'Support type must be cash or in_kind'; end if;
  select * into camp from sponsor_campaigns where sponsor_campaign_id = p_campaign_id;
  if camp.sponsor_campaign_id is null then raise exception 'Choose a channel / campaign'; end if;
  if p_tier is not null and p_tier <> '' then
    select price_inr into v_price from tiers where tier = p_tier;
    if v_price is null then raise exception 'Unknown tier %', p_tier; end if;
  end if;
  v_val := coalesce(p_value_inr, v_price);
  if v_val is null or v_val <= 0 then raise exception 'Enter a value or choose a tier'; end if;

  if p_brand_id is not null and p_brand_id <> '' then
    select * into b from brands where brand_id = p_brand_id;
    if b.brand_id is null then raise exception 'Unknown brand %', p_brand_id; end if;
    if exists (select 1 from opportunities_asof(d) o where o.brand_id = b.brand_id and o.is_open) then
      raise exception '% already has an open opportunity', b.brand_name;
    end if;
    v_bid := b.brand_id; v_name := b.brand_name; v_bowner := b.owner_id; v_bowner_name := b.owner_name;
  else
    v_name := regexp_replace(btrim(coalesce(p_brand_name, '')), '[[:space:]]+', ' ', 'g');
    if v_name = '' then raise exception 'Brand name is required'; end if;
    if exists (select 1 from brands x where lower(regexp_replace(btrim(x.brand_name), '[[:space:]]+', ' ', 'g')) = lower(v_name)) then
      raise exception 'A brand named "%" already exists: choose it from the list instead', v_name;
    end if;
    if btrim(coalesce(p_industry, '')) = '' then raise exception 'Industry is required for a new brand'; end if;
    select owner_name into v_bowner_name from list_owners() where owner_id = p_brand_owner_id;
    if v_bowner_name is null then raise exception 'Choose the brand owner (unknown owner %)', coalesce(p_brand_owner_id, 'none'); end if;
    v_bowner := p_brand_owner_id;
    v_bid := 'UB' || lpad(nextval('user_seq')::text, 4, '0');
    insert into brands (brand_name, industry, owner_name, created_at, brand_id, owner_id)
    values (v_name, btrim(p_industry), v_bowner_name, eff, v_bid, v_bowner);
    insert into edit_log (actor, action, entity, entity_id, new_value, as_of, note)
    values (edit_actor(), 'create', 'brands', v_bid, v_name || ' (' || btrim(p_industry) || ', owner ' || v_bowner_name || ')', d, 'brand created with a new deal');
  end if;

  v_acct := coalesce(nullif(p_owner_id, ''), v_bowner);
  select owner_name into v_acct_name from list_owners() where owner_id = v_acct;
  if v_acct_name is null then raise exception 'Unknown account owner %', v_acct; end if;

  -- qualification: a deal implies the brand is qualified on that date
  select qualification_status into v_cur from brand_qualification
   where brand_id = v_bid and effective_at <= eff order by effective_at desc, history_id desc limit 1;
  select count(*) into v_later from brand_qualification where brand_id = v_bid and effective_at > eff;
  if v_later > 0 then raise exception 'The brand has a qualification dated after %; history can only be appended', eff; end if;
  if v_cur is distinct from 'qualified' then
    insert into brand_qualification (brand_name, qualification_status, reason, source_campaign_name, effective_at, history_id, brand_id,
      sponsor_campaign_id, recorded_by, recorded_at)
    values (v_name, 'qualified', 'Deal created in the app', camp.campaign_name, eff, 'UQ' || lpad(nextval('user_seq')::text, 4, '0'), v_bid,
      camp.sponsor_campaign_id, 'app', now());
  end if;

  v_id := 'UO' || lpad(nextval('user_seq')::text, 4, '0');
  insert into partner_opportunities (opportunity_name, brand_name, primary_contact_name, originating_campaign_name, support_type, created_at,
    opportunity_id, brand_id, primary_contact_id, sponsor_campaign_id, created_in_app)
  values (v_name || ' festival partnership (user-created)', v_name, null, camp.campaign_name, p_support_type, eff, v_id, v_bid, null,
    camp.sponsor_campaign_id, true);
  insert into opportunity_history (opportunity_name, brand_name, stage, proposed_value_inr, confirmed_value_inr, owner_name, effective_at,
    history_id, opportunity_id, brand_id, owner_id, recorded_by, recorded_at)
  values (v_name || ' festival partnership (user-created)', v_name, p_stage, v_val, case when p_stage = 'partner_confirmed' then v_val else 0 end,
    v_acct_name, eff, 'UH' || lpad(nextval('user_seq')::text, 4, '0'), v_id, v_bid, v_acct, 'app', now())
  returning * into r;
  insert into deal_details (opportunity_id, expected_sign_date) values (v_id, p_expected_sign_date);

  if p_tier is not null and p_tier <> '' then perform assign_tier(v_id, p_tier, false, d); end if;
  if p_stage = 'partner_confirmed' and p_support_type = 'cash' then
    insert into payments (opportunity_id, invoice_amount_inr, invoice_date, due_date, received_amount_inr, received_at, note)
    values (v_id, v_val, d, d + terms, v_val, ((d + terms)::text || ' 12:00:00+05:30')::timestamptz,
            'SIMULATED: auto-created with a new deal confirmed in the app; received on the due date');
  end if;
  return r;
end $$;

-- Mark a deal lost or withdrawn. The reason is required; a new history version is inserted (nothing is overwritten) and the reason is
-- kept in deal_details and in the edit log.
create or replace function close_deal(p_opportunity_id text, p_outcome text, p_reason text, p_effective_at timestamptz default null)
returns opportunity_history language plpgsql as $$
declare r opportunity_history; cur text; v_reason text := btrim(coalesce(p_reason, '')); d date := ist_date(coalesce(p_effective_at, now()));
begin
  if is_review_mode(d) then raise exception 'Review mode (% is after the event): results only, no edits to deals', d; end if;
  if p_outcome not in ('lost', 'withdrawn') then raise exception 'Outcome must be lost or withdrawn'; end if;
  if v_reason = '' then raise exception 'A reason is required to mark a deal %', p_outcome; end if;
  select stage into cur from opportunity_history where opportunity_id = p_opportunity_id order by effective_at desc, history_id desc limit 1;
  if cur is null then raise exception 'Unknown opportunity %', p_opportunity_id; end if;
  if cur in ('lost', 'withdrawn') then raise exception 'This deal is already %', cur; end if;
  r := change_opportunity_stage(p_opportunity_id, p_outcome, p_effective_at);
  insert into deal_details (opportunity_id, close_reason) values (p_opportunity_id, v_reason)
  on conflict (opportunity_id) do update set close_reason = excluded.close_reason, updated_at = now();
  return r;
end $$;
