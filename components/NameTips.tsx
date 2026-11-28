'use client';
import { useEffect } from 'react';
import { DISPLAY_NAMES, HEAD_LABEL } from '@/lib/names';

// Adds the tooltip "dataset name: <original>" to any element whose own text is a display name (works for server-rendered tables too).
export default function NameTips() {
  useEffect(() => {
    const byDisplay = new Map(DISPLAY_NAMES.map((d) => [d.display, d.dataset]));
    const mark = (root: ParentNode) => {
      const w = document.createTreeWalker(root as Node, NodeFilter.SHOW_TEXT);
      let n: Node | null;
      while ((n = w.nextNode())) {
        const t = (n.textContent ?? '').trim();
        const el = n.parentElement;
        if (!el || el.title) continue;
        const orig = byDisplay.get(t);
        if (orig) el.title = `dataset name: ${orig}`;
        else if (t === HEAD_LABEL) el.title = 'The head is not a dataset person';
      }
    };
    mark(document.body);
    const mo = new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((a) => { if (a.nodeType === 1) mark(a as Element); })));
    mo.observe(document.body, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, []);
  return null;
}
