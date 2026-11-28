// Shown at once while a page's data loads, so navigation never looks frozen.
export default function Loading() {
  return (
    <div className="animate-pulse space-y-5" aria-busy="true" aria-label="Loading">
      <div className="h-6 w-64 rounded bg-surface-2" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-24 rounded-xl border border-line bg-surface-2" />)}
      </div>
      <div className="h-48 rounded-xl border border-line bg-surface-2" />
      <div className="h-32 rounded-xl border border-line bg-surface-2" />
    </div>
  );
}
