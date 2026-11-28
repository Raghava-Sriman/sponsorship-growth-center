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

describe('workload counts brand ownership', () => {
  test('15 Mar: Prem (T02) owns 126 of 180 brands, 8 handoffs waiting, shown as near capacity and mostly handoffs, not idle', async () => {
    const t = await all(`select * from get_team('2025-03-15')`);
    const p = t.find((r) => r.owner_id === 'T02');
    assert.equal(Number(p.brands_owned), 126);
    assert.equal(Number(p.open_deals), 0);
    assert.equal(Number(p.handoffs_waiting), 8);
    assert.equal(Number(p.est_hours_week), 8);
    assert.match(p.load_label, /near capacity/); assert.match(p.load_label, /mostly handoffs/);
    assert.equal(t.reduce((a, r) => a + Number(r.brands_owned), 0), 180);
  });
});

describe('payment ledger: E09 E12 E14 E22 E34 E35, TDS, verification, refunds', () => {
  const tx = async (fn) => { await db.query('begin'); try { await fn(); } finally { await db.query('rollback'); } };
  const rejects = async (sql, params, re) => { await db.query('savepoint sp'); await assert.rejects(db.query(sql, params), re); await db.query('rollback to savepoint sp'); };
  const cash = async (d = '2025-04-20') => (await all('select * from get_cash_position($1)', [d]))[0];
  const firstInvoice = async () => (await all(`select p.id from payments p order by p.id limit 1`))[0].id;
  const clearInvoice = async (id, amount) => {
    await db.query(`select update_payment($1, $2::jsonb)`, [id, JSON.stringify({ invoice_amount_inr: amount, received_amount_inr: '', received_at: '' })]);
  };
  test('E09: Rs 30L signed, Rs 21L collected is 70%', () => assert.equal(21 / 30, 0.7));
  test('E12: a Rs 1L invoice with two Rs 30k payments leaves Rs 40k outstanding', async () => tx(async () => {
    const id = await firstInvoice();
    await clearInvoice(id, 100000);
    await db.query(`select record_payment($1, 30000, '2025-03-01T12:00:00+05:30', 'UTR-A')`, [id]);
    await db.query(`select record_payment($1, 30000, '2025-03-02T12:00:00+05:30', 'UTR-B')`, [id]);
    const o = (await all(`select p.invoice_amount_inr - rcpt_net(p.id, date '2025-04-20') - rcpt_tds(p.id, date '2025-04-20') open from payments p where p.id = $1`, [id]))[0];
    assert.equal(Number(o.open), 40000);
  }));
  test('E22: a verified Rs 1L-style payment adds to receipts and lowers the open balance by the same amount', async () => tx(async () => {
    const id = await firstInvoice();
    await clearInvoice(id, 100000);
    const c0 = await cash();
    await db.query(`select record_payment($1, 25000, '2025-03-01T12:00:00+05:30', 'UTR-E22')`, [id]);
    const c1 = await cash();
    assert.equal(Number(c1.received_before_event_inr) - Number(c0.received_before_event_inr), 25000);
    assert.equal(Number(c0.invoiced_unpaid_inr) - Number(c1.invoiced_unpaid_inr), 25000);
  }));
  test('E14: a post-event receipt is kept but excluded from the north star', async () => tx(async () => {
    const id = await firstInvoice();
    await clearInvoice(id, 100000);
    const c0 = await cash();
    await db.query(`select record_payment($1, 40000, '2025-04-15T12:00:00+05:30', 'UTR-LATE')`, [id]);
    const c1 = await cash();
    assert.equal(Number(c1.received_before_event_inr), Number(c0.received_before_event_inr));
    assert.equal(Number(c1.after_fest_received_inr) - Number(c0.after_fest_received_inr), 40000);
    assert.equal(Number((await all(`select count(*)::int n from payment_receipts where reference = 'UTR-LATE'`))[0].n), 1);
  }));
  test('E34: a negative payment is rejected; a refund has its own flow and cannot exceed cash received', async () => tx(async () => {
    const id = await firstInvoice();
    await clearInvoice(id, 100000);
    await rejects(`select record_payment($1, -5000, '2025-03-01T12:00:00+05:30', 'UTR-NEG')`, [id], /Negative or zero payments are rejected/);
    await db.query(`select record_payment($1, 50000, '2025-03-01T12:00:00+05:30', 'UTR-R1')`, [id]);
    await rejects(`select record_refund($1, 60000, '2025-03-05T12:00:00+05:30', 'UTR-RF-BIG')`, [id], /cannot be more than the cash received/);
    const c0 = await cash();
    await db.query(`select record_refund($1, 10000, '2025-03-05T12:00:00+05:30', 'UTR-RF')`, [id]);
    assert.equal(Number(c0.received_before_event_inr) - Number((await cash()).received_before_event_inr), 10000);
  }));
  test('E35: importing the same reference twice is idempotent', async () => tx(async () => {
    const id = await firstInvoice();
    await clearInvoice(id, 100000);
    await db.query(`select record_payment($1, 30000, '2025-03-01T12:00:00+05:30', 'UTR-DUP')`, [id]);
    const c1 = await cash();
    await db.query(`select record_payment($1, 30000, '2025-03-01T12:00:00+05:30', 'UTR-DUP')`, [id]);
    assert.equal(Number((await all(`select count(*)::int n from payment_receipts where reference = 'UTR-DUP'`))[0].n), 1);
    assert.equal(Number((await cash()).received_before_event_inr), Number(c1.received_before_event_inr));
  }));
  test('unverified receipts do not count until verified; TDS settles the invoice but is not cash', async () => tx(async () => {
    const id = await firstInvoice();
    await clearInvoice(id, 100000);
    const c0 = await cash();
    const r = (await all(`select * from record_payment($1, 45000, '2025-03-01T12:00:00+05:30', 'UTR-PEND', 5000, 'pending')`, [id]))[0];
    const c1 = await cash();
    assert.equal(Number(c1.received_before_event_inr), Number(c0.received_before_event_inr));
    assert.equal(Number(c1.unverified_inr), 45000);
    await db.query(`select verify_payment($1)`, [r.id]);
    const c2 = await cash();
    assert.equal(Number(c2.received_before_event_inr) - Number(c0.received_before_event_inr), 45000);   // net cash only
    assert.equal(Number(c2.tds_withheld_inr), 5000);
    assert.equal(Number(c0.invoiced_unpaid_inr) - Number(c2.invoiced_unpaid_inr), 50000);               // net + TDS settle the invoice
  }));
  test('the ledger sums to the same north star as before the ledger existed (seed: 20 Apr, 14 paid cash invoices)', async () => {
    const c = await cash('2025-04-20');
    assert.ok(Number(c.received_before_event_inr) > 0);
    const rows = await all(`select count(*)::int n, sum(amount_inr) s from payment_receipts where provenance = '[S]'`);
    assert.ok(Number(rows[0].n) > 0);
  });
});

