// Shown at once while a page's data loads, so navigation never looks frozen.
export default function Loading() {
  return (
    <div className="min-h-screen space-y-6" aria-busy="true" role="status">
      <span className="sr-only">Loading the page</span>
      <div className="h-8 w-2/3 bg-surface-2" />
      <div className="h-20 border-y border-line bg-surface-2" />
      <div className="h-64 bg-surface-2" />
    </div>
  );
}
