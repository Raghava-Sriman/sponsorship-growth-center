import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Geist, Geist_Mono } from 'next/font/google';
import Nav from '@/components/Nav';
import ChatPanel from '@/components/ChatPanel';
import './globals.css';

const geistSans = Geist({ variable: '--font-geist-sans', subsets: ['latin'] });
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'Sponsorship Growth Center',
  description: 'Sponsor funnel, pipeline, tasks and AI analyst for CampusFest. Data: CampusFest 2025 (history).',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
        <Suspense fallback={<div className="h-12 border-b border-line bg-surface" />}>
          <Nav />
        </Suspense>
        <main className="mx-auto max-w-[1400px] px-4 py-6 pb-24">{children}</main>
        <footer className="mx-auto max-w-[1400px] px-4 pb-8 text-xs text-muted">
          Synthetic data from the RISA sponsor dataset (CampusFest 2025, 15 Jan – 20 Apr 2025). All times IST.
          Confirmed values are reported values, not cash received. Payments are simulated.
          Activations show association with attendee campaigns, not causal uplift.
        </footer>
        <Suspense fallback={null}>
          <ChatPanel />
        </Suspense>
      </body>
    </html>
  );
}
