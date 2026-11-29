-- Sponsorship Growth Center: schema
-- Source tables keep the dataset's original column names. All timestamps are timestamptz (source is IST +05:30).
-- History tables get two extra app columns (recorded_by, recorded_at) so in-app edits are distinguishable.

-- Drop every function this app defined earlier (return types may have changed). Extension functions are kept.
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = current_schema() and p.prokind = 'f'
             and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute 'drop function if exists ' || r.sig || ' cascade';
  end loop;
end $$;

drop table if exists att_checkins, att_registrations, att_people, att_targets cascade;
drop table if exists renewals, deliverables, opportunity_tiers, tiers, team_roles cascade;
drop table if exists decision_rules, team_display_names, payment_receipts cascade;
drop table if exists data_state, llm_usage, visitor_usage, replay_store, loop_progress cascade;
drop table if exists chat_cache, todo_dismissals, edit_log, import_log, costs, budgets, tasks, considered_bets, initiatives, payments, assumptions, settings, flag_thresholds, sponsor_campaigns_original cascade;
drop table if exists sponsor_activations, opportunity_history, partner_opportunities, brand_qualification,
  sponsor_interactions, sponsor_campaigns, sponsor_contacts, brands, targets, event, field_guide, read_me cascade;
drop sequence if exists app_history_seq;

create table read_me (topic text not null, description text not null, primary key (topic, description));
create table field_guide (source_table text, field text, data_type text, meaning text, primary key (source_table, field));

create table event (
  event_name text primary key, history_start date, history_end date,
  event_starts_at timestamptz not null, event_ends_at timestamptz not null,
  timezone text, currency text, fictional boolean
);

create table targets (
  effective_at timestamptz not null, qualified_brands_goal numeric not null, confirmed_partnerships_goal numeric not null,
  target_version text primary key
);

create table brands (
  brand_name text, industry text, owner_name text, created_at timestamptz,
  brand_id text primary key, owner_id text
);

create table sponsor_contacts (
  contact_name text, job_title text, brand_name text, created_at timestamptz,
  contact_id text primary key, brand_id text references brands(brand_id)
);

create table sponsor_campaigns (
  campaign_name text, channel text, objective text, audience text, owner_name text,
  planned_start_at timestamptz, planned_end_at timestamptz, created_at timestamptz,
  sponsor_campaign_id text primary key, owner_id text,
  created_in_app boolean not null default false   -- app column: campaigns added on the Owners page
);

create table sponsor_interactions (
  brand_name text, contact_name text, campaign_name text, channel text, event_type text, outcome text, summary text,
  occurred_at timestamptz not null, interaction_id text primary key, attempt_id text, origin_interaction_id text,
  brand_id text references brands(brand_id), contact_id text references sponsor_contacts(contact_id),
  sponsor_campaign_id text references sponsor_campaigns(sponsor_campaign_id), owner_id text
);
create index on sponsor_interactions (brand_id);
create index on sponsor_interactions (contact_id, occurred_at);
create index on sponsor_interactions (origin_interaction_id);

create table brand_qualification (
  brand_name text, qualification_status text not null, reason text, source_campaign_name text,
  effective_at timestamptz not null, history_id text primary key,
  brand_id text not null references brands(brand_id), sponsor_campaign_id text references sponsor_campaigns(sponsor_campaign_id),
  recorded_by text not null default 'dataset', recorded_at timestamptz not null default now(),
  check (qualification_status in ('unreviewed','engaged','qualified','unqualified','dormant'))
);
create index on brand_qualification (brand_id, effective_at);

create table partner_opportunities (
  opportunity_name text, brand_name text, primary_contact_name text, originating_campaign_name text,
  support_type text check (support_type in ('cash','in_kind')), created_at timestamptz not null,
  opportunity_id text primary key, brand_id text references brands(brand_id),
  primary_contact_id text references sponsor_contacts(contact_id),
  sponsor_campaign_id text references sponsor_campaigns(sponsor_campaign_id),
  created_in_app boolean not null default false   -- app column: opportunities opened in the app (e.g. for an idle qualified brand)
);

create table opportunity_history (
  opportunity_name text, brand_name text, stage text not null, proposed_value_inr numeric, confirmed_value_inr numeric,
  owner_name text, effective_at timestamptz not null, history_id text primary key,
  opportunity_id text not null references partner_opportunities(opportunity_id), brand_id text references brands(brand_id), owner_id text,
  recorded_by text not null default 'dataset', recorded_at timestamptz not null default now(),
  check (stage in ('prospecting','contacted','proposal_sent','negotiating','partner_confirmed','lost','withdrawn'))
);
create index on opportunity_history (opportunity_id, effective_at);

create table sponsor_activations (
  brand_name text, opportunity_name text, attendee_campaign_name text, activation_note text, linked_at timestamptz,
  activation_id text primary key, brand_id text references brands(brand_id),
  opportunity_id text references partner_opportunities(opportunity_id), attendee_campaign_id text
);

