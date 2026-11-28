// npm run test:rpc:live: runs tests/rpc.test.mjs against the live Supabase project (every RPC the UI, API routes and chat tools call).
import { spawnSync } from 'node:child_process';
const r = spawnSync(process.execPath, ['--test', '--test-reporter=spec', 'tests/rpc.test.mjs'], { stdio: 'inherit', env: { ...process.env, TEST_TARGET: 'remote' } });
process.exit(r.status ?? 1);
