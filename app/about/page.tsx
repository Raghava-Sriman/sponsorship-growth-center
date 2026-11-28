import { Card, Note, PageHeader } from '@/components/ui';

export const dynamic = 'force-static';

const FUTURE: { title: string; why: string }[] = [
  { title: 'Contact scraping and enrichment', why: 'Finding new brand contacts and job titles from the web needs a data vendor or scraper and a privacy review. The app only uses the contacts in the dataset.' },
  { title: 'Email sending', why: 'The analyst drafts outreach and proposal outlines, but nothing is ever sent. Sending needs a mail domain, deliverability set-up and an approval step.' },
  { title: 'Real authentication and roles', why: 'The role switcher (head or owner) is a demo cookie with no login. Real sign-in, per-user permissions and row-level security per owner are not built.' },
  { title: 'Live CRM integration', why: 'Data comes from one spreadsheet (Sponsor Dataset.xlsx), loaded once. A two-way sync with a CRM (HubSpot, Salesforce) is not built.' },
];

export default function About() {
  return (
    <div className="space-y-5">
      <PageHeader title="About and future scope"
        subtitle="The Sponsorship Growth Center is for the sponsorship team of CampusFest 2026, not for sponsors. It measures the funnel, shows where deals stall, helps decide what to scale or stop, tracks the work and has an analyst that answers only from the app's data." />
      <Card title="What it does" subtitle="Where we are against target, where we are ahead or behind, why, and what to do next.">
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li><b>Pre-launch:</b> 2026 plan model, 2025 replay, data checks.</li>
          <li><b>During:</b> command center, weekly loop, pipeline, deadlines (T-40, T-35, T-30, T-7), tasks, initiatives, campaigns, team.</li>
          <li><b>Post-launch:</b> results, sponsor results reports, renewal list.</li>
          <li>Every number comes from SQL functions over the 2025 dataset as of the selected date (IST). Payments, costs and deliverables are simulated and labelled as such. Sponsor activations are associations with attendee campaigns, not proof of uplift.</li>
        </ul>
      </Card>
      <Card title="Future scope (deliberately not built)" subtitle="Listed so nobody assumes they exist.">
        <ul className="divide-y divide-line">
          {FUTURE.map((f) => (
            <li key={f.title} className="py-2 text-sm"><b>{f.title}.</b> <span className="text-muted">{f.why}</span></li>
          ))}
        </ul>
      </Card>
      <Note>Not built does not mean hidden: where a feature would sit (for example &quot;send&quot; on an outreach draft) the app offers copy and create-task instead.</Note>
    </div>
  );
}
