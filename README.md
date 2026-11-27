# Sponsorship Growth Center

A command center for the CampusFest sponsorship team (RISA Growth APM, Challenge B). It measures the sponsor funnel, shows where deals stall, flags what to scale, change or stop, tracks execution (tasks, simulated payments), and has an AI analyst that answers only from the app's data.

**Live app:** https://sponsorship-growth-center.vercel.app

The data is **CampusFest 2025 (history)**: synthetic records from 15 Jan to 20 Apr 2025, with the event on 12–13 Apr 2025. The default as-of date is **20 Apr 2025**. The 2026 numbers appear only on the **Plan 2026** page.

| Page | What it shows |
|---|---|
| Overview | As-of date picker; targets vs actuals; funnel (prospects → conversations → proposals → signed → cash collected); cash collected vs plan; trend charts; decision flags |
| Campaigns | One row per sponsor campaign: every stage count, conversions, reply rate by touch, follow-ups, value, scale/change/stop flag; channel view; lost-deal pricing; activations (association only) |
| Pipeline | Opportunities with stage, value, owner and days since last change; **change stage** (inserts a history row); idle qualified brands; stale deals; owner workload; projection |
| Tasks | Create, edit and complete tasks; filter by owner, status and due date; overdue highlighted |
| Payments | Simulated invoices and receipts, editable, labelled "simulated, not source data" |
| Plan 2026 | The 2026 cash-before-fest model, computed live from the editable assumptions table |
| Chat (every page) | Gemini analyst with function calling over the SQL functions; drafts tasks that only Confirm writes |

---

## Setup

Requires Node 20+ (tested on Node 22), and optionally Python 3 with pandas and openpyxl for the cross-check tests.

```bash
npm install
```

### Option A: run locally with no database (fastest)
The app can run the same SQL in an in-memory Postgres (PGlite) seeded from `data/Sponsor_Dataset.xlsx`. It needs no Supabase account; edits last until the server restarts.

```bash
npm run build
# PowerShell:  $env:DATA_BACKEND="pglite"; npm start
# bash:        DATA_BACKEND=pglite npm start
```
The chat panel also needs `GEMINI_API_KEY` in `.env.local`.

### Option B: Supabase (what the live app uses)
1. Create `.env.local`:
   ```
   NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_...
   SUPABASE_SERVICE_ROLE_KEY=sb_secret_...      # server only
   GEMINI_API_KEY=...                           # Google AI Studio key
   ```
2. Create the schema: `npm run setup-sql` writes `sql/supabase_setup.sql`. Paste it into **Supabase Dashboard → SQL Editor** and run it. It creates the tables, every function, RLS and grants, and is safe to re-run.
3. Load the data: `npm run seed:rest`. This reads the xlsx, deduplicates it, upserts through the API, then seeds assumptions and simulated payments. It prints a check: 180 / 74 / 60 / 58 / 24 / Rs 22,40,000.
   (If you have a Postgres connection string, `SUPABASE_DB_URL=... npm run seed` does both steps in one go.)
4. `npm run dev` (or `npm run build && npm start`).

### Tests
```bash
npm test                                  # 41 tests: SQL functions on a fresh in-memory copy + Python cross-checks
npm run test:remote                       # 7 tests against the live Supabase database
npm run test:chat -- https://sponsorship-growth-center.vercel.app   # chatbot acceptance cases (real Gemini calls)
```

### Demo and reset
```bash
npm run demo -- https://sponsorship-growth-center.vercel.app --reset   # runs the 6 demo steps, checks each, then resets
npm run reset                                                         # remove app edits + tasks, re-seed payments and assumptions
```

