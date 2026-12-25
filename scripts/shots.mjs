// Screenshots every main page of a running app at 390, 768 and 1440 px with headless Edge (DevTools protocol), and
// records console errors, sideways scroll and failed requests for each.
// Usage: node scripts/shots.mjs <base url> <out folder> [path,path,...]
import fs from 'node:fs';
import path from 'node:path';
import { openBrowser } from './lib/browser.mjs';

const BASE = process.argv[2].replace(/\/$/, '');
const OUT = path.resolve(process.argv[3]);
fs.mkdirSync(OUT, { recursive: true });
const routes = process.argv[4]
  ? process.argv[4].split(',')
  : ['/', '/dashboard', '/details', '/pipeline', '/brief', '/plan', '/forecast', '/tasks', '/payments', '/campaigns', '/deadlines', '/replay', '/about'];
const WIDTHS = [390, 768, 1440];

const browser = await openBrowser(BASE);
const report = [];
for (const route of routes) {
  for (const width of WIDTHS) {
    const page = await browser.goto(route, width);
    if (page.status === 404) break;
    const name = `${route === '/' ? 'front' : route.slice(1).replace(/\W+/g, '-')}-${width}.png`;
    await browser.screenshot(path.join(OUT, name));
    report.push({ route, width, status: page.status, overflow: page.overflow, errors: page.errors });
    console.log(name, page.status, page.overflow > 0 ? `OVERFLOW ${page.overflow}px` : '', page.errors.length ? `ERRORS ${page.errors.join(' | ').slice(0, 300)}` : '');
  }
}
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
await browser.close();
