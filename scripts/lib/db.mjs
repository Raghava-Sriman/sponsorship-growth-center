// One tiny interface over two Postgres back ends:
//   local  -> in-memory PGlite (Postgres compiled to WASM), used by the offline test suite
//   remote -> Supabase Postgres via SUPABASE_DB_URL
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readDataset, readAttendee } from './dataset.mjs';

// Project root: next to this file when run with node; the working directory when bundled (e.g. on Vercel).
function findRoot() {
  const candidates = [];
  try { candidates.push(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')); } catch { /* bundled */ }
  candidates.push(process.cwd());
  return candidates.find((c) => fs.existsSync(path.join(c, 'data', 'Sponsor_Dataset.xlsx'))) ?? process.cwd();
}
export const ROOT = findRoot();
export const DATASET = path.join(ROOT, 'data', 'Sponsor_Dataset.xlsx');
export const ATTENDEE = path.join(ROOT, 'data', 'Attendee_Dataset.xlsx');
export const ATTENDEE_ORDER = ['att_targets', 'att_people', 'att_registrations', 'att_checkins'];

export async function connect(target = 'local') {
  if (target === 'local') {
    const { PGlite } = await import('@electric-sql/pglite');
    // Match what PostgREST returns: numerics/int8 as numbers, dates as 'YYYY-MM-DD', timestamps as ISO strings.
    const db = new PGlite({
      parsers: {
        1700: (v) => Number(v),
        20: (v) => Number(v),
        1082: (v) => v,
        1184: (v) => new Date(v.replace(' ', 'T')).toISOString(),
      },
    });
    await db.exec(`set timezone = 'Asia/Kolkata'`);
    return {
      target,
      query: (text, params = []) => db.query(text, params),
      exec: (text) => db.exec(text),
      close: () => db.close(),
    };
  }
  const { default: pg } = await import('pg');
  const url = process.env.SUPABASE_DB_URL;
  if (!url) throw new Error('SUPABASE_DB_URL is not set (add it to .env.local)');
  const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await client.connect();
  return {
    target,
    query: (text, params = []) => client.query(text, params),
    exec: (text) => client.query(text),
    close: () => client.end(),
  };
}

export function sqlFile(name) {
  return fs.readFileSync(path.join(ROOT, 'sql', name), 'utf8');
}

// Load order respects foreign keys.
const LOAD_ORDER = ['read_me', 'field_guide', 'event', 'targets', 'brands', 'sponsor_contacts', 'sponsor_campaigns',
  'sponsor_interactions', 'brand_qualification', 'partner_opportunities', 'opportunity_history', 'sponsor_activations'];

export async function seedDatabase(db, { log = () => {} } = {}) {
  const { tables, report } = await readDataset(DATASET);
  await db.exec(sqlFile('01_schema.sql'));
  await db.exec(sqlFile('02_metrics.sql'));
  await db.exec(sqlFile('03_app.sql'));
  await db.exec(sqlFile('05_insights.sql'));
  await db.exec(sqlFile('06_deals.sql'));
  await db.exec(sqlFile('07_todos.sql'));
  await db.exec(sqlFile('08_chat.sql'));
  await db.exec(sqlFile('09_ops.sql'));
  for (const t of LOAD_ORDER) {
    const { columns, rows } = tables[t];
    const cols = columns.map((c) => `"${c}"`).join(', ');
    const CHUNK = 500;
    for (let i = 0; i < rows.length; i += CHUNK) {
      await db.query(
        `insert into ${t} (${cols}) select ${cols} from jsonb_populate_recordset(null::${t}, $1::jsonb)`,
        [JSON.stringify(rows.slice(i, i + CHUNK))]
      );
    }
    log(`${t}: ${rows.length} rows`);
  }
  if (fs.existsSync(ATTENDEE)) {
    const att = await readAttendee(ATTENDEE);
    for (const t of ATTENDEE_ORDER) {
      const { columns, rows } = att.tables[t];
      const cols = columns.map((c) => `"${c}"`).join(', ');
      for (let i = 0; i < rows.length; i += 1000) {
        await db.query(`insert into ${t} (${cols}) select ${cols} from jsonb_populate_recordset(null::${t}, $1::jsonb)`,
          [JSON.stringify(rows.slice(i, i + 1000))]);
      }
      log(`${t}: ${rows.length} rows`);
    }
  }
  await db.query('select record_import($1::jsonb, $2)', [JSON.stringify(report), 'data/Sponsor_Dataset.xlsx']);
  const { rows } = await db.query('select seed_app_data() as n');
  await db.query('select refresh_replay_store()'); // the Replay page reads this precomputed copy (clean seeded state = data version 0)
  log(`payments (simulated): ${rows[0].n} invoices`);
  if (db.target === 'remote') {
    await db.exec(sqlFile('04_security.sql'));
    log('security: RLS on, functions restricted to service_role');
  }
  await db.exec(sqlFile('10_sessions.sql')); // per-visitor demo copies; after 04 because it takes its own grants away
  return report;
}
