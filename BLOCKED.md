# BLOCKED and deferred (finish run, 29 Nov 2026)

Nothing was blocked by a login. Items from the earlier overnight run that are now **done**: the editable handoff-hours assumption (the label follows it), PRD case E23 (custom target), the nine wording-dependent PRD cases (mocked), the "add a new deal" persona task (automated, 11 of 11), and dropping `public._migration_chunks`.

| Item | Why not done | What is in place instead |
|---|---|---|
| Guided tour on production | Run once as allowed. It reported 4 of 23 steps and then produced no output for about 2 hours; stopped. Endpoints answered normally afterwards. Earlier runs this week completed head steps 1-8 and 10 on production and timed out on cold pages | The same test passes 23 of 23 on a local production build (in-memory data, mocked chat, final code); the persona test (11 of 11) covers the same writes on production |
| Post-write target "under 3 s" in every case | Met for task, payment and stage or value writes. A settings write (touches nearly every function) took 6.1 s once, and a warm page took 5.6 s once; Vercel cold starts and the free database still produce occasional outliers; 3 rounds per kind | Measured and reported in README "Speed"; the slowest queries stream in with an "Updating…" placeholder |
| Kanban view on the Pipeline (P1) | Skipped for time | Searchable, sortable table with stage age and next action |
| Money as integer paise | Would touch every money column and function; all amounts are whole rupees and `numeric` is exact | DECISIONS 146 |
| Contrast (WCAG AA) and 390 px layout audit | No audit tool was run | Listed as open in USABILITY.md |
| PRD E15 etc. with a real model | The mocked tests check tools, inputs and reply templates, not a real model's wording; only one live call was allowed | Counted separately on `/proof`, never as live passes |
| GitHub-triggered deploys stopped appearing late in the session | Two pushes created no Vercel deployment (probably the daily deployment limit or a webhook delay) | Deployed with `vercel deploy --prod`; the final deployment is Ready |
