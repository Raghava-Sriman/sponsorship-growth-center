# Onboarding: Sponsorship Growth Center

Welcome. This guide gets you from zero to useful on the Sponsorship Growth Center.

> **Status: planning stage.** No application code is committed yet. The source of truth is the build plan (`CLAUDE.md`) and the dataset (`Sponsor Dataset.xlsx`). This guide covers what we are building, the data rules testers check, and how to pick up work. Update it as code lands.

---

## 1. What we're building (in one minute)

A command center for the CampusFest sponsorship team. It:

1. **Measures** the sponsor funnel: prospects → replies → qualified → proposals → confirmed → cash.
2. **Diagnoses** where deals stall (idle qualified brands, stale opportunities, weak campaigns).
3. **Recommends** whether to scale, change or stop each campaign, using fixed thresholds.
4. **Tracks execution** through tasks and simulated payments.
5. **Includes an AI analyst** (chat panel) that answers only from the app's data, using tool calls, never from its own guesses.

The headline story the demo must tell, **as of 20 Apr 2025**: we have **24 confirmed partnerships against a target of 28**. The cold campaigns produced **0** confirmed deals, and **12 qualified brands from warm campaigns are sitting idle** with no opportunity.

---

## 2. Stack

| Layer | Choice |
|---|---|
| App | Next.js (App Router, TypeScript) + Tailwind |
| Data | Supabase Postgres (free tier). **Every metric is a SQL function/view**, not JS math |
| Chatbot | LLM with function calling (Gemini via Google AI Studio, or the Claude API). Key in env vars only |
| Hosting | Vercel |
| Seed | Script that reads the dataset xlsx (keep the original in `/data` for testers) |

**Principle:** working and correct beats pretty. Testers check numbers, not polish.

---

## 3. The dataset

File: `Sponsor Dataset.xlsx`. Put it in `/data`. CLAUDE.md calls it `Sponsor_Dataset.xlsx`, so pick one name and make the seed script match it. It has 12 sheets, all synthetic:

