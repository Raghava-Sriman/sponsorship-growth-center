import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="mx-auto max-w-lg space-y-3 py-16 text-center">
      <h1 className="text-xl font-semibold">That page does not exist</h1>
      <p className="text-sm text-muted">The link may be old or mistyped. Everything in SponsorOS starts from the Command Center.</p>
      <div className="flex justify-center gap-2 text-sm">
        <Link href="/" className="rounded-md bg-accent-strong px-3 py-1.5 font-semibold text-white">Go to the Command Center</Link>
        <Link href="/pipeline" className="rounded-md border border-line px-3 py-1.5 font-semibold">Open the Pipeline</Link>
      </div>
    </div>
  );
}
