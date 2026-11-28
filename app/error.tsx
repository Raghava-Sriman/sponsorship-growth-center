'use client';

// Friendly error page: never shows raw SQL or stack traces.
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div role="alert" className="mx-auto max-w-lg space-y-3 py-16 text-center">
      <h1 className="text-xl font-semibold">Something went wrong on this page</h1>
      <p className="text-sm text-muted">Your data is safe: nothing was changed by loading this page. The free database may be waking up. Try again in a moment.</p>
      <button onClick={reset} className="rounded-md bg-accent-strong px-3 py-1.5 text-sm font-semibold text-white">Try again</button>
    </div>
  );
}