### Deploy
The Vercel project is connected to this GitHub repo: **every push to `main` deploys to production**, and other branches and pull requests get preview deployments.
The four env vars (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`) are set in the Vercel project for Production.
For a fresh setup: `vercel link`, `vercel env add <NAME> production` for each, then `vercel git connect` (or `vercel deploy --prod` for a one-off deploy).

---

## Data rules applied

| Rule | How |
|---|---|
| All 12 sheets imported with original column names | `sql/01_schema.sql`, `scripts/lib/dataset.mjs`. History tables get two extra columns, `recorded_by` and `recorded_at`, to mark app edits |
| Join on IDs only | Every join uses `brand_id`, `contact_id`, `sponsor_campaign_id`, `opportunity_id`, `owner_id` |
| Blank rows dropped | Any row whose stable ID is empty (every sheet has trailing blank rows) |
| Duplicates removed on stable ID | 953 → 950 interactions, 434 → 433 qualification rows, 230 → 228 opportunity history rows. A repeated ID with a different payload fails the load |
| History = full-state versions | State as of D is the latest version with `effective_at` ≤ D 23:59:59 IST (`qualification_asof`, `opportunities_asof`). History rows are never summed |
| No time travel | Interactions count only if `occurred_at` ≤ D; tested by comparing earlier dates before and after edits |
| Versioned targets | Latest `targets` row with `effective_at` ≤ D: 40 / 20 until 14 Mar 2025, 55 / 28 from 15 Mar 2025 |
| Populations kept apart | Attempts, contacts, brands, qualified brands, opportunities and confirmed partnerships each have their own count; each funnel step is labelled with its population |
| Reported value ≠ cash | `confirmed_value_inr` is shown as "reported, not cash"; in-kind never counts toward cash |
| Activations = association | Stated on every activation view and in the chatbot's rules |
| IST everywhere | Timestamps stored as `timestamptz` with +05:30; as-of cutoffs and dates are computed in IST |
| Edits never overwrite | Stage and qualification changes **insert** a new history row (`OHX…` / `BQX…`), effective at the end of the selected as-of day. Back-dated inserts are rejected |
| Owners come from the data | `list_owners()` unions owners from brands, campaigns and opportunity history (T01 Riya Kapoor, T02 Kabir Shah, T03 Meera Iyer, T05 Nisha Rao) |

## Metric definitions

Every metric is a SQL function that takes `as_of` (end of that day, IST): `sql/02_metrics.sql` and `sql/03_app.sql`. The UI and the chatbot both call these functions; React only formats numbers.

| Metric | Function | Definition |
|---|---|---|
| Prospects | `get_funnel` | Distinct brands with a root touch: `outreach_sent`, `introduction_received` or `web_inbound` |
| Replied / positive / meeting brands | `get_funnel` | Distinct brands with a `replied` event / an outcome of `positive` / a `meeting_held` event |
| Qualified brands | `get_funnel`, `get_targets` | Brands whose latest qualification is `qualified`, compared with the target in force |
| Opportunities by stage | `opportunities_asof` | Latest stage per opportunity |
| Proposals | `get_funnel` | Opportunities that **ever** reached `proposal_sent` by the date |
| Confirmed partnerships | `get_funnel`, `get_targets` | Latest stage `partner_confirmed`, compared with the target |
| Confirmed value | `get_funnel` | Sum of `confirmed_value_inr` on confirmed deals, split cash / in-kind |
| Cash collected before event | `get_cash_position` | Simulated payments with `received_at` ≤ event start (12 Apr 2025 10:00 IST); also invoiced, unpaid, overdue, and collected vs plan (signed cash × pre-fest collection rate 0.70) |
| Conversion rates | `get_funnel`, `compare_campaigns` | Prospect→positive, positive→qualified, share of qualified brands with an opportunity, opportunity→proposal, proposal→confirmed, prospect→confirmed; by campaign, channel and warm/cold |
| Reply rate by touch | `get_reply_rates_by_touch` | Sends numbered per contact (1st, 2nd, 3rd+ `outreach_sent`); replies linked by `origin_interaction_id` |
| Follow-ups | `get_follow_up_summary` | Touch 2 and later: 166 sends, 6 replies, 0 positive |
| Idle qualified brands | `list_idle_qualified` | Qualified, and no opportunity for the brand by the date: 18, of which 12 are warm |
| Stale opportunities | `list_stale_opportunities` | Open stage with no change for 14+ days |
| Deal size and speed | `get_deal_stats` | Count, total, average and median confirmed value; average and median days from creation to first confirmation; grouped by industry, campaign, owner, support type or kind |
| Owner workload | `get_owner_workload` | Open opportunities, open pipeline, stale deals, idle brands owned, open and overdue tasks |
| Projection | `get_projection` | Open proposed value by stage × historical close rate for that stage and source (warm/cold), using closed deals; rates and basis shown |
| Lost-deal pricing | `get_lost_deal_pricing` | First vs peak ask in each lost deal: 6 of 7 went from Rs 1,25,000 to Rs 1,35,000 |
| Decision flags | `get_decision_flags`, `compare_campaigns` | Slide-3 thresholds (below) |
| Targets over time | `get_target_trend` | Weekly as-of snapshots of targets vs actuals |

**Warm vs cold** is derived from the campaign channel: `introduction` and `web_inbound` are warm (SC02, SC04, SC05); `email` and `linkedin` are cold (SC01, SC03, SC06).

### Decision flags (slide 3)
| Bet | Rule | As of 20 Apr 2025 |
|---|---|---|
| Upfront terms | Share of signed cash invoiced with a due date before the fest, at T−30: ≥85% scale, 70–85% change, <70% push the advance-payment offer | 94% → scale (simulated payments) |
| 7-day proposals | Qualified brands with a proposal within 7 days: ≥80% scale, 50–80% change, <50% escalate | 1 of 60; median 10 days; 18 never got one → escalate |
| Warm intros | New warm brands per week: ≥2 for 2 weeks scale, 1–2 change, <1 for 2 weeks stop / change sourcing | 0 and 0 → stop |
| Cold follow-ups | Stop after touch 2 if 0 positive after 30 follow-up sends | SC01 126 sends → stop; SC03 18 and SC06 22 → watch |
| Stale deals | Any open deal with no stage change for 14 days becomes a task for its owner | 26 stale; one click drafts the tasks |
| Bundles, CSR | 2026 bets | No data in 2025; shown as "no data" |

### Expected values (all verified by tests)
As of 20 Apr 2025: 180 prospects · 74 positive-reply brands · 60 qualified (target 55) · 58 opportunities · 46 proposals · **24 confirmed vs 28** · Rs 22.4L confirmed (Rs 20L cash, Rs 2.4L in-kind) · 18 idle qualified brands, 12 from SC02/SC04/SC05 · 0 confirmed from SC01, SC03, SC06 · 166 follow-up touches with 0 positive replies · 6 of 7 lost deals had the ask raised from Rs 1,25,000 to Rs 1,35,000 · Food and beverage average deal Rs 91,667 (6 deals, Rs 5.5L).

---

## The 2026 model

`plan_2026()` is a line-for-line SQL port of `run()` in `sponsor_model_2026.py`. It reads the `assumptions` table, so editing an assumption on the Plan page recalculates the plan.

```
qualified     = warm_brands × qualified_rate
opportunities = qualified × q_to_opp                     (2025 rate for the 2025 estimate, plan rate otherwise)
existing      = min(opportunities, 25) × close_rate_existing
new           = (max(opportunities − 25, 0) × close_rate_new + extra CSR deals) × (1 − withdrawal_rate)
deals         = existing + new                            (withdrawal applies to NEW deals only)
collected     = deals × cash_share × (avg_cash_deal + upsell_share × upsell_amount) × pre-fest collection rate
```

| Assumption | Value | Source |
|---|---|---|
| Warm brands worked, base | 44 | dataset |
| Warm brands worked, stretch | 59 | assumption |
| Warm brand → qualified | 36/44 | dataset |
| Qualified → opportunity, 2025 | 25/36 | dataset |
| Qualified → opportunity, plan | 0.90 | assumption |
| Opportunities worked the 2025 way | 25 | dataset |
| Close rate, existing opportunities | 24/25 | dataset |
| Close rate, newly worked qualified brands | 0.50 | assumption |
| Withdrawal rate (new deals only) | 1/25 | dataset |
| Cash share of deals | 20/24 | dataset |
| Average cash deal | Rs 1,00,000 | dataset |
| Activation bundle: share of deals / add-on (stretch) | 25% / Rs 50,000 | assumption (2025 activated deals were larger, an association only) |
| Extra CSR / HR deals (stretch) | 3 | assumption |
| Collected before the fest, base | 0.70 | GHC experience |
| Collected before the fest, stretch | 0.85 | assumption |

**Result (Rs lakh collected before the fest):** 2025 estimate **14.0** → base **16.1** → +warm-intro engine 19.2 → +CSR 20.8 → +bundles 23.5 → stretch **28.5**. With a 0.30 close rate for new brands, the base is 15.2. The tests check every line against the Python script's output.

---

## Chatbot design

- **Model:** Gemini (`gemini-3.8-flash`, the newest Flash in the API model list) through Google AI Studio, with function calling. On the free tier each model allows only 20 requests a day, and models are sometimes overloaded. So the app falls back through other Flash and Flash-Lite models (`GEMINI_FALLBACK_MODELS`), and every reply says which model answered. Code: `lib/server/chat.ts`, endpoint `POST /api/chat`.
- **No arithmetic or raw tables in the prompt.** The model sees only tool results. Each tool runs one of the SQL functions above: `get_targets`, `get_funnel`, `compare_campaigns`, `get_reply_rates_by_touch`, `list_idle_qualified`, `list_stale_opportunities`, `get_deal_stats`, `get_cash_position`, `list_tasks`, `get_assumptions`, `describe_schema`, `propose_tasks`, plus `get_owner_workload`, `get_decision_flags`, `get_lost_deal_pricing`, `list_opportunities`, `list_activations`, `get_plan_2026`.
- **System-prompt rules:** answer only from tool results; state the as-of date and quote the numbers; separate data from assumptions and name each assumption's source; if no field supports the question (budgets, demographics, reasons for a no, bank receipts), call `describe_schema` and say the data cannot answer and what data would; activations are associations; payments are simulated; tasks can only be drafted.
- **Draft, then confirm.** `propose_tasks` validates owners against the data and returns `DRAFT_NOT_SAVED`. The chat panel shows the draft with **Confirm** / **Discard**; only Confirm calls `create_tasks` (created_by = chatbot). The next message tells the model the tasks were saved.
- **Memory:** the full Gemini conversation (including tool calls) is kept by the client and sent back each turn, so follow-ups like "which owners should take those brands?" work. It is stored in session storage for the browser tab.
- **Transparency:** every answer lists the tool calls that produced its numbers.

## Tests and results

| Suite | Command | Result |
|---|---|---|
| SQL metrics on a fresh copy (dedupe, all expected values, as-of isolation, edits, plan, owners, tasks) | `npm test` | **41 / 41 pass**, including 5 cross-checks against `sponsor_analysis.py` and `sponsor_model_2026.py` |
| Live Supabase (expected values + edit-and-revert) | `npm run test:remote` | **7 / 7 pass** |
| Chatbot acceptance (a–e) against the live URL | `npm run test:chat -- <url>` | **15 / 15 checks pass**: (a) 24 vs 28 and 12 idle warm brands; (b) follow-up names Kabir Shah and Nisha Rao from context; (c) 12 drafted tasks, 0 written before Confirm; (d) Beardo's budget: data cannot answer; (e) Food and beverage Rs 91,667 |
| Demo workflow against the live URL | `npm run demo -- <url> --reset` | **All 6 steps pass**: 24 vs 28 with cold 0 confirmed and 12 idle warm brands; this week's plan with owners; 18 tasks drafted, then 18 written on Confirm; Overview 24 → 25 after a stage change; cash in hand Rs 11,80,000 flagged as simulated; budget question answered "data cannot answer" |

Edit tests prove that confirming an opportunity moves the 20 Apr numbers (24 → 25 partnerships, Rs 22.4L → more), that 11 Apr is byte-for-byte unchanged, that the dataset's 228 history rows are untouched, and that a cash confirmation creates an unpaid simulated invoice.

## Simulated payments rule
The dataset has no payments. `seed_payments()` creates **one invoice per confirmed cash opportunity**:
invoice amount = `confirmed_value_inr`; invoice date = first confirmation date (IST); due date = invoice date + 21 days.
The invoice is marked **received in full on the due date** only if the deal was confirmed **30+ days before the event start** (≤ 13 Mar 2025 10:00 IST); otherwise it stays unpaid before the event. In-kind deals get no invoice. A deal confirmed in the app gets an unpaid invoice automatically. Result: 20 invoices, Rs 20,00,000 invoiced, Rs 11,80,000 received before the event (84% of the Rs 14,00,000 plan).

## Tools used
- **Claude Code**: planning, code, SQL, tests and deployment
- **Supabase** (Postgres, RLS, PostgREST RPC): data and every metric function
- **Gemini** (Google AI Studio, function calling): the in-app analyst
- **Vercel**: hosting
- Next.js 15 (App Router, TypeScript), Tailwind CSS 4, PGlite (in-memory Postgres for tests and local runs), ExcelJS

## Known limitations
- **Payments are simulated.** They come from a deterministic rule, not bank data, and every cash figure is labelled that way.
- **The data is synthetic** (RISA sponsor dataset, CampusFest 2025). Brands, contacts and outreach are fictional.
- **Activations show association, not causation.** Bigger activated deals do not prove activations cause bigger deals.
- The dataset has no sponsor budgets, demographics, reasons for a lost deal, or bank receipts; the analyst says so when asked.
- **No login.** Anyone with the URL can edit tasks, payments, stages and assumptions. Data access is server-side only (RLS blocks the browser keys), but the app itself is open.
- History edits are append-only and can't be back-dated before an entity's latest version.
- **The chatbot depends on Gemini.** On the free tier (20 requests per day per model, 2–4 per question) the app can fall back to Flash-Lite models or run out of quota. A paid key removes this.

More judgment calls are in [DECISIONS.md](DECISIONS.md).
