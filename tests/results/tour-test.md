# Guided tour test

Run 2026-11-28T16:50:19.428Z against http://localhost:3459. Welcome card shown: true; chooser opened: true.

**4 of 5 steps pass**; 0 chat steps answered in data-only mode; median step change 16 ms; 4 steps under 1 s.

| Journey | Step | Title | Result | Step change | Chat | Failed checks |
|---|---|---|---|---|---|---|
| head | 7 | The 7-day rate moves only when proposals go out | pass | 10 ms | – |  |
| head | 8 | Confirm a deal: Cedar Learning (O032) | pass | 1366 ms | – |  |
| head | 9 | Cash in hand | pass | 16 ms | ok |  |
| head | 10 | A question the data cannot answer | FAIL | 16 ms | ok | answer matches /(can't/cannot/not (available/in the data/recorded/tracked)/no (field/data))/i |
| head | 11 | The plan matches the deck | pass | 518 ms | – |  |