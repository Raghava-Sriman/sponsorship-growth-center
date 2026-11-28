'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { act } from '@/lib/client';
import { Card } from '@/components/ui';

type Row = { rule_key: string; title: string; detail: string; owner_name: string | null; related_ids: string[]; suggested_task: Record<string, unknown>; hours: number };

// Rule-based actions from the PRD. Each becomes a task only after the user confirms; confirming twice never creates two tasks.
export default function RuleActions({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [ask, setAsk] = useState<string | null>(null);
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [err, setErr] = useState<string | null>(null);
  if (rows.length === 0) return null;
  const create = async (r: Row) => {
    if (done[r.rule_key]) return;
    setDone((d) => ({ ...d, [r.rule_key]: true }));
    try { await act('create_tasks', { tasks: [r.suggested_task], created_by: 'user', draft_key: `rule-${r.rule_key}-${String(r.suggested_task.due_date)}` }); setAsk(null); router.refresh(); }
    catch (e) { setDone((d) => ({ ...d, [r.rule_key]: false })); setErr(e instanceof Error ? e.message : String(e)); }
  };
  return (
    <Card title="Rule-based actions" subtitle="Each rule reads the data for this date and suggests one task. Nothing is saved until you confirm.">
      {err && <p role="alert" className="mb-2 text-xs text-bad">{err}</p>}
      <ul className="divide-y divide-line text-sm">
        {rows.map((r) => (
          <li key={r.rule_key} className="flex flex-wrap items-center gap-2 py-2">
            <div className="min-w-[16rem] flex-1">
              <div className="font-medium">{r.title}</div>
              <div className="text-xs text-muted">{r.detail}{r.owner_name ? ` · ${r.owner_name}` : ''} · about {r.hours} h [G]{r.related_ids?.length ? ` · ${r.related_ids.slice(0, 4).join(', ')}${r.related_ids.length > 4 ? ` +${r.related_ids.length - 4}` : ''}` : ''}</div>
            </div>
            {done[r.rule_key] ? <span className="text-xs font-semibold text-good">Task created</span>
              : ask === r.rule_key ? (
                <span className="flex items-center gap-2 text-xs">
                  <button className="rounded-md bg-accent-strong px-2.5 py-1 font-semibold text-white" onClick={() => create(r)}>Confirm task</button>
                  <button className="text-muted" onClick={() => setAsk(null)}>Cancel</button>
                </span>
              ) : <button className="text-xs font-semibold text-accent" onClick={() => setAsk(r.rule_key)}>Create task</button>}
          </li>
        ))}
      </ul>
    </Card>
  );
}
