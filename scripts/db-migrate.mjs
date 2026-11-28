// npm run db:migrate: applies every sql/*.sql file to Supabase, loads the datasets, seeds the app tables and reloads the PostgREST schema cache.
// Needs SUPABASE_DB_URL in .env.local (Supabase > Project Settings > Database > Connection string; use the Session pooler if the direct host fails).
// Without it, prints the manual steps (paste sql/supabase_setup.sql in the SQL Editor, then npm run seed:rest).
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local', quiet: true });
import { connect, seedDatabase } from './lib/db.mjs';

if (!process.env.SUPABASE_DB_URL) {
  console.log([
    'SUPABASE_DB_URL is not set, so the database cannot be migrated from here. Manual steps:',
    '  1. node scripts/build-setup-sql.mjs',
    '  2. PowerShell: Get-Content sql/supabase_setup.sql -Raw | Set-Clipboard',
    '  3. Supabase > SQL Editor > New query > paste > Run',
    "  4. New query: NOTIFY pgrst, 'reload schema';",
    '  5. npm run seed:rest',
    'Or add SUPABASE_DB_URL to .env.local and run this again.',
  ].join('\n'));
  process.exit(2);
}
const db = await connect('remote');
try {
  const report = await seedDatabase(db, { log: (m) => console.log('  ' + m) });
  console.table(report);
  await db.query(`notify pgrst, 'reload schema'`);
  console.log("Schema reload sent (NOTIFY pgrst, 'reload schema'). Waiting 5 s for PostgREST to pick it up...");
  await new Promise((r) => setTimeout(r, 5000));
  const f = (await db.query(`select prospects, positive_reply_brands, qualified_brands, opportunities, confirmed, confirmed_value_inr from get_funnel('2025-04-20')`)).rows[0];
  console.log('Check as of 20 Apr 2025 (expected 180 / 74 / 60 / 58 / 24 / 2240000):', f);
} finally {
  await db.close();
}