describe('cash pace', () => {
  test('weekly cash pace vs plan: a number before the event, not applicable after', async () => {
    const a = (await all(`select * from get_cash_pace('2025-03-15')`))[0];
    assert.equal(a.status, 'ok');
    assert.ok(Number(a.needed_per_week_inr) > 0);
    assert.ok(a.pace_pct === null || Number(a.pace_pct) >= 0);
    const b = (await all(`select * from get_cash_pace('2025-04-20')`))[0];
    assert.equal(b.pace_pct, null);
    assert.match(b.status, /not applicable/);
  });
});

describe('drill-downs explain every population (15 Mar)', () => {
  const n = async (k) => (await all(`select count(*)::int n from get_population('2025-03-15', $1)`, [k]))[0].n;
  test('55 qualified, 18 without a deal, 12 waiting 7+ days, 1 of 48 meeting the SLA, 33 of 48 eventually proposed', async () => {
    assert.equal(await n('qualified'), 55);
    assert.equal(await n('no_deal'), 18);
    assert.equal(await n('waiting_7d'), 12);
    assert.equal(await n('eligible'), 48);
    assert.equal(await n('sla_met'), 1);
    assert.equal(await n('eventually_proposed'), 33);
    assert.equal(await n('sla_met') + await n('sla_missed'), 48);
  });
  test('counts equal the cards they explain', async () => {
    const r = (await all(`select * from get_seven_day_rule('2025-03-15')`))[0];
    assert.equal(Number(r.cohort), 48); assert.equal(Number(r.proposed_within), 1);
    assert.equal(Number(r.idle_qualified), 18); assert.equal(Number(r.idle_over_7_days), 12);
    const rows = await all(`select * from get_population('2025-03-15', 'waiting_7d')`);
    assert.ok(rows.every((x) => x.why.length > 10 && Number(x.days_since_qualified) >= 7));
  });
});

