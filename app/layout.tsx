import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Geist, Geist_Mono } from 'next/font/google';
import Nav from '@/components/Nav';
import ChatPanel from '@/components/ChatPanel';
import NameTips from '@/components/NameTips';
import { ResetDemo } from '@/components/admin';
import { rpc, visitorScope } from '@/lib/server/db';
import './globals.css';

const geistSans = Geist({ variable: '--font-geist-sans', subsets: ['latin'] });
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'SponsorOS',
  description: 'From prospect to payment. Sponsorship intelligence, growth analytics and AI-assisted execution for CampusFest.',
};

export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  let owners: { owner_id: string; owner_name: string }[] = [];
  try { owners = await rpc<{ owner_id: string; owner_name: string }>('list_owners'); } catch { /* nav still renders without the role list */ }
  const { copy } = await visitorScope();
  return (
    <html lang="en">
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
        <Suspense fallback={<div className="h-12 border-b border-line bg-surface" />}>
          <Nav owners={owners} />
        </Suspense>
        <NameTips />
        {copy && (
          <div className="border-b border-line bg-surface">
            <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-1.5 text-xs">
              <span>You are seeing your own demo copy, with your edits. Nobody else sees them, and it expires after a day.</span>
              <ResetDemo />
            </div>
          </div>
        )}
        <main className="mx-auto max-w-[1400px] px-4 py-6">{children}</main>
        <footer className="mx-auto max-w-[1400px] space-y-1 border-t border-line px-4 py-6 pb-24 text-xs text-muted">
          <p>Built on synthetic sponsorship and attendee datasets provided by RISA. Payments, costs and deliverables are simulated. An independent project; no endorsement by RISA is implied.</p>
          <p>Confirmed values are reported values, not cash received. Sponsor activations show association with attendee campaigns, not causal uplift. All times IST.</p>
          {/* TODO(owner): builder name, GitHub profile and contact */}
          <p>Built by TODO: your name · TODO: GitHub link · TODO: contact</p>
        </footer>
        <Suspense fallback={null}>
          <ChatPanel />
        </Suspense>
      </body>
    </html>
  );
}
