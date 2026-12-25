// The reviewer's journey in a fresh private browser: front page -> this week -> ask the Copilot -> approve a draft ->
// send a proposal -> see the forecast change -> reset the demo. Also collects console errors and sideways scroll.
// Usage: node scripts/journey.mjs http://localhost:3217 docs/review/journey
import fs from 'node:fs';
import path from 'node:path';
import { openBrowser } from './lib/browser.mjs';

const BASE = process.argv[2].replace(/\/$/, '');
const OUT = path.resolve(process.argv[3]);
fs.mkdirSync(OUT, { recursive: true });
const results = [];

for (const width of [390, 1440]) {
  const b = await openBrowser(BASE);
  const log = [];
  const step = (name, ok, detail = '') => { log.push({ name, ok, detail }); console.log(`${width} ${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`); };
  const shot = (n) => b.screenshot(path.join(OUT, `${n}-${width}.png`), false);
  const js = (code) => b.evaluate(code);
  const until = async (code, seconds = 45) => { for (let i = 0; i < seconds * 2; i++) { if (await js(code)) return true; await b.sleep(500); } return false; };
  // Clicks the first visible button or link whose text matches.
  const click = (re, scope = 'document') => js(`(() => { const el = [...${scope}.querySelectorAll('a,button,summary')].find((e) => ${re}.test(e.innerText.trim()) && e.getClientRects().length && !e.disabled); if (!el) return false; el.scrollIntoView({ block: 'center' }); el.click(); return true; })()`);
  const forecast = () => js(`document.querySelector('[data-metric="forecast_cash"]')?.innerText ?? null`);
  const clean = async (where) => {
    const overflow = await js('document.documentElement.scrollWidth - document.documentElement.clientWidth');
    step(`${where}: no sideways scroll`, overflow <= 0, overflow > 0 ? `${overflow}px` : '');
    step(`${where}: no console errors`, b.errors().length === 0, b.errors().join(' | ').slice(0, 300));
  };

  await b.goto('/', width);
  await clean('front page');
  step('click "See this week\'s decision"', await click(/See this week/));
  step('arrives at this week', await until(`location.pathname === '/dashboard' && Boolean(document.querySelector('#decision'))`));
  await b.settle();
  const before = await forecast();
  step('forecast shown', Boolean(before), before);
  await clean('this week');
  await shot('1-this-week');

  step('open Copilot', await click(/^Ask Copilot$/));
  await until(`Boolean(document.querySelector('input[aria-label="Message"]'))`);
  await b.sleep(1500);
  await shot('2-copilot-open');
  await js(`(() => { const i = document.querySelector('input[aria-label="Message"]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, 'Draft tasks for the idle brands.'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await b.sleep(200);
  const asked = Date.now();
  step('send the question', await click(/^Send$/));
  step('a draft appears', await until(`/Draft: \\d+ tasks \\(not saved\\)/.test(document.querySelector('aside')?.innerText ?? '')`, 60), `${((Date.now() - asked) / 1000).toFixed(1)}s`);
  await shot('3-draft');
  step('press Confirm', await click(/^Confirm and save/));
  step('tasks saved', await until(`/\\d+ tasks saved/.test(document.querySelector('aside')?.innerText ?? '')`));
  await shot('4-saved');
  await js(`document.querySelector('aside button[aria-label="Close"]').click()`);

  await b.goto('/pipeline', width);
  await clean('deals');
  const sent = await click(/^Proposal sent$/);
  step('press "Proposal sent" on a waiting brand', sent);
  // Wait for the write itself (its response), not a fixed time, then give the page a few reloads to show it.
  const written = await until(`performance.getEntriesByType('resource').some((e) => e.name.includes('/api/actions') && e.responseEnd > 0)`, 45);
  step('the proposal is saved', written);
  await b.sleep(2000);
  let after = null;
  for (let i = 0; i < 4; i++) { await b.goto('/dashboard', width); after = await forecast(); if (after && after !== before) break; await b.sleep(3000); }
  step('forecast changed', Boolean(after) && after !== before, `${before} -> ${after}`);
  await shot('5-forecast-after');

  step('press Reset demo', await click(/^Reset demo/));
  await b.sleep(500);
  await js(`(() => { const i = document.querySelector('[role="dialog"][aria-label="Reset my demo"] input'); if (!i) return; const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, 'RESET'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await b.sleep(300);
  await click(/^Reset/, `document.querySelector('[role="dialog"][aria-label="Reset my demo"]')`);
  await b.sleep(3000);
  await b.goto('/dashboard', width);
  step('reset restores the forecast', (await forecast()) === before, await forecast());

  step('tour does not open by itself', await js(`!document.querySelector('[data-testid="tour-panel"]')`));
  step('start the tour', await click(/^Show me how it works/));
  step('tour opens', await until(`Boolean(document.querySelector('[data-testid="tour-panel"]'))`));
  for (let i = 0; i < 4; i++) { await b.sleep(2500); await click(/^Next$/, `document.querySelector('[data-testid="tour-panel"]')`); }
  await b.sleep(3000);
  step('tour reaches step 5', await js(`/Step 5 of 5/.test(document.querySelector('[data-testid="tour-panel"]')?.innerText ?? '')`));
  step('tour sends the proposals', await click(/^Record \d+ proposals/));
  step('tour shows the real change', await until(`/up from ₹/.test(document.querySelector('[data-testid="tour-text"]')?.innerText ?? '')`));
  await shot('6-tour-end');
  step('Escape closes the tour', await js(`(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return true; })()`) && await until(`!document.querySelector('[data-testid="tour-panel"]')`, 5));
  await clean('after the tour');
  results.push({ width, steps: log });
  await b.close();
}
fs.writeFileSync(path.join(OUT, 'journey.json'), JSON.stringify(results, null, 1));
const failed = results.flatMap((r) => r.steps).filter((s) => !s.ok).length;
console.log(failed ? `${failed} steps failed` : 'all steps passed');
process.exit(failed ? 1 : 0);
