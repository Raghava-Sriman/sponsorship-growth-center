-- 00_schema_additions.sql: IDEMPOTENT additions to an existing database (never removes a table, safe to run any number of times).
-- Used by sql/supabase_migrate.sql (see scripts/build-migrate-sql.mjs). A fresh database gets the full schema from 01_schema.sql instead.
-- Tables and columns added since the first Supabase deployment:

create table if not exists todo_dismissals (
  rule_key text not null, ref_id text not null, dismissed_at timestamptz not null default now(),
  primary key (rule_key, ref_id)
);

create table if not exists tiers (
  tier text primary key, price_inr numeric not null, slot_pool text not null, pool_slots int not null,
  exclusive boolean not null default false, note text, sort_order int not null default 0
);

create table if not exists opportunity_tiers (
  opportunity_id text primary key references partner_opportunities(opportunity_id) on delete cascade,
  tier text not null references tiers(tier), addon boolean not null default false,
  assigned_at timestamptz not null default now(), assigned_as_of date
);

create table if not exists team_roles (
  role text primary key, people int not null, owns text, initiative_ids text, source text not null default 'assumption', sort_order int
);

create sequence if not exists user_seq;

create table if not exists deal_details (
  opportunity_id text primary key references partner_opportunities(opportunity_id) on delete cascade,
  expected_sign_date date,
  close_reason text,
  updated_at timestamptz not null default now()
);

alter table initiatives add column if not exists owner_role text;
alter table initiatives add column if not exists mechanism text;
alter table partner_opportunities add column if not exists created_in_app boolean not null default false;
alter table tasks add column if not exists source text not null default 'user';
alter table tasks add column if not exists rule_key text;
alter table tasks add column if not exists draft_key text;
create unique index if not exists tasks_draft_key on tasks (draft_key) where draft_key is not null;
do $$ begin
  alter table tasks add constraint tasks_source_check check (source in ('user', 'chatbot', 'rule'));
exception when duplicate_object then null; end $$;
update tasks set source = 'chatbot' where created_by = 'chatbot' and source = 'user';

create table if not exists chat_cache (key text primary key, value jsonb not null, created_at timestamptz not null default now(), permanent boolean not null default false);
alter table chat_cache add column if not exists permanent boolean not null default false;

create table if not exists decision_rules (
  key text primary key, bet text not null, metric text not null, need text not null,
  scale_rule text, scale_action text, change_rule text, change_action text, stop_rule text, stop_action text,
  hold_action text, min_evidence text, sort_order int
);

-- Payment ledger (verified receipts, TDS, refunds, references).
create table if not exists payment_receipts (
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

-- Display names for the team. Source rows keep the dataset names; the app maps them on output (lib/names.ts mirrors this table).
create table if not exists team_display_names (
  owner_id text primary key, dataset_name text not null, first_name text not null, display_name text not null
);
insert into team_display_names (owner_id, dataset_name, first_name, display_name) values
  ('T02', 'Kabir Shah', 'Kabir', 'Prem'), ('T03', 'Meera Iyer', 'Meera', 'Russel'),
  ('T01', 'Riya Kapoor', 'Riya', 'Sunitha'), ('T05', 'Nisha Rao', 'Nisha', 'Sagar')
on conflict (owner_id) do update set dataset_name = excluded.dataset_name, first_name = excluded.first_name, display_name = excluded.display_name;
