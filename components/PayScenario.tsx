'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { act } from '@/lib/client';
import { lakh } from '@/lib/format';
import { Card } from '@/components/ui';

type Saved = { on_time: number; late: number; delay: number; partial: number; fraction: number; nonpay: number };

// Payment scenario what-if [A]. Changes here never overwrite the saved defaults: only "Save as default" does.
// effective share paid before the event = on time + partial share x fraction paid (late payers land after the event; non-payers never pay).
export function effectiveShare(s: Saved) { return Math.min(1, Math.max(0, s.on_time + s.partial * s.fraction)); }

export default function PayScenario({ saved, received, signedUnpaidAtFull, openCashAtFull }: {
  saved: Saved; received: number; signedUnpaidAtFull: number; openCashAtFull: number;
}) {
  const router = useRouter();
  const [v, setV] = useState({ on_time: String(saved.on_time * 100), late: String(saved.late * 100), delay: String(saved.delay), partial: String(saved.partial * 100), nonpay: String(saved.nonpay * 100) });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const n = (x: string) => Number(x) / 100;
  const sc: Saved = { on_time: n(v.on_time), late: n(v.late), delay: Number(v.delay), partial: n(v.partial), fraction: saved.fraction, nonpay: n(v.nonpay) };
  const total = sc.on_time + sc.late + sc.partial + sc.nonpay;
  const bad = [sc.on_time, sc.late, sc.partial, sc.nonpay].some((x) => !(x >= 0 && x <= 1)) || total > 1.0001 || !(sc.delay >= 0);
  const eff = effectiveShare(sc);
  const whatIf = received + (signedUnpaidAtFull + openCashAtFull) * eff;
  const base = received + (signedUnpaidAtFull + openCashAtFull) * effectiveShare(saved);
  const changed = Math.abs(eff - effectiveShare(saved)) > 1e-9;
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value });
  const save = async () => {
    if (bad) return;
    setBusy(true); setErr(null);
    try {
      const put = (key: string, value: number) => act('update_setting', { key, value });
      await put('pay_on_time_prob', sc.on_time); await put('pay_late_share', sc.late); await put('pay_late_delay_days', sc.delay);
      await put('pay_partial_share', sc.partial); await put('pay_nonpay_share', sc.nonpay);
      router.refresh();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  return (
    <Card tour="pay-scenario" title="Payment scenario (what-if) [A]" subtitle="Editable assumptions about how sponsors pay. The 2025 replay default is paid on the due date (100%); 97% on time is the 2026 planning assumption. Nothing is saved until you click Save as default.">
      <div className="flex flex-wrap items-end gap-3 text-xs">
        <label className="flex flex-col gap-0.5">Paid on time (%)<input inputMode="decimal" className="w-20" value={v.on_time} onChange={set('on_time')} /></label>
        <label className="flex flex-col gap-0.5">Paid late (%)<input inputMode="decimal" className="w-20" value={v.late} onChange={set('late')} /></label>
        <label className="flex flex-col gap-0.5">Average delay (days)<input inputMode="numeric" className="w-20" value={v.delay} onChange={set('delay')} /></label>
        <label className="flex flex-col gap-0.5">Paid in part (%)<input inputMode="decimal" className="w-20" value={v.partial} onChange={set('partial')} /></label>
        <label className="flex flex-col gap-0.5">Never paid (%)<input inputMode="decimal" className="w-20" value={v.nonpay} onChange={set('nonpay')} /></label>
        <button type="button" className="rounded-md border border-line px-2.5 py-1.5 font-semibold" onClick={() => setV({ on_time: '97', late: '2', delay: '7', partial: '1', nonpay: '0' })}>Try the 2026 assumption (97%)</button>
        <button type="button" className="rounded-md bg-accent-strong px-2.5 py-1.5 font-semibold text-white disabled:opacity-50" disabled={bad || busy || !changed} onClick={save}>{busy ? 'Saving…' : 'Save as default'}</button>
      </div>
      {bad && <p role="alert" className="mt-2 text-xs text-bad">The shares must each be between 0 and 100 and add up to at most 100, and the delay cannot be negative.</p>}
      {err && <p role="alert" className="mt-2 text-xs text-bad">{err}</p>}
      <p className="mt-2 text-sm" data-testid="pay-whatif">
        Share collected before the fest: <b>{(eff * 100).toFixed(1)}%</b> (saved default {(effectiveShare(saved) * 100).toFixed(1)}%). Forecast cash before the fest with this scenario: <b>{lakh(whatIf)}</b>{changed ? <> vs {lakh(base)} saved: a what-if, not saved</> : ' (same as saved)'}. Labelled what-if [S]; late payers count after the event.
      </p>
    </Card>
  );
}
