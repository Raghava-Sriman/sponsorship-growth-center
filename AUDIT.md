# AUDIT: realism and evidence (29 Nov 2026)

Segment: student sponsorship team (head plus about 10 organisers at 10 h a week), consumer brands for 18-24 year olds (consumer products, food and beverage, mobility, education, media, personal care), deals Rs 35k-2.5L, tiers 60k / 95k / 1.5L / 2.5L, add-ons Rs 50k, payment terms 14-21 days, audience 2,050 verified students, replay Jan-Apr 2025, plan of 12 weeks in Bengaluru, INR in Indian format.

## A. Realism audit

Scanned: seeded and simulated tables (payments, costs, deliverables, tasks, assumptions), the tour, the Copilot prompts and stored answers, outreach drafts, placeholders, help text, README.

| Location | Problem | Fix | Status |
|---|---|---|---|
| `README.md` (benchmarks table, "B2B win rate") | A B2B sales benchmark sits next to a consumer-brand, student-fest segment | Kept only as an external reference, labelled as a different segment (B2B), never used in a calculation | done |
| Seeded deals (`partner_opportunities`) | Checked: proposed values Rs 25,000 to Rs 2,00,000; industries are the six consumer segments; no bank, insurance, software or enterprise names | None needed | ok |
| Audience | Checked: 2,050 unique verified visitors from the attendee dataset | None needed | ok |
| PRD illustrative figures (Rs 18.4L received, Rs 25.85L forecast) | Searched app, components, SQL, stored answers, README | None present. The PRD fixture runs only as a unit test (`forecast_cash_formula`), never in demo data | ok |
| Persona names in `STATUS.md` handoff (Sagar as head) | Conflicts with the brief (Sagar is Nisha Rao, an account owner; the head is "Sponsorship head (you)") | Tour, check-pages labels, tests and docs use the display names; STATUS corrected | done |
| UI vocabulary | "opportunity" used in headings, tooltips and Copilot text | One vocabulary: "deal" everywhere in the UI and in everything the server returns (`displayText`); "opportunity" only in this glossary entry and in code identifiers | done |
| Team labels | Dataset names (Kabir Shah, Meera Iyer, Riya Kapoor, Nisha Rao) shown to users | Display names Prem, Russel, Sunitha, Sagar; tooltip shows the dataset name; source rows untouched | done |
| Payment default | "97% vs 85% on-time" confusion between the rule band and the planning assumption | Rule band (payment terms) is 85% / 70% from deck slide 3. 97% on time is only the default of the payment scenario [A] for the 2026 what-if. The 2025 replay default stays "paid on the due date" | done |
| Example brands | New example brands must be fictional Indian consumer brands labelled [S] | The app has no pre-filled example brands (placeholders are empty). The tour's new deal uses an existing idle brand from the dataset | ok |
| Team size | Non-student team members | The team is "10 people, 10 h a week" [A]; roles are head, account owners, brand owner, contracts and finance coordinator. No salaried personas | ok |
| Dates and currency | Wrong dates or non-INR | Dates render as "15 Mar 2025" (IST), money in Indian format (`inr`, `lakh`) | ok |

## B. Evidence audit

- Every figure carries a tag [D] dataset, [A] assumption, [S] simulated, [G] GHC experience. The About page section "How the numbers are made" (`/about#numbers`) defines each tag and metric; the north star card tooltip points to it.
- Cross-page consistency is tested in `tests/final.test.mjs` and `tests/metrics.test.mjs` ("findings sweep", "edits update analytics everywhere") at 1 Mar, 15 Mar, 12 Apr 10:00 (`get_cutoff_snapshot`) and 20 Apr.
- Reference values checked by tests: 15 Mar = 17 of 28 confirmed, 55 qualified, 18 idle (11 warm), 30 open, cold 1 confirmed (Rs 80,000); event start = 24 confirmed, Rs 22.4L; plan 14.0 / 6.2 / 16.4 / 28.3; audience 2,050; 180 distinct brands.
- Known gap: money is held as exact decimal rupees (`numeric`), not integer paise. Every amount in the dataset and the app is a whole rupee, so there is no rounding risk; logged in DECISIONS.