-- App-generated history IDs (OHX00001 / BQX00001) sort after dataset IDs, which matters only as a tie-break.
create sequence app_history_seq;

-- ---------- App tables ----------
-- Copy of the source campaigns so "Reset demo data" can undo campaign edits.
create table sponsor_campaigns_original as select * from sponsor_campaigns with no data;

-- Settings that are not planning assumptions (payment terms, default date, season start).
create table settings (
  key text primary key, label text not null, value numeric, value_text text, note text, sort_order int not null default 0
);

-- Every decision-flag threshold, editable (slide 3 of the deck).
create table flag_thresholds (
  key text primary key, bet text not null, label text not null, value numeric not null, unit text, note text,
  sort_order int not null default 0
);

-- The five 2026 bets (Initiatives page).
create table initiatives (
  id text primary key, bet_no int not null, name text not null, description text,
  score_lakh numeric not null, confidence text, hours_budget numeric not null,
  owner_id text, owner_name text, flag_key text, kpi text, need text,
  flag_key2 text, kpi2 text, need2 text, stop_rule text,
  owner_role text, mechanism text
);
create table considered_bets (
  id text primary key, name text not null, score numeric, evidence text, reason text, sort_order int
);

create table tasks (
  id bigint generated always as identity primary key,
  title text not null, description text,
  owner_id text, owner_name text,
  related_opportunity_id text references partner_opportunities(opportunity_id),
  related_brand_id text references brands(brand_id),
  related_campaign_id text references sponsor_campaigns(sponsor_campaign_id) on delete set null,
  initiative_id text references initiatives(id) on delete set null,
  due_date date,
  status text not null default 'todo' check (status in ('todo','doing','done')),
  created_by text not null default 'user' check (created_by in ('user','chatbot')),
  -- source: who made the task: the user, the chatbot (confirmed draft) or a rule (an accepted to-do suggestion). rule_key names the rule.
  source text not null default 'user' check (source in ('user','chatbot','rule')),
  rule_key text,
  draft_key text,   -- idempotency key of a confirmed draft (draft id + position): confirming twice never creates a second task
  created_at timestamptz not null default now()
);

-- Rule-suggested to-dos the owner dismissed (so they do not come back). ref_id is a brand_id (handoff) or an opportunity_id (other rules).
create table todo_dismissals (
  rule_key text not null, ref_id text not null, dismissed_at timestamptz not null default now(),
  primary key (rule_key, ref_id)
);

-- SIMULATED, not source data. See seed_payments() for the deterministic rule.
create table payments (
  id bigint generated always as identity primary key,
  opportunity_id text not null unique references partner_opportunities(opportunity_id),
  invoice_amount_inr numeric not null, invoice_date date not null, due_date date not null,
  received_amount_inr numeric, received_at timestamptz,   -- rollup of verified receipts (kept in step by a trigger); the ledger is payment_receipts
  note text
);
create table payment_receipts (
  id bigint generated always as identity primary key,
  payment_id bigint not null references payments(id) on delete cascade,
  kind text not null default 'receipt' check (kind in ('receipt', 'refund')),
  amount_inr numeric not null check (amount_inr > 0),          -- cash received in the bank (or refunded), excluding TDS; never negative: refunds are their own kind
  tds_inr numeric not null default 0 check (tds_inr >= 0),     -- tax withheld by the sponsor: settles the invoice and counts in the gross north star, shown as its own line
  received_at timestamptz not null,
  reference text not null unique,                              -- bank or UTR reference; the same reference imported twice is one payment
  verification text not null default 'verified' check (verification in ('verified', 'pending')),
  provenance text not null default '[S]' check (provenance in ('[D]', '[S]', 'user')),
  created_at timestamptz not null default now()
);

create table assumptions (
  key text primary key,
  label text not null,
  value numeric not null,
  display text,               -- how the value was derived, e.g. '36/44'
  unit text,                  -- ratio | count | inr
  source text not null check (source in ('dataset','GHC experience','assumption')),
  note text,
  sort_order int not null default 0,
  updated_at timestamptz not null default now()
);

-- Budgets and costs in INR per campaign or initiative. Seeded values are SIMULATED (flagged per row).
create table budgets (
  scope text not null check (scope in ('campaign','initiative')), scope_id text not null,
  budget_inr numeric not null, simulated boolean not null default true, note text,
  source text not null default 'simulated' check (source in ('simulated','assumption','app')),
  primary key (scope, scope_id)
);
create table costs (
  id bigint generated always as identity primary key,
  scope text not null check (scope in ('campaign','initiative')), scope_id text not null,
  category text not null check (category in ('collateral','activation delivery','stall','travel')),
  amount_inr numeric not null, simulated boolean not null default true, note text
);

