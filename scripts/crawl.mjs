// Every internal link on every page answers, every button can be pressed without a console error, and Tab shows a
// visible focus. Usage: node scripts/crawl.mjs http://localhost:3217
import fs from 'node:fs';
import { openBrowser } from './lib/browser.mjs';

const BASE = process.argv[2].replace(/\/$/, '');
const PAGES = ['/', '/dashboard', ...fs.readdirSync('app/(app)', { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== 'dashboard').map((d) => `/${d.name}`)];
const b = await openBrowser(BASE);
const links = new Map();
const problems = [];
let buttons = 0;
let tabbed = 0;
for (const route of PAGES) {
  const page = await b.goto(route, 1440);
  if (page.status !== 200) problems.push(`${route}: status ${page.status}`);
  if (page.errors.length) problems.push(`${route}: ${page.errors.join(' | ').slice(0, 200)}`);
  for (const href of await b.evaluate(`[...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'))`)) if (!links.has(href)) links.set(href, route);
  const narrow = await b.goto(route, 390);
  if (narrow.overflow > 0) {
    const wide = await b.evaluate(`[...document.querySelectorAll('main *')].filter((e) => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1).slice(0, 3).map((e) => e.tagName + '.' + String(e.className).slice(0, 60))`);
    problems.push(`${route}: ${narrow.overflow}px sideways at 390 (${wide.join(', ')})`);
  }
  // Tab through: each stop must be visibly focused.
  await b.goto(route, 1440);
  for (let i = 0; i < 25; i++) {
    await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await b.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    const f = await b.evaluate(`(() => { const e = document.activeElement; if (!e || e === document.body) return null; const s = getComputedStyle(e); return { name: (e.innerText || e.getAttribute('aria-label') || e.tagName).slice(0, 30), seen: (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none' }; })()`);
    if (f) { tabbed++; if (!f.seen) problems.push(`${route}: no visible focus on "${f.name}"`); }
  }
  // Press each differently named button once, reloading between presses.
  const names = await b.evaluate(`[...new Set([...document.querySelectorAll('button, summary')].filter((e) => e.getClientRects().length && !e.disabled).map((e) => e.innerText.trim().replace(/\\d+/g, '#')).filter((t) => t && !/^Print/.test(t)))].slice(0, 30)`);
  for (const name of names) {
    await b.goto(route, 1440);
    const hit = await b.evaluate(`(() => { const e = [...document.querySelectorAll('button, summary')].find((x) => x.getClientRects().length && !x.disabled && x.innerText.trim().replace(/\\d+/g, '#') === ${JSON.stringify(name)}); if (!e) return false; e.click(); return true; })()`);
    if (!hit) continue;
    buttons++;
    await b.sleep(900);
    const errors = b.errors();
    if (errors.length) problems.push(`${route}: "${name}" -> ${errors.join(' | ').slice(0, 200)}`);
  }
  console.log('checked', route, `${names.length} buttons`);
}
let followed = 0;
for (const [href, from] of links) {
  if (!href.startsWith('/') && !href.startsWith('?') && !href.startsWith('#')) continue;
  if (href.startsWith('#')) continue;
  const res = await fetch(new URL(href, BASE + from));
  followed++;
  if (res.status !== 200) problems.push(`link ${href} on ${from}: ${res.status}`);
}
await b.close();
console.log(`${PAGES.length} pages, ${followed} links, ${buttons} buttons, ${tabbed} tab stops, ${problems.length} problems`);
for (const p of [...new Set(problems)]) console.log('  -', p);
fs.writeFileSync('docs/review/crawl.json', JSON.stringify({ pages: PAGES.length, links: followed, buttons, tabStops: tabbed, problems: [...new Set(problems)] }, null, 1));
process.exit(problems.length ? 1 : 0);
