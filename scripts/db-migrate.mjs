// npm run db:migrate: applies sql/supabase_migrate.sql (idempotent: never drops a table), reseeds the app tables to the clean state
// with reset_demo_data() (skip with --keep-data), and reloads the PostgREST schema cache.
// Needs SUPABASE_DB_URL in .env.local (Supabase > Project Settings > Database > Connection string; use the Session pooler if the direct host fails).
// The source datasets are not touched: an empty project needs `npm run seed:rest` first (or sql/supabase_setup.sql + seed:rest).
// Without SUPABASE_DB_URL it prints the manual steps (the SQL Editor, or the Supabase MCP server).
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local', quiet: true });
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { connect, ROOT } from './lib/db.mjs';

execFileSync(process.execPath, [path.join(ROOT, 'scripts/build-migrate-sql.mjs')], { stdio: 'inherit' });
const sql = fs.readFileSync(path.join(ROOT, 'sql/supabase_migrate.sql'), 'utf8');

if (!process.env.SUPABASE_DB_URL) {
  console.log([
    'SUPABASE_DB_URL is not set, so the migration cannot be applied from here. Manual steps:',
    '  1. PowerShell: Get-Content sql/supabase_migrate.sql -Raw | Set-Clipboard',
    '  2. Supabase > SQL Editor > New query > paste > Run   (idempotent; never drops a table)',
    "  3. New query: select reset_demo_data(); notify pgrst, 'reload schema';",
    '  4. npm run test:rpc:live   (checks every RPC the app calls against the live project)',
    'Or add SUPABASE_DB_URL to .env.local and run this again.',
  ].join('\n'));
  process.exit(2);
}
const db = await connect('remote');
try {
  await db.exec(sql);
  console.log('Migration applied.');
  if (!process.argv.includes('--keep-data')) {
    await db.query('select reset_demo_data()');
    console.log('App tables reset to the clean seeded state.');
  }
  await db.query(`notify pgrst, 'reload schema'`);
  console.log("Schema reload sent. Waiting 5 s for PostgREST...");
  await new Promise((r) => setTimeout(r, 5000));
  const f = (await db.query(`select prospects, positive_reply_brands, qualified_brands, opportunities, confirmed, confirmed_value_inr from get_funnel('2025-04-20')`)).rows[0];
  console.log('Check as of 20 Apr 2025 (expected 180 / 74 / 60 / 58 / 24 / 2240000):', f);
} finally {
  await db.close();
}