-- What the last import did (raw rows, blank rows dropped, duplicates removed). Feeds the Data checks page.
create table import_log (
  table_name text primary key, sheet text, rows_in_sheet int, blank_rows_dropped int, rows_with_id int,
  duplicates_removed int, rows_loaded int, source_file text, loaded_at timestamptz not null default now()
);

-- Every write made in the app (filled by triggers).
create table edit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor text not null, action text not null, entity text not null, entity_id text,
  field text, old_value text, new_value text, as_of date, note text
);
create index on edit_log (at desc);

-- ---------- attendee data (data/Attendee_Dataset.xlsx; read-only; used by the audience card) ----------
-- Original column names; deduplicated on the stable IDs (person_id, registration_id, event_id, target_version).
create table att_targets (
  effective_at timestamptz not null, identified_external_people_goal numeric, registration_goal numeric,
  unique_external_visitors_goal numeric, marketing_budget_inr numeric, target_version text primary key
);
create table att_people (
  person_name text, person_type text, first_seen_at timestamptz, first_touch_source text, first_campaign_name text,
  owner_name text, person_id text primary key, first_campaign_id text, owner_id text
);
create table att_registrations (
  person_name text, campaign_name text, owner_name text, registered_at timestamptz, registration_id text primary key,
  person_id text, campaign_id text, owner_id text
);
create table att_checkins (
  person_name text, campaign_name text, owner_name text, occurred_at timestamptz, result text, verification text, source text,
  event_id text primary key, person_id text, registration_id text, campaign_id text, owner_id text
);

-- ---------- post-launch (app data) ----------
-- Renewal list: one row per 2025 confirmed sponsor, with its 2026 status (editable; starts 'not contacted').
create table renewals (
  brand_id text primary key references brands(brand_id),
  status text not null default 'not contacted' check (status in ('not contacted','contacted','in talks','renewed','declined')),
  owner_id text, owner_name text, note text, updated_at timestamptz not null default now()
);
-- Deliverables proof log (SIMULATED): what each confirmed sponsor was promised and whether proof was logged.
create table deliverables (
  id bigint generated always as identity primary key,
  opportunity_id text not null references partner_opportunities(opportunity_id), brand_id text,
  item text not null, due_date date not null,
  status text not null default 'pending' check (status in ('pending','delivered','proof logged')),
  proof_note text, simulated boolean not null default true
);

-- ---------- 2026 offer (sponsor_model_v5.py) ----------
-- Tiers [A]. Slots share pools: 1 Title, 8 Gold, 31 Partner/Associate = 40 sponsor slots.
-- Gold and Title carry category exclusivity: one exclusive-tier sponsor per industry.
create table tiers (
  tier text primary key, price_inr numeric not null, slot_pool text not null, pool_slots int not null,
  exclusive boolean not null default false, note text, sort_order int not null default 0
);
-- 2026 tier on an opportunity (app data; 2025 records have no tiers).
create table opportunity_tiers (
  opportunity_id text primary key references partner_opportunities(opportunity_id) on delete cascade,
  tier text not null references tiers(tier), addon boolean not null default false,
  assigned_at timestamptz not null default now(), assigned_as_of date
);
-- Team of 10 [A]: who does what in 2026.
create table team_roles (
  role text primary key, people int not null, owns text, initiative_ids text, source text not null default 'assumption', sort_order int
);

-- Chatbot answer cache (app data, never shown as data; see sql/08_chat.sql)
create table chat_cache (key text primary key, value jsonb not null, created_at timestamptz not null default now(), permanent boolean not null default false);

-- Deal details (expected sign date, close reason); also created by 06_deals.sql. Needed before 05 (the forecast reads expected sign dates).
create table if not exists deal_details (
  opportunity_id text primary key references partner_opportunities(opportunity_id) on delete cascade,
  expected_sign_date date,
  close_reason text,
  updated_at timestamptz not null default now()
);

-- The decision rules of deck slide 3 (one row per bet; every flag, page, tour step and analyst answer reads its wording from here).
create table if not exists decision_rules (
  key text primary key, bet text not null, metric text not null, need text not null,
  scale_rule text, scale_action text, change_rule text, change_action text, stop_rule text, stop_action text,
  hold_action text, min_evidence text, sort_order int
);

create unique index tasks_draft_key on tasks (draft_key) where draft_key is not null;

-- Display names for the team (source rows keep dataset names; lib/names.ts mirrors this table).
create table team_display_names (
  owner_id text primary key, dataset_name text not null, first_name text not null, display_name text not null
);
insert into team_display_names (owner_id, dataset_name, first_name, display_name) values
  ('T02', 'Kabir Shah', 'Kabir', 'Prem'), ('T03', 'Meera Iyer', 'Meera', 'Russel'),
  ('T01', 'Riya Kapoor', 'Riya', 'Sunitha'), ('T05', 'Nisha Rao', 'Nisha', 'Sagar');
