// Takes the README screenshots of a running app with Edge (headless) over the DevTools protocol.
// Usage: node scripts/screenshots.mjs http://localhost:3217   (needs Microsoft Edge; writes docs/screenshots/*.png)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE = (process.argv.find((a) => a.startsWith('http')) || 'http://localhost:3000').replace(/\/$/, '');
const EDGES = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'];
const EDGE = EDGES.find((p) => fs.existsSync(p));
if (!EDGE) throw new Error('Microsoft Edge not found');
const OUT = path.resolve('docs/screenshots');
fs.mkdirSync(OUT, { recursive: true });

// name, path, role cookie ('' = head), optional full page
const SHOTS = [
  ['home-head', '/', ''], ['pipeline-head', '/pipeline', ''], ['deadlines-head', '/deadlines', ''], ['campaigns-head', '/campaigns', ''],
  ['tasks-head', '/tasks', ''], ['payments-head', '/payments', ''], ['plan-head', '/plan', ''], ['replay-head', '/replay', ''],
  ['home-account-owner', '/', 'T03'], ['todos-account-owner', '/tasks', 'T03'], ['home-brand-owner', '/', 'T02'], ['about', '/about', ''],
];

const port = 9333 + Math.floor(Math.random() * 500);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sgc-edge-'));
const edge = spawn(EDGE, ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--window-size=1400,1000', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let targets;
for (let i = 0; i < 40; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.length) break; } catch { /* starting */ }
  await sleep(500);
}
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const waiting = new Map(); const events = [];
ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.id && waiting.has(d.id)) { waiting.get(d.id)(d); waiting.delete(d.id); } else events.push(d); });
const send = (method, params = {}) => new Promise((res) => { const n = ++id; waiting.set(n, res); ws.send(JSON.stringify({ id: n, method, params })); });
await send('Page.enable'); await send('Network.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
const host = new URL(BASE).hostname;

for (const [name, p, role] of SHOTS) {
  await send('Network.setCookie', { name: 'sgc_role', value: role || 'head', url: BASE, path: '/' });
  events.length = 0;
  await send('Page.navigate', { url: BASE + p });
  for (let i = 0; i < 60 && !events.some((e) => e.method === 'Page.loadEventFired'); i++) await sleep(500);
  await sleep(1500);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(shot.result.data, 'base64'));
  console.log('saved', `${name}.png`, host);
}
ws.close(); edge.kill();
try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
process.exit(0);
