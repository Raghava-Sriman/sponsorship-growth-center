'use client';
export function askAnalyst(q: string) {
  window.dispatchEvent(new CustomEvent('sgc-ask', { detail: q }));
}

// Sends a question to the AI analyst panel.
export function AskButton({ q, label }: { q: string; label: string }) {
  return (
    <button onClick={() => askAnalyst(q)} className="rounded-md border border-line px-2 py-1 text-xs font-semibold hover:border-accent" title={q}>
      {label}
    </button>
  );
}
