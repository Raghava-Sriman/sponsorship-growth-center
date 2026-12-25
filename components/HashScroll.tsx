'use client';
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

// A link to a section (/pipeline#interested) arrives before the page has finished loading, so the browser's own jump
// lands short or not at all. This jumps again once the section exists and the layout has settled.
export default function HashScroll() {
  const path = usePathname();
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id) return;
    let tries = 0;
    let landed = 0;
    const timer = window.setInterval(() => {
      const el = document.getElementById(id);
      if (el) { el.scrollIntoView(); landed++; }
      if (landed >= 4 || ++tries > 40) window.clearInterval(timer);
    }, 250);
    const stop = () => window.clearInterval(timer);
    // Never pull the page back once the reader starts scrolling.
    window.addEventListener('wheel', stop, { once: true, passive: true });
    window.addEventListener('touchstart', stop, { once: true, passive: true });
    window.addEventListener('keydown', stop, { once: true });
    return () => { stop(); window.removeEventListener('wheel', stop); window.removeEventListener('touchstart', stop); window.removeEventListener('keydown', stop); };
  }, [path]);
  return null;
}
