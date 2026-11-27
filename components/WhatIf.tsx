'use client';
import { useState } from 'react';

type Row = { scenario: string; label: string; deals: number; signed_cash_lakh: number; collected_lakh: number };

// Runs plan_scenarios with one override (nothing is saved): the Base close rate or the stretch's renewal (repeat-type) rate.
export default function WhatIf({ base, renewal }: { base: number; renewal: number }) {
  const [key, setKey] = useState<'close_rate_base' | 'close_rate_existing'>('close_rate_base');
  const [rate, setRate] = useState(String(base));
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true); setErr(null);
    try {
      const j = await (await fetch(`/api/plan?${key}=${encodeURIComponent(rate)}`)).json();
      if (j.error) throw new Error(j.error);
      setRows(j.scenarios);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <select aria-label="Input to change" value={key} onChange={(e) => { const k = e.target.value as typeof key; setKey(k); setRate(String(k === 'close_rate_base' ? base : Number(renewal.toFixed(4)))); }}>
          <option value="close_rate_base">Base close rate (all opportunities)</option>
          <option value="close_rate_existing">Renewal / repeat-type close rate (stretch)</option>
        </select>
        <input aria-label="Rate" className="w-24 text-right" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
        <button onClick={run} disabled={busy} className="rounded-md bg-accent-strong px-3 py-1.5 text-xs font-semibold text-white">{busy ? '…' : 'Run what-if'}</button>
        {[0.96, 0.6, 0.5, 0.4].map((v) => (
          <button key={v} className="rounded-md border border-line px-2 py-1 text-xs" onClick={() => setRate(String(v))}>{v}</button>
        ))}
      </div>
      {err && <div className="mt-2 text-xs text-bad">{err}</div>}
      {rows && (
        <div className="mt-3 grid grid-cols-2 gap-3 text-center sm:grid-cols-4">
          {rows.map((r) => (
            <div key={r.scenario} className="rounded-lg bg-surface-2 p-2">
              <div className="text-xs text-muted">{r.label}</div>
              <div className="num text-xl font-semibold">₹{Number(r.collected_lakh).toFixed(1)}L</div>
              <div className="text-[11px] text-muted">{Number(r.deals).toFixed(1)} deals · signed ₹{Number(r.signed_cash_lakh).toFixed(1)}L</div>
            </div>
          ))}
        </div>
      )}
      <p className="mt-2 text-[11px] text-muted">Examples from the model: Base at 40% close → ₹11.0L; stretch with renewals at 60% → ₹21.1L. Not saved; use the assumptions table to change the plan.</p>
    </div>
  );
}
