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

drop table if exists tasks, payments, assumptions cascade;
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
  sponsor_campaign_id text primary key, owner_id text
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
  sponsor_campaign_id text references sponsor_campaigns(sponsor_campaign_id)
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
create table tasks (
  id bigint generated always as identity primary key,
  title text not null, description text,
  owner_id text, owner_name text,
  related_opportunity_id text references partner_opportunities(opportunity_id),
  related_brand_id text references brands(brand_id),
  related_campaign_id text references sponsor_campaigns(sponsor_campaign_id),
  due_date date,
  status text not null default 'todo' check (status in ('todo','doing','done')),
  created_by text not null default 'user' check (created_by in ('user','chatbot')),
  created_at timestamptz not null default now()
);

-- SIMULATED, not source data. See seed_payments() for the deterministic rule.
create table payments (
  id bigint generated always as identity primary key,
  opportunity_id text not null unique references partner_opportunities(opportunity_id),
  invoice_amount_inr numeric not null, invoice_date date not null, due_date date not null,
  received_amount_inr numeric, received_at timestamptz,
  note text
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
