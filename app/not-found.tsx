import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="mx-auto max-w-lg space-y-3 py-16 text-center">
      <h1 className="text-xl font-semibold">That page does not exist</h1>
      <p className="text-sm text-muted">The link may be old or mistyped. Everything starts from this week.</p>
      <div className="flex justify-center gap-2 text-sm">
        <Link href="/dashboard" className="btn btn-primary">Go to this week</Link>
        <Link href="/pipeline" className="btn">Open the deals</Link>
      </div>
    </div>
  );
}
