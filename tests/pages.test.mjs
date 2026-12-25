// The same number must read the same on every page.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { connect, seedDatabase } from '../scripts/lib/db.mjs';
import { metrics, startApp } from './helpers/app.mjs';
import { lakh } from '../lib/format.ts';

describe('one number, one value', () => {
  let db; let app;
  before(async () => {
    db = await connect('local'); await seedDatabase(db);
    app = await startApp();
  }, { timeout: 400_000 });
  after(async () => { app?.stop(); await db?.close(); });

  const one = async (sql) => (await db.query(sql)).rows[0];

  test('rupees round in the app as they do in the database (₹3,15,000 is ₹3.2L everywhere)', async () => {
    assert.equal(lakh(315000), '₹3.2L');
    for (const v of [0, 50000, 145000, 315000, 325000, 1244999, 1245000, 1632325, 2830000]) {
      const { s } = await one(`select to_char(${v} / 100000.0, 'FM990.0') s`);
      assert.equal(lakh(v), `₹${s}L`, String(v));
    }
  });

  test('the database functions agree with each other on every date checked', async () => {
    for (const d of ['2025-02-15', '2025-03-14', '2025-03-15', '2025-04-12', '2025-04-20']) {
      const q = (fn, col) => one(`select ${col} v from ${fn}(date '${d}')`).then((r) => Number(r.v));
      const cash = await q('get_cash_position', 'received_before_event_inr');
      for (const [fn, col] of [['get_cash_plan', 'received_inr'], ['get_forecast', 'received_inr'], ['get_cash_pace', 'received_before_event_inr'], ['get_cash_target', 'received_before_event_inr']]) {
        assert.equal(await q(fn, col), cash, `${fn} cash on ${d}`);
      }
      const signed = await q('get_targets', 'partnerships_actual');
      for (const [fn, col] of [['get_funnel', 'confirmed'], ['get_pace', 'confirmed'], ['get_forecast', 'confirmed']]) assert.equal(await q(fn, col), signed, `${fn} deals on ${d}`);
      assert.equal(await q('get_funnel', 'qualified_brands'), await q('get_targets', 'qualified_actual'), `qualified on ${d}`);
    }
  });

  test('pages show the same value for the same metric and date', async () => {
    const seen = new Map();
    const pagesWith = new Map();
    for (const path of ['/dashboard', '/', '/brief', '/payments', '/results?asof=2025-04-20', '/dashboard?asof=2025-04-20', '/payments?asof=2025-04-20']) {
      const res = await fetch(app.base + path);
      assert.equal(res.status, 200, path);
      const found = metrics(await res.text());
      assert.ok(found.length > 0, `${path} shows no tagged metric`);
      for (const m of found) {
        const key = `${m.id} on ${m.date}`;
        const prior = seen.get(key);
        if (prior) assert.equal(m.value, prior.value, `${key}: ${prior.path} says ${prior.value}, ${path} says ${m.value}`);
        else seen.set(key, { value: m.value, path });
        (pagesWith.get(key) ?? pagesWith.set(key, new Set()).get(key)).add(path);
      }
    }
    for (const id of ['cash_received', 'deals_signed']) assert.ok(pagesWith.get(`${id} on 2025-03-15`).size >= 2, `${id} was only checked on one page`);
    assert.equal(seen.get('cash_received on 2025-03-15').value, '₹3.2L');
  }, { timeout: 400_000 });

  test('two visitors cannot see or change each other\'s edits', async () => {
    const visitor = () => {
      const jar = new Map();
      return async (path, body) => {
        const res = await fetch(app.base + path, {
          method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
          headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), 'content-type': 'application/json' },
        });
        for (const c of res.headers.getSetCookie()) {
          const [k, v] = c.split(';')[0].split('=');
          if (v) jar.set(k, v); else jar.delete(k);
        }
        return { status: res.status, text: await res.text() };
      };
    };
    const deals = (page) => metrics(page.text).find((m) => m.id === 'deals_signed').value;
    const titles = async (who) => JSON.parse((await who('/api/tasks')).text).rows.map((t) => t.title);
    const a = visitor(); const b = visitor();
    const start = deals(await b('/dashboard'));
    const act = async (who, action, args) => { const r = await who('/api/actions', { action, args, asOf: '2025-03-15' }); assert.equal(r.status, 200, r.text); };
    await act(a, 'change_stage', { opportunity_id: 'O032', stage: 'partner_confirmed', effective_at: '2025-03-15T23:00:00+05:30' });
    await act(a, 'create_tasks', { tasks: [{ title: 'Only A', owner_id: 'T03', due_date: '2025-03-20' }] });
    await act(a, 'update_assumption', { key: 'close_rate_new', value: 0.4 });
    assert.equal(Number(deals(await a('/dashboard'))), Number(start) + 1, 'A sees the new deal');
    assert.equal(deals(await b('/dashboard')), start, 'B does not');
    assert.deepEqual(await titles(a), ['Only A']);
    assert.deepEqual(await titles(b), []);
    await act(b, 'create_tasks', { tasks: [{ title: 'Only B' }] });
    assert.deepEqual(await titles(a), ['Only A']);
    assert.deepEqual(await titles(b), ['Only B']);
    await act(a, 'reset_demo', { confirm: 'RESET' });
    assert.equal(deals(await a('/dashboard')), start, 'A is back to the start');
    assert.deepEqual(await titles(a), []);
    assert.deepEqual(await titles(b), ['Only B'], 'B keeps their work');
    assert.equal(deals(await visitor()('/dashboard')), start, 'a new visitor sees the untouched data');
  }, { timeout: 400_000 });

  test('the tour: sending the proposals it offers raises the forecast by the amount it quoted', async () => {
    const jar = new Map();
    const get = async (path, body) => {
      const res = await fetch(app.base + path, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
        headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), 'content-type': 'application/json' } });
      for (const c of res.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); jar.set(k, v); }
      assert.equal(res.status, 200, path);
      return res.json();
    };
    const before_ = await get('/api/tour?asof=2025-03-15');
    assert.ok(before_.idle.length > 0 && before_.idle_value > 0);
    for (const b of before_.idle) await get('/api/actions', { action: 'open_opportunity', asOf: '2025-03-15', args: { brand_id: b.brand_id, owner_id: b.owner_id, effective_at: '2025-03-15T23:00:00+05:30' } });
    const after_ = await get('/api/tour?asof=2025-03-15');
    assert.equal(after_.idle.length, 0);
    assert.ok(Math.abs(after_.forecast_cash - before_.forecast_cash - before_.idle_value) <= 2);
  }, { timeout: 400_000 });

  test('Copilot buttons answer from the data, list their records and save nothing', async () => {
    const post = async (body) => { const r = await fetch(`${app.base}/api/copilot`, { method: 'POST', body: JSON.stringify({ asOf: '2025-03-15', ...body }) }); return { status: r.status, ...(await r.json()) }; };
    const o = await (await fetch(`${app.base}/api/copilot?asof=2025-03-15`)).json();
    assert.ok(o.flags.length > 0 && o.brands.length > 0);
    const tasksBefore = (await (await fetch(`${app.base}/api/tasks`)).json()).count;
    for (const body of [{ action: 'explain_flag', key: o.flags[0].key }, { action: 'follow_up', brand: o.brands[0].id }, { action: 'what_if', delay: 7 }]) {
      const a = await post(body);
      assert.equal(a.status, 200, a.error);
      assert.ok(a.title && a.lines.length && Array.isArray(a.records) && a.source.length, body.action);
    }
    assert.equal((await post({ action: 'follow_up', brand: o.brands[0].id })).records[0].id, o.brands[0].id);
    assert.equal((await (await fetch(`${app.base}/api/tasks`)).json()).count, tasksBefore);
    assert.equal((await post({ action: 'delete_everything' })).status, 400);
  }, { timeout: 400_000 });

  test('every page renders for an early, the default and an after-event date, without an error box', async () => {
    const fs = await import('node:fs');
    const routes = ['/', ...fs.readdirSync('app/(app)', { withFileTypes: true }).filter((d) => d.isDirectory() && fs.existsSync(`app/(app)/${d.name}/page.tsx`)).map((d) => `/${d.name}`)];
    assert.ok(routes.length >= 20, routes.join(' '));
    for (const date of ['2025-02-03', '2025-03-15', '2025-04-20']) {
      for (const route of routes) {
        const res = await fetch(`${app.base}${route}?asof=${date}`);
        const html = await res.text();
        assert.equal(res.status, 200, `${route} ${date}`);
        assert.ok(!html.includes('Could not load'), `${route} ${date} shows an error`);
      }
    }
  }, { timeout: 500_000 });
});
