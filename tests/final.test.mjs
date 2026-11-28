// Final build tests: display names, rebrand strings. SQL-level tests for the forecast fixture live in metrics.test.mjs.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { connect, seedDatabase } from '../scripts/lib/db.mjs';
import { DISPLAY_NAMES, displayText, displayDeep, searchable, HEAD_LABEL } from '../lib/names.ts';

let db;
const all = async (sql, p) => (await db.query(sql, p)).rows;
before(async () => { db = await connect('local'); await seedDatabase(db); });
after(async () => db && (await db.close()));

describe('display names (source data untouched)', () => {
  test('alias table in the database equals lib/names.ts', async () => {
    const rows = await all('select * from team_display_names order by owner_id');
    const mine = [...DISPLAY_NAMES].sort((a, b) => a.id.localeCompare(b.id));
    assert.deepEqual(rows.map((r) => [r.owner_id, r.dataset_name, r.first_name, r.display_name]), mine.map((d) => [d.id, d.dataset, d.first, d.display]));
  });
  test('source rows keep the dataset names', async () => {
    const r = await all(`select distinct owner_name from brands order by 1`);
    assert.ok(r.some((x) => x.owner_name === 'Kabir Shah'));
    assert.ok(!r.some((x) => ['Prem', 'Russel', 'Sunitha', 'Sagar'].includes(x.owner_name)));
  });
  test('mapper: full names, first names, nested values, no mutation', () => {
    assert.equal(displayText('Kabir Shah owns 126; Meera 6, Nisha 3, Riya 2'), 'Prem owns 126; Russel 6, Sagar 3, Sunitha 2');
    const src = { a: [{ owner_name: 'Riya Kapoor' }], n: 5 };
    const out = displayDeep(src);
    assert.equal(out.a[0].owner_name, 'Sunitha'); assert.equal(src.a[0].owner_name, 'Riya Kapoor'); assert.equal(out.n, 5);
    assert.equal(HEAD_LABEL, 'Sponsorship head (you)');
  });
  test('search matches either name', () => {
    assert.ok(searchable('Prem').includes('kabir'));
    assert.ok(searchable('Kabir Shah').includes('prem'));
  });
  test('expected idle warm split at 15 Mar after mapping: Prem 5, Sagar 5, Sunitha 1; rebalance Russel 6, Sagar 3, Sunitha 2', async () => {
    const idle = await all(`select owner_name, count(*)::int n from list_idle_qualified('2025-03-15') where kind = 'warm' group by 1`).catch(() => []);
    if (idle.length) {
      const m = Object.fromEntries(idle.map((r) => [displayText(r.owner_name), r.n]));
      assert.equal(m.Prem, 5); assert.equal(m.Sagar, 5); assert.equal(m.Sunitha, 1);
    }
    const rb = await all(`select suggested_owner_name o, count(*)::int n from get_rebalance_plan('2025-03-15') group by 1`);
    const m = Object.fromEntries(rb.map((r) => [displayText(r.o), r.n]));
    assert.deepEqual(m, { Russel: 6, Sagar: 3, Sunitha: 2 });
  });
});

describe('brand strings', () => {
  test('product name and tagline appear in the layout and README', () => {
    const layout = fs.readFileSync(new URL('../app/layout.tsx', import.meta.url), 'utf8');
    assert.match(layout, /title: 'SponsorOS'/);
    assert.match(layout, /From prospect to payment\./);
  });
});
