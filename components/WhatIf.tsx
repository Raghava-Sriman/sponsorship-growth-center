'use client';
import { useState } from 'react';

type Row = { step: number; scenario: string; deals: number; signed_cash_lakh: number; collected_lakh: number };

// Runs plan_2026 with a close-rate override (nothing is saved).
export default function WhatIf({ current }: { current: number }) {
  const [rate, setRate] = useState(String(Number(current.toFixed(4))));
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true); setErr(null);
    try {
      const j = await (await fetch(`/api/plan?close_rate_existing=${encodeURIComponent(rate)}`)).json();
      if (j.error) throw new Error(j.error);
      setRows(j.rows);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const pick = (s: number) => rows?.find((r) => Number(r.step) === s);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label htmlFor="whatif-rate">Warm close rate</label>
        <input id="whatif-rate" className="w-24 text-right" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
        <button onClick={run} disabled={busy} className="rounded-md bg-accent-strong px-3 py-1.5 text-xs font-semibold text-white">{busy ? '…' : 'Run what-if'}</button>
        {[0.96, 0.75, 0.6, 0.4].map((v) => (
          <button key={v} className="rounded-md border border-line px-2 py-1 text-xs" onClick={() => setRate(String(v))}>{v}</button>
        ))}
      </div>
      {err && <div className="mt-2 text-xs text-bad">{err}</div>}
      {rows && (
        <div className="mt-3 grid grid-cols-3 gap-3 text-center">
          {[[1, '2025'], [2, 'Base'], [6, 'Stretch']].map(([s, l]) => (
            <div key={s} className="rounded-lg bg-surface-2 p-2">
              <div className="text-xs text-muted">{l}</div>
              <div className="num text-xl font-semibold">₹{Number(pick(Number(s))?.collected_lakh).toFixed(1)}L</div>
              <div className="text-[11px] text-muted">{Number(pick(Number(s))?.deals).toFixed(1)} deals · signed ₹{Number(pick(Number(s))?.signed_cash_lakh).toFixed(1)}L</div>
            </div>
          ))}
        </div>
      )}
      <p className="mt-2 text-[11px] text-muted">New brands close at the lower of this rate and the new-brand rate (v4 stress rule). Expected: 60% → base ₹10.8L, stretch ₹21.1L; 40% → ₹7.5L, ₹15.3L. Not saved; use the assumptions table below to change the plan.</p>
    </div>
  );
}
