import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Geist, Geist_Mono } from 'next/font/google';
import Nav from '@/components/Nav';
import ChatPanel from '@/components/ChatPanel';
import NameTips from '@/components/NameTips';
import { rpc } from '@/lib/server/db';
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
  return (
    <html lang="en">
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
        <Suspense fallback={<div className="h-12 border-b border-line bg-surface" />}>
          <Nav owners={owners} />
        </Suspense>
        <NameTips />
        <main className="mx-auto max-w-[1400px] px-4 py-6 pb-24">{children}</main>
        <footer className="mx-auto max-w-[1400px] px-4 pb-8 text-xs text-muted">
          Synthetic data from the RISA sponsor dataset (CampusFest 2025, 15 Jan – 20 Apr 2025). All times IST.
          Confirmed values are reported values, not cash received. Payments, costs and deliverables are simulated (marked “Simulated”).
          Audience figures come from the attendee dataset.
          Activations show association with attendee campaigns, not causal uplift.
        </footer>
        <Suspense fallback={null}>
          <ChatPanel />
        </Suspense>
      </body>
    </html>
  );
}