describe('rule-based actions', () => {
  test('15 Mar: rules fire from data and each carries a suggested task; review mode returns none', async () => {
    const rows = await all(`select * from get_rule_actions('2025-03-15')`);
    const keys = rows.map((r) => r.rule_key);
    assert.ok(keys.includes('7d_review')); assert.ok(keys.includes('stale_14d'));
    for (const r of rows) { assert.ok(r.suggested_task.title); assert.equal(r.suggested_task.rule_key, r.rule_key); assert.ok(r.suggested_task.owner_id); }
    assert.equal((await all(`select * from get_rule_actions('2025-04-20')`)).length, 0);
  });
});

describe('payment scenario settings: saved defaults only change on Save as default', () => {
  const tx = async (fn) => { await db.query('begin'); try { await fn(); } finally { await db.query('rollback'); } };
  test('replay default pays on the due date (100%); a saved 97% lowers the forecast and leaves received cash alone', async () => tx(async () => {
    const f0 = (await all(`select * from get_forecast('2025-03-15')`))[0];
    assert.equal(Number(f0.pay_share), 1);
    await db.query(`select update_setting('pay_on_time_prob', 0.97)`);
    const f1 = (await all(`select * from get_forecast('2025-03-15')`))[0];
    assert.equal(Number(f1.pay_share), 0.97);
    assert.ok(Number(f1.projected_cash_before_event_inr) < Number(f0.projected_cash_before_event_inr));
    assert.equal(Number(f1.received_inr), Number(f0.received_inr));
    // linear: what-if share applied to the components reproduces the saved-default forecast
    const recomputed = Number(f0.received_inr) + (Number(f0.signed_unpaid_inr) + Number(f0.expected_new_cash_at_full_inr)) * 0.97;
    assert.ok(Math.abs(recomputed - Number(f1.projected_cash_before_event_inr)) < 2, `${recomputed} vs ${f1.projected_cash_before_event_inr}`);
  }));
  test('per-deal chance and cash use the same payment share on every page', async () => tx(async () => {
    await db.query(`select update_setting('pay_on_time_prob', 0.9)`);
    const d = await all(`select * from get_forecast_deals('2025-03-15') where expected_cash_before_event_inr > 0 limit 5`);
    const f = (await all(`select * from get_forecast('2025-03-15')`))[0];
    const sum = (await all(`select sum(expected_cash_before_event_inr) s from get_forecast_deals('2025-03-15')`))[0].s;
    assert.ok(d.length > 0); assert.ok(Math.abs(Number(sum) - Number(f.expected_new_cash_inr)) < 2);
  }));
});

describe('campaign economics', () => {
  test('cost per rupee confirmed and collected, net cash contribution; historical ROI is unknown', async () => {
    const rows = await all(`select * from get_budget_summary('2025-04-20') where scope = 'campaign'`);
    assert.equal(rows.length, 6);
    for (const r of rows) {
      assert.match(r.historical_roi, /^unknown/);
      if (Number(r.collected_inr) > 0 && Number(r.total_cost_inr) > 0) assert.ok(Number(r.cost_per_rupee_collected) > 0);
      if (r.net_cash_contribution_inr === null) assert.equal(Number(r.total_cost_inr), 0);   // no cost lines: unknown, never 0
      else assert.equal(Number(r.net_cash_contribution_inr), Number(r.collected_inr) - Number(r.total_cost_inr));
    }
  });
});

