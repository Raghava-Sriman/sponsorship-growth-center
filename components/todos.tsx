'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { act } from '@/lib/client';
import { withAsOf } from '@/lib/format';
import { Card, Pill } from '@/components/ui';

type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const RULE_LABEL: Record<string, string> = {
  handoff: 'Hand off', proposal: 'Send proposal', escalate: 'Escalate', chase: 'Chase payment (simulated)',
};

// "My to-dos": my open tasks (any source) plus rule-suggested items. Owner view only; the head view shows counts, never lists.
export function MyTodos({ name, tasks, suggestions, progress, asOf, review }: {
  name: string; tasks: R[]; suggestions: R[]; progress: R | undefined; asOf: string; review: boolean;
}) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, fn: () => Promise<unknown>) => {
    setErr(null); setBusy(key);
    try { await fn(); router.refresh(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(null); }
  };
  const overdue = Number(progress?.overdue_tasks ?? 0);
  const shown = suggestions.slice(0, 8);
  const rest = suggestions.slice(8);
  const Suggestion = ({ s }: { s: R }) => (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded border border-dashed border-line bg-surface-2/60 px-2 py-1.5">
      <div className="min-w-0 text-xs">
        <Pill tone={s.rule_key === 'escalate' || s.rule_key === 'chase' ? 'warn' : 'info'}>{RULE_LABEL[s.rule_key] ?? s.rule_key}</Pill>{' '}
        <b>{s.title}</b>
        <div className="text-muted">{s.detail}{s.simulated && <> <Pill tone="warn">simulated</Pill></>}</div>
      </div>
      <div className="flex gap-1">
        <button disabled={busy === s.rule_key + s.ref_id} className="rounded-md bg-accent-strong px-2 py-1 text-xs font-semibold text-white"
          onClick={() => run(s.rule_key + s.ref_id, () => act('todo_accept', { rule_key: s.rule_key, ref_id: s.ref_id, as_of: asOf, owner_id: s.owner_id }, asOf))}>Accept</button>
        <button disabled={busy === s.rule_key + s.ref_id} className="rounded-md border border-line px-2 py-1 text-xs font-semibold"
          onClick={() => run(s.rule_key + s.ref_id, () => act('todo_dismiss', { rule_key: s.rule_key, ref_id: s.ref_id }, asOf))}>Dismiss</button>
      </div>
    </li>
  );
  return (
    <Card title={`My to-dos: ${name}`}
      subtitle="Your open tasks plus items the rules suggest. Accept turns a suggestion into a task (source: rule); Dismiss hides it. Only you see this list."
      right={<Link href={withAsOf('/tasks', asOf)} className="text-xs font-semibold text-accent">All tasks →</Link>}>
      <div className="mb-3 flex flex-wrap gap-4 text-sm" aria-label="Progress this week">
        <span><b className="num">{progress?.done_week ?? 0}</b> of <b className="num">{progress?.planned_week ?? 0}</b> done this week
          <span className="text-xs text-muted"> (tasks due in the 7 days to {asOf})</span></span>
        <span className={overdue > 0 ? 'font-semibold text-bad' : 'text-muted'}>{overdue} overdue</span>
      </div>
      {err && <p className="mb-2 text-xs text-bad">{err}</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <div className="mb-1 text-xs font-semibold text-muted">My open tasks ({tasks.length})</div>
          {tasks.length === 0 ? <p className="text-xs text-muted">Nothing open. Accept a suggestion or add a task on the Tasks page.</p> : (
            <ul className="space-y-1 text-xs">
              {tasks.map((t) => (
                <li key={t.id} className={`flex items-start gap-2 rounded px-2 py-1 ${t.is_overdue ? 'bg-bad-bg/60' : 'bg-surface-2'}`}>
                  <input type="checkbox" aria-label={`Done: ${t.title}`} className="mt-0.5" disabled={busy === 't' + t.id}
                    onChange={() => run('t' + t.id, () => act('update_task', { id: t.id, patch: { status: 'done' } }, asOf))} />
                  <div>
                    <div className="font-medium">{t.title}</div>
                    <div className={t.is_overdue ? 'font-semibold text-bad' : 'text-muted'}>
                      due {t.due_date ?? 'no date'}{t.is_overdue && ' · overdue'} · source: {t.source ?? t.created_by}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <div className="mb-1 text-xs font-semibold text-muted">Suggested for me ({suggestions.length})</div>
          {review ? <p className="text-xs text-muted">Review mode: the event is over, so no suggestions.</p>
            : suggestions.length === 0 ? <p className="text-xs text-muted">No rule fires for you on this date.</p> : (
              <>
                <ul className="space-y-1">{shown.map((s) => <Suggestion key={s.rule_key + s.ref_id} s={s} />)}</ul>
                {rest.length > 0 && (
                  <details className="mt-1">
                    <summary className="cursor-pointer text-xs text-accent">Show {rest.length} more</summary>
                    <ul className="mt-1 space-y-1">{rest.map((s) => <Suggestion key={s.rule_key + s.ref_id} s={s} />)}</ul>
                  </details>
                )}
              </>
            )}
        </div>
      </div>
    </Card>
  );
}
