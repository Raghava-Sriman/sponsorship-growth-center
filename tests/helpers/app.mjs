// Starts the app on a free port against the in-memory database, for tests that read real pages.
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';

const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, () => { const { port } = s.address(); s.close(() => res(port)); }); });

// TEST_SERVER=prod serves the production build (run `npm run build` first) instead of `next dev`, for slow machines.
const PROD = process.env.TEST_SERVER === 'prod';

export async function startApp(env = {}) {
  const port = await freePort();
  const base = `http://localhost:${port}`;
  // A longer keep-alive stops the client reusing a socket the server has just closed (ECONNRESET on a slow machine).
  const srv = spawn(process.execPath, ['node_modules/next/dist/bin/next', PROD ? 'start' : 'dev', '-p', String(port), ...(PROD ? ['--keepAliveTimeout', '65000'] : [])], {
    env: { ...process.env, DATA_BACKEND: 'pglite', LLM_MOCK: '1', ...(PROD ? { VERCEL: '1' } : { NEXT_DIST_DIR: '.next-test' }), ...env }, stdio: 'ignore',
  });
  const stop = () => { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(srv.pid), '/T', '/F']); else srv.kill(); };
  for (let i = 0; i < 240; i++) {
    try { if ((await fetch(`${base}/api/tour?asof=2025-03-15`)).ok) return { base, stop }; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  stop();
  throw new Error('app did not start');
}

// <span data-metric="id" data-date="d" title="…">value</span>, with React's comment markers and inner tags stripped.
export function metrics(html) {
  const out = [];
  for (const m of html.matchAll(/<span data-metric="([a-z_]+)" data-date="([0-9-]+)"[^>]*>(.*?)<\/span>/g)) {
    out.push({ id: m[1], date: m[2], value: m[3].replace(/<!--.*?-->/g, '').replace(/<[^>]+>/g, '').trim() });
  }
  return out;
}