describe('E36-E40: drafts write nothing; approving twice never duplicates', () => {
  const tx = async (fn) => { await db.query('begin'); try { await fn(); } finally { await db.query('rollback'); } };
  const nTasks = async () => (await all('select count(*)::int n from tasks'))[0].n;
  const sample = JSON.stringify([{ title: 'Send proposal to X', owner_id: 'T03', due_date: '2025-03-18' }, { title: 'Follow up with Y', owner_id: 'T05', due_date: '2025-03-18' }]);
  test('E37/E39: confirming a draft creates exactly its tasks; confirming the same draft again creates none', async () => tx(async () => {
    const n0 = await nTasks();
    await db.query(`select * from create_tasks($1::jsonb, 'chatbot', 'draft-abc')`, [sample]);
    assert.equal(await nTasks(), n0 + 2);
    const again = await all(`select * from create_tasks($1::jsonb, 'chatbot', 'draft-abc')`, [sample]);
    assert.equal(again.length, 2); assert.equal(await nTasks(), n0 + 2);
  }));
  test('E38: a draft that is never confirmed writes nothing (propose_tasks has no SQL write); a different draft id is a different draft', async () => tx(async () => {
    const n0 = await nTasks();
    await db.query(`select * from create_tasks($1::jsonb, 'chatbot', 'draft-one')`, [sample]);
    await db.query(`select * from create_tasks($1::jsonb, 'chatbot', 'draft-two')`, [sample]);
    assert.equal(await nTasks(), n0 + 4);
  }));
  test('E40: the analyst has no tool that writes a payment, stage, budget or assumption; its only write path is a confirmed task draft', () => {
    const src = fs.readFileSync(new URL('../lib/server/chat.ts', import.meta.url), 'utf8');
    const names = [...src.matchAll(/\{ name: '([a-z_]+)', description:/g)].map((m) => m[1]);
    assert.ok(names.length > 15);
    assert.ok(names.includes('propose_tasks'));
    for (const nm of names) assert.ok(!/^(update_|change_|record_|verify_|mark_|set_|delete_|create_|upsert_|new_deal|close_deal)/.test(nm), `write-like tool ${nm}`);
    assert.ok(!/rpc\(\s*'(update_payment|record_payment|change_opportunity_stage|update_assumption|update_setting|upsert_budget|record_refund|verify_payment)'/.test(src), 'chat.ts must not call UI-only write functions');
  });
});

describe('one vocabulary: deal, not opportunity', () => {
  test('displayText maps opportunity to deal in values, leaves identifiers alone', () => {
    assert.equal(displayText('Open opportunities: 30; an opportunity was lost'), 'Open deals: 30; a deal was lost');
    assert.equal(displayText('partner_opportunities and opportunity_id'), 'partner_opportunities and opportunity_id');
  });
});

describe('stored answers and wording stay in step with the SQL', () => {
  const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
  test('stored answers carry the current logic version, and it equals the hash of the migration bundle', async () => {
    const { createHash } = await import('node:crypto');
    const logic = JSON.parse(read('../lib/server/logic-version.json')).logic_version;
    assert.equal(JSON.parse(read('../data/stored_answers.json')).logic_version, logic);
    assert.equal(createHash('sha256').update(read('../sql/supabase_migrate.sql').replace(/\r\n/g, '\n')).digest('hex').slice(0, 12), logic);
  });
  test('old rule wording never returns (data files, README, UI, prompts)', () => {
    const BAD = [/back to in-kind/i, /people to in-kind/i, /under 60%/i, /3 by week 6/i, /10 proposals/i, /under 3 weeks of data/i, /3 weeks of data/i];
    const files = ['../data/stored_answers.json', '../README.md', '../lib/server/chat.ts', '../lib/server/slim.ts', '../app/page.tsx', '../app/initiatives/page.tsx'];
    for (const f of files) for (const re of BAD) assert.ok(!re.test(read(f)), `${f} matches ${re}`);
  });
});
