import type { Metadata } from 'next';
import { Public_Sans } from 'next/font/google';
import './globals.css';

const sans = Public_Sans({ variable: '--font-public-sans', subsets: ['latin'] });

const description = 'From prospect to payment. Shows a college fest sponsorship team whether it is on track and what to do this week, from first prospect to payment. A demonstration on synthetic data.';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.SITE_URL || 'https://sponsorship-growth-center.vercel.app'),
  title: { default: 'SponsorOS: what your sponsorship team should do this week', template: '%s · SponsorOS' },
  description,
  openGraph: { title: 'SponsorOS', description, type: 'website', siteName: 'SponsorOS' },
  twitter: { card: 'summary_large_image' },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Apply the saved colour choice before anything is drawn. */}
        <script dangerouslySetInnerHTML={{ __html: "try{if(localStorage.getItem('theme')==='dark')document.documentElement.dataset.theme='dark'}catch(e){}" }} />
      </head>
      <body className={`${sans.variable} antialiased`}>{children}</body>
    </html>
  );
}
