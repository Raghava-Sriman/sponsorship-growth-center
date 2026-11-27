// Runs the expected-value tests against the live Supabase database (via the API, like the app).
import { spawnSync } from 'node:child_process';
const r = spawnSync(process.execPath, ['--test', '--test-reporter=spec', 'tests/remote.test.mjs'], { stdio: 'inherit' });
process.exit(r.status ?? 1);
