// Seeds Supabase (default) or a throwaway local PGlite: node scripts/seed.mjs [remote|local]
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local', quiet: true });
import { connect, seedDatabase } from './lib/db.mjs';

const target = process.argv[2] || 'remote';
const db = await connect(target);
try {
  const report = await seedDatabase(db, { log: (m) => console.log('  ' + m) });
  console.table(report);
  const f = (await db.query(`select prospects, positive_reply_brands, qualified_brands, opportunities, confirmed, confirmed_value_inr
                              from get_funnel('2025-04-20')`)).rows[0];
  console.log('Check as of 20 Apr 2025:', f);
} finally {
  await db.close();
}
