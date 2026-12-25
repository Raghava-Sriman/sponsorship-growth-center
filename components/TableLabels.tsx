'use client';
import { useEffect } from 'react';

// Copies each column name onto its cells, so a table can become compact rows on a phone (see globals.css).
export default function TableLabels() {
  useEffect(() => {
    let frame = 0;
    const label = () => {
      for (const table of document.querySelectorAll<HTMLTableElement>('table.data')) {
        const heads = [...table.querySelectorAll('thead th')].map((th) => th.textContent?.replace(/[▲▼]/g, '').trim() ?? '');
        if (!heads.length) continue;
        table.dataset.stacked = '';
        for (const row of table.querySelectorAll('tbody tr')) {
          [...row.children].forEach((cell, i) => {
            if (cell instanceof HTMLElement && heads[i] && cell.dataset.label !== heads[i]) cell.dataset.label = heads[i];
            if (cell instanceof HTMLTableCellElement && (cell.colSpan > 1 || cell.querySelector('select'))) cell.dataset.wide = '';
          });
        }
      }
    };
    const run = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(label); };
    label();
    const seen = new MutationObserver(run);
    seen.observe(document.body, { childList: true, subtree: true });
    return () => { seen.disconnect(); cancelAnimationFrame(frame); };
  }, []);
  return null;
}