| Sheet | Rows | Key ID | What it is |
|---|---|---|---|
| Read me | – | – | Data rules (summarized in §4 below) |
| Field guide | 86 | – | Definition of every field. **Read this first.** |
| Event | 1 | – | CampusFest 2025, 12–13 Apr 2025, starts 10:00 IST |
| Targets | 2 | `effective_at` | Launch plan 40 qualified / 20 partners; revised from 15 Mar 2025: 55 / 28 |
| Brands | 180 | `brand_id` (A###) | Target brands, industry, owner |
| Sponsor contacts | 270 | `contact_id` (SCON###) | People at brands; many per brand |
| Sponsor campaigns | 6 | `sponsor_campaign_id` (SC0#) | Acquisition campaigns |
| Sponsor interactions | 953 | `interaction_id` (SI#####) | Outreach, replies, meetings (**has duplicate IDs**) |
| Brand qualification | 434 | `history_id` (BQ####) | Version history of each brand's status (**has duplicate IDs**) |
| Partner opportunities | 58 | `opportunity_id` (O###) | Deals; cash or in_kind |
| Opportunity history | 230 | `history_id` (OH#####) | Version history of each deal's stage and value (**has duplicate IDs**) |
| Sponsor activations | 3 | `activation_id` (L###) | Links from deals to attendee campaigns (association only) |

Row counts are from the raw sheets, before deduplication.

### Campaigns

| ID | Name | Channel | Owner | Type |
|---|---|---|---|---|
| SC01 | Brand Discovery Email | email | Kabir Shah | cold |
| SC02 | Warm Partner Introductions | introduction | Riya Kapoor | warm |
| SC03 | Brand Leader LinkedIn | linkedin | Riya Kapoor | cold |
| SC04 | Partner Interest Form | web_inbound | Kabir Shah | warm |
| SC05 | Creator Network Referrals | introduction | Nisha Rao | warm |
| SC06 | Past Conversation Revival | email | Kabir Shah | cold |

### Owners (team members in the data)
`T01` Riya Kapoor · `T02` Kabir Shah · `T03` Meera Iyer (appears on opportunities) · `T05` Nisha Rao. Join on the ID, not the name.

### Enum values you'll see
- **Interaction `event_type`:** outreach_sent, delivered, replied, meeting_booked, meeting_held, introduction_received, web_inbound, opt_out
- **Interaction `outcome`:** sent, delivered, positive, neutral, not_interested, wrong_contact, do_not_contact, introduced, interest_submitted, scheduled, attended
- **Qualification status:** unreviewed, engaged, qualified, unqualified, dormant
- **Opportunity stage:** prospecting, contacted, proposal_sent, negotiating, partner_confirmed, lost, withdrawn

---

## 4. Data rules (testers check these; don't break them)

1. **Join on IDs only, never on names.** Import all 12 sheets with their original column names.
2. **Deduplicate on the stable ID** (`interaction_id`, `history_id`). Import retries created exact duplicate rows. Never count a repeated ID twice.
3. **History tables are full-state snapshots.** For `brand_qualification` and `opportunity_history`, the state "as of D" is the **latest version with `effective_at <= D 23:59:59 IST`**. Never sum history rows.
4. **No time travel.** Interactions count only if `occurred_at <= D`. A later outcome must never leak into an earlier snapshot.
5. **Targets are versioned too.** Use the latest `targets` row with `effective_at <= D`.
6. **Don't mix populations.** Outreach attempts ≠ contacts ≠ replying brands ≠ qualified brands ≠ opportunities ≠ confirmed partnerships. Repeated outreach to a brand is not a new brand.
7. **Value is not cash.** `confirmed_value_inr` is a *reported* value. In-kind support never counts toward cash.
8. **Activations show association, not causation.** Say so wherever activations appear.
9. **Everything is IST (+05:30).** The event starts 12 Apr 2025, 10:00.

**Writes never overwrite.** Changing a stage or qualification INSERTs a new history row (new `history_id`, `effective_at` = now or a chosen date). Snapshots stay correct.

---

## 5. Data model

**Source tables** (read-mostly): `brands`, `sponsor_contacts`, `sponsor_campaigns`, `sponsor_interactions`, `brand_qualification`, `partner_opportunities`, `opportunity_history`, `sponsor_activations`, `targets`, `event`.

**App tables** (editable):

- **`tasks`**: id, title, description, owner_id, owner_name, related_opportunity_id / brand_id / campaign_id, due_date, status (`todo`/`doing`/`done`), created_by (`user`/`chatbot`), created_at.
- **`payments`**: **SIMULATED, not source data.** Label it that way everywhere in the UI. Seeded deterministically:
  - one invoice per confirmed **cash** opportunity
  - `invoice_amount` = `confirmed_value_inr`; `invoice_date` = confirmation date; `due_date` = invoice_date + 21 days
  - `received_at` = due_date if the deal was confirmed 30+ days before the event, otherwise blank (unpaid before the event)
- **`assumptions`**: key, value, source, note. Seed with:

  | Key | Value | Source |
  |---|---|---|
  | Pre-fest collection rate | 0.70 | GHC experience |
  | Withdrawal rate | 1/25 | dataset |
  | Close rate, newly worked qualified brands | 0.50 | assumption |
  | Cash share | 20/24 | dataset |

---

## 6. Metrics

Each metric is a SQL function that takes `as_of date` and an optional `campaign_id`:

- **Prospects:** distinct brands with a root touch (`outreach_sent`, `introduction_received`, `web_inbound`)
- Replied / positive-reply / meeting-held brands
- **Qualified brands** (latest status = qualified) vs target
- Opportunities by latest stage. **Proposals** = opportunities that *ever* reached `proposal_sent` by as_of
- **Confirmed partnerships** (latest stage = `partner_confirmed`) vs target
- Confirmed value, split cash / in-kind
- Cash collected before the event (`payments.received_at <= event start`); cash invoiced but unpaid
- Stage-to-stage conversion per campaign and channel
- Reply rate by touch number (1st, 2nd, 3rd+ outreach to the same contact)
- **Idle qualified brands:** qualified with no opportunity
- **Stale opportunities:** open stage with no change in 14+ days
- Average and median deal size; days from opportunity creation to confirmation
- Owner workload: open opportunities and open tasks per owner
- Projection: open pipeline value by stage × stage close rate (show the rates used)

### ✅ Expected values as of 20 Apr 2025 (these are your tests)

| Metric | Expected |
|---|---|
| Prospects | 180 |
| Positive-reply brands | 74 |
| Qualified brands | 60 |
| Opportunities | 58 |
| Confirmed partnerships | 24 (target 28) |
| Confirmed value | ₹22.4L (₹20L cash + ₹2.4L in-kind) |
| Idle qualified brands from warm campaigns (SC02, SC04, SC05) | 12 |
| Confirmed from SC01, SC03, SC06 | 0 |

If your SQL doesn't produce these numbers, check deduplication (rule 2) and as-of filtering (rules 3–4) first.

---

## 7. Pages

1. **Overview:** as-of date picker, targets vs actuals, funnel (prospects → conversations → proposals → signed → cash collected), cash collected vs plan.
2. **Campaigns:** one row per campaign with stage counts, conversion, confirmed value, reply rate by touch, and a scale/change/stop flag.
3. **Pipeline:** opportunities with stage, value, owner, days since last change; idle qualified list; change stage (inserts a history row).
4. **Tasks:** create, edit and complete; filter by owner and due date; highlight overdue tasks.
5. **Payments:** simulated invoices and receipts, editable, clearly labelled as simulated.
6. **Chat panel:** on every page.

### Decision flags (from Slide 3)
| Rule | Flag |
|---|---|
| Qualified → proposal within 7 days | ≥80% scale · 50–80% change · <50% escalate |
| Warm intros | target ~2 new warm brands/week; <1/week for 2 weeks → change sourcing |
| Cold outreach | stop follow-ups after touch 2 if positive replies from touch 2+ = 0 after 30 sends |
| Cash | by event − 30 days, ≥70% of signed cash invoiced with due date before event; else push advance-payment offer |
| Stale | open opportunity with no stage change in 14 days → task for its owner |

---

## 8. The chatbot

**The model never does arithmetic or reads raw tables.** It calls tools that run the SQL functions, then explains the results.

Tools: `get_targets`, `get_funnel`, `compare_campaigns`, `get_reply_rates_by_touch`, `list_idle_qualified`, `list_stale_opportunities`, `get_deal_stats` (group by industry / campaign / owner / support_type), `get_cash_position`, `list_tasks`, `get_assumptions`, `describe_schema`, `propose_tasks`.

`propose_tasks` returns **a draft only**. The UI shows it with a **Confirm** button, and only Confirm writes to `tasks`.

System-prompt rules:
- Answer only from tool results; state the as-of date and quote the numbers.
- Separate data from assumptions, and name each assumption and its source.
- If no field supports the question (budgets, demographics, why a brand said no, bank receipts), say the data cannot answer it and what data would.
- Activations are associations, never causation.
- Payments are simulated; say so whenever cash appears.
- Keep conversation history so follow-ups work.

---

## 9. Getting set up

Until the repo is scaffolded, this is the target setup:

1. Install Node 20+ and create a free Supabase project.
2. Copy `.env.example` → `.env.local` and fill in the Supabase URL and keys plus the LLM API key. **Never commit keys.**
3. Run the SQL migrations (tables, views, metric functions) in Supabase.
4. Run the seed script against `/data/Sponsor Dataset.xlsx`.
5. Run the tests: the metric functions must match the expected values in §6.
6. `npm run dev`.

If you're the one scaffolding, update this section with the real commands.

---

## 10. Milestones (build in this order)

1. **Seed + SQL functions + tests** against expected values ← start here
2. Overview and Campaigns pages
3. Pipeline edits (history inserts), Tasks, Payments
4. Chatbot with tools and confirm flow
5. Deploy, record the demo, write the README (assumptions, calculations, data rules, tools used, limitations)

### Demo script (what we'll record)
1. "Why are we behind on partnerships?" → 24 vs 28; cold campaigns 0 confirmed; 12 idle warm qualified brands.
2. "What should we do this week?" → proposals to idle brands, with owners.
3. Bot proposes tasks → confirm → they appear on the Tasks page.
4. Move one opportunity to `partner_confirmed` → Overview updates.
5. "How much of that is cash in hand?" → answers from payments, flagged as simulated.
6. "Which sponsor has the biggest marketing budget?" → the data can't answer this; the bot explains why.

---

## 11. Gotchas

- **Event name/year:** CLAUDE.md says *CampusFest 2026*, but the dataset is *CampusFest 2025* with all dates in 2025. Use the dataset's dates for every calculation.
- **File name:** the dataset ships as `Sponsor Dataset.xlsx` (with a space), but CLAUDE.md says `Sponsor_Dataset.xlsx`.
- **Duplicates are real:** 3 duplicate interaction IDs, 2 in opportunity history, 1 in brand qualification. Totals will be off if you skip deduplication.
- **Excel tail rows:** the sheets report 1000 rows, but most are blank. Drop empty rows in the seed.
- **"Proposals"** means *ever* reached `proposal_sent`, not *currently* at `proposal_sent`.

## 12. Where to look
- `CLAUDE.md`: the full build spec. If it disagrees with this guide, CLAUDE.md wins.
- `Sponsor Dataset.xlsx` → **Read me** and **Field guide** sheets.
