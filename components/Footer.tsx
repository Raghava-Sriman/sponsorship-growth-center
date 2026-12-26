import { Fragment, type ReactNode } from 'react';

// Fill in any of these to show it in the footer. Empty values are left out; with all of them empty there is no builder line.
const BUILDER = {
  name: 'Raghava Sriman',
  built: '', // what they built, as a sentence without the final full stop
  github: 'https://github.com/Raghava-Sriman', // full profile URL
  linkedin: 'https://www.linkedin.com/in/raghava-sriman/',
  email: 'raghavasriman@gmail.com',
};

export default function Footer() {
  const { name, built, github, linkedin, email } = BUILDER;
  const builder: ReactNode[] = [
    name && `Built by ${name}.`,
    built && `${built}.`,
    github && <a href={github} className="underline">GitHub</a>,
    linkedin && <a href={linkedin} className="underline">LinkedIn</a>,
    email && <a href={`mailto:${email}`} className="underline">{email}</a>,
  ].filter(Boolean);
  return (
    <footer className="mx-auto max-w-[72rem] space-y-1 border-t border-line px-4 py-6 pb-24 text-xs text-muted">
      <p>Built on synthetic sponsorship and attendee datasets provided by RISA. Payments, costs and deliverables are simulated. An independent project; no endorsement by RISA is implied.</p>
      <p>Confirmed values are reported values, not cash received. Sponsor activations show association with attendee campaigns, not causal uplift. All times IST.</p>
      {builder.length > 0 && <p className="break-words">{builder.map((part, i) => <Fragment key={i}>{i > 0 && ' '}{part}</Fragment>)}</p>}
    </footer>
  );
}
