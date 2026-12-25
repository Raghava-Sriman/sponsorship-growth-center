// A small headless Edge/Chrome driver over the DevTools protocol, for screenshots and click-through checks.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BINARIES = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function openBrowser(base) {
  const binary = BINARIES.find((p) => fs.existsSync(p));
  if (!binary) throw new Error('No Edge or Chrome found');
  const port = 9333 + Math.floor(Math.random() * 500);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sgc-browser-')); // a fresh profile: a private session
  const child = spawn(binary, ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
  let targets = [];
  for (let i = 0; i < 40 && !targets.some((t) => t.type === 'page'); i++) {
    await sleep(500);
    try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); } catch { /* starting */ }
  }
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0;
  const waiting = new Map();
  let events = [];
  ws.addEventListener('message', (m) => {
    const d = JSON.parse(m.data);
    if (d.id && waiting.has(d.id)) { waiting.get(d.id)(d); waiting.delete(d.id); } else events.push(d);
    // A native confirm() would freeze the page: accept it, as the person in the script means to.
    if (d.method === 'Page.javascriptDialogOpening') ws.send(JSON.stringify({ id: ++id, method: 'Page.handleJavaScriptDialog', params: { accept: true } }));
  });
  const send = (method, params = {}) => new Promise((res) => { const n = ++id; waiting.set(n, res); ws.send(JSON.stringify({ id: n, method, params })); });
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable'); await send('Log.enable');

  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'evaluate failed');
    return r.result?.result?.value;
  };
  const errors = () => events.flatMap((e) => {
    if (e.method === 'Runtime.exceptionThrown') return [e.params.exceptionDetails.exception?.description?.split('\n')[0] ?? 'exception'];
    if (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error') return [e.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 200)];
    if (e.method === 'Log.entryAdded' && e.params.entry.level === 'error') return [`${e.params.entry.text} ${e.params.entry.url ?? ''}`];
    return [];
  });
  // Waits until the text of the page stops changing (streamed sections, client fetches).
  const settle = async () => {
    let last = '';
    for (let i = 0; i < 80; i++) {
      await sleep(600);
      const now = await evaluate('document.readyState + (document.body?.innerText.length ?? 0) + String(/Loading|Updating|Checking/.test(document.body?.innerText ?? ""))');
      if (now === last && now.startsWith('complete') && now.endsWith('false')) return;
      last = now;
    }
  };

  return {
    evaluate, settle, errors, sleep, send,
    async goto(route, width, height = width < 600 ? 844 : 900) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
      events = [];
      await send('Page.navigate', { url: base + route });
      await settle();
      const status = events.find((e) => e.method === 'Network.responseReceived' && e.params.type === 'Document')?.params.response.status ?? 0;
      return { status, errors: errors(), overflow: await evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth') };
    },
    async screenshot(file, full = true) {
      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: full, ...(full ? { clip: await evaluate('({x:0,y:0,width:document.documentElement.clientWidth,height:Math.min(document.documentElement.scrollHeight,7000),scale:1})') } : {}) });
      fs.writeFileSync(file, Buffer.from(shot.result.data, 'base64'));
    },
    async close() {
      ws.close(); child.kill(); await sleep(500);
      try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
    },
  };
}
