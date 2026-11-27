// Runs the metric test suite against Supabase (SUPABASE_DB_URL). Edits are rolled back.
import { spawnSync } from 'node:child_process';
const r = spawnSync(process.execPath, ['--test', '--test-reporter=spec', 'tests/metrics.test.mjs'],
  { stdio: 'inherit', env: { ...process.env, TEST_TARGET: 'remote' } });
process.exit(r.status ?? 1);
