'use client';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { DATA_LABEL, DEFAULT_AS_OF, parseAsOf, withAsOf } from '@/lib/format';

const LINKS = [
  { href: '/', label: 'Overview' },
  { href: '/campaigns', label: 'Campaigns' },
  { href: '/pipeline', label: 'Pipeline' },
  { href: '/tasks', label: 'Tasks' },
  { href: '/payments', label: 'Payments' },
  { href: '/plan', label: 'Plan 2026' },
];

export function useAsOf() {
  const sp = useSearchParams();
  return parseAsOf(sp.get('asof') ?? undefined);
}

export default function Nav() {
  const pathname = usePathname();
  const router = useRouter();
  const asOf = useAsOf();
  const isPlan = pathname.startsWith('/plan');
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur">
      <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5">
        <Link href={withAsOf('/', asOf)} className="flex items-center gap-2">
          <span className="grid h-7 w-7 place-items-center rounded-md bg-accent-strong text-sm font-bold text-white">S</span>
          <span className="text-sm font-semibold leading-tight">Sponsorship Growth Center</span>
        </Link>
        <nav className="flex flex-wrap gap-1">
          {LINKS.map((l) => {
            const active = l.href === '/' ? pathname === '/' : pathname.startsWith(l.href);
            return (
              <Link key={l.href} href={withAsOf(l.href, asOf)}
                className={`rounded-md px-2.5 py-1.5 text-sm ${active ? 'bg-info-bg font-semibold text-info' : 'text-muted hover:bg-surface-2 hover:text-ink'}`}>
                {l.label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <span className="hidden rounded bg-neutral-bg px-2 py-1 text-xs font-medium text-muted sm:inline">
            {isPlan ? '2026 plan model' : DATA_LABEL}
          </span>
          {!isPlan && (
            <label className="flex items-center gap-2 text-xs text-muted">
              As of
              <input type="date" value={asOf} min="2025-01-15" max="2026-12-31" aria-label="As-of date"
                onChange={(e) => {
                  const v = e.target.value || DEFAULT_AS_OF;
                  const params = new URLSearchParams(window.location.search);
                  if (v === DEFAULT_AS_OF) params.delete('asof'); else params.set('asof', v);
                  const qs = params.toString();
                  router.push(pathname + (qs ? '?' + qs : ''));
                }} />
              <span className="hidden text-[11px] md:inline">(end of day IST)</span>
            </label>
          )}
        </div>
      </div>
    </header>
  );
}
