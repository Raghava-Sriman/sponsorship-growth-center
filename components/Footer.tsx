export default function Footer() {
  return (
    <footer className="mx-auto max-w-[72rem] space-y-1 border-t border-line px-4 py-6 pb-24 text-xs text-muted">
      <p>Built on synthetic sponsorship and attendee datasets provided by RISA. Payments, costs and deliverables are simulated. An independent project; no endorsement by RISA is implied.</p>
      <p>Confirmed values are reported values, not cash received. Sponsor activations show association with attendee campaigns, not causal uplift. All times IST.</p>
      {/* TODO(owner): builder name, role in the project, GitHub profile and contact */}
      <p>Built by TODO: your name (TODO: your role). GitHub: TODO: link. Contact: TODO: email.</p>
    </footer>
  );
}
