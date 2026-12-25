import { Suspense } from 'react';
import Nav from '@/components/Nav';
import ChatPanel from '@/components/ChatPanel';
import NameTips from '@/components/NameTips';
import Footer from '@/components/Footer';
import HashScroll from '@/components/HashScroll';
import TableLabels from '@/components/TableLabels';
import { ResetDemo } from '@/components/admin';
import { rpc, visitorScope } from '@/lib/server/db';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  let owners: { owner_id: string; owner_name: string }[] = [];
  try { owners = await rpc<{ owner_id: string; owner_name: string }>('list_owners'); } catch { /* nav still renders without the role list */ }
  const { copy } = await visitorScope();
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[60] focus:bg-surface focus:px-3 focus:py-2">Skip to content</a>
      <Suspense fallback={<div className="h-12 border-b border-line bg-surface" />}>
        <Nav owners={owners} />
      </Suspense>
      <NameTips />
      <TableLabels />
      <HashScroll />
      {copy && (
        <div className="border-b border-line bg-surface-2">
          <div className="mx-auto flex max-w-[72rem] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-1.5 text-xs">
            <span>You are seeing your own demo copy, with your edits. Nobody else sees them, and it expires after a day.</span>
            <ResetDemo />
          </div>
        </div>
      )}
      <main id="main" className="mx-auto min-h-screen max-w-[72rem] px-4 py-8">{children}</main>
      <Footer />
      <Suspense fallback={null}>
        <ChatPanel />
      </Suspense>
    </>
  );
}
