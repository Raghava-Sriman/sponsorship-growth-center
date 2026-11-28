'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

// Shown instead of an error when the database was momentarily busy (statement timeout): retries once on its own.
export default function RetryNotice({ detail }: { detail?: string }) {
  const router = useRouter();
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    const key = `sgc-retry:${window.location.pathname}${window.location.search}`;
    let tried = false;
    try { tried = sessionStorage.getItem(key) === '1'; sessionStorage.setItem(key, '1'); } catch { /* storage unavailable */ }
    if (tried) { setGaveUp(true); try { sessionStorage.removeItem(key); } catch { /* ignore */ } return; }
    const id = window.setTimeout(() => router.refresh(), 2500);
    return () => window.clearTimeout(id);
  }, [router]);
  return (
    <div role="status" className="rounded-lg border border-warn/40 bg-warn-bg p-4 text-sm text-warn">
      {gaveUp
        ? <>This view is still busy. <button className="font-semibold underline" onClick={() => router.refresh()}>Try again</button>{detail ? <span className="block text-[11px] opacity-80">{detail}</span> : null}</>
        : <>This view is taking longer than usual (the database is busy for a moment). Retrying…</>}
    </div>
  );
}
