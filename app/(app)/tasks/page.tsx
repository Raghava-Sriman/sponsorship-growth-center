import { rpc } from '@/lib/server/db';
import { parseAsOf, istDate } from '@/lib/format';
import { Card, ErrorBox, Note, PageHeader, TableWrap } from '@/components/ui';
import { NewTask, TaskFilters, TaskRow } from '@/components/tasks';
import { getRole } from '@/lib/server/role';

export const dynamic = 'force-dynamic';
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export default async function Tasks({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const asOf = parseAsOf(sp.asof);
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || null;
  const { ownerId } = await getRole();
  let d;
  try {
    const [tasks, owners, inits] = await Promise.all([
      rpc<R>('list_tasks', { p_owner_id: ownerId ?? one(sp.owner), p_status: one(sp.status), p_due_before: one(sp.due), as_of: asOf, p_initiative_id: one(sp.initiative) }),
      rpc<R>('list_owners'),
      rpc<R>('get_initiatives', { as_of: asOf }),
    ]);
    d = { tasks, owners, initiatives: inits.map((i) => ({ id: i.id, name: i.name })) };
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  const { tasks, owners, initiatives } = d;
  const overdue = tasks.filter((t) => t.is_overdue).length;
  return (
    <div className="space-y-5">
      <PageHeader title="Tasks"
        subtitle={<>Execution tracker. Overdue = not done and due before the as-of date ({istDate(asOf)}), because the app replays 2025 history.{ownerId && <> Showing <b>your tasks only</b> (demo role).</>}</>} />
      <Card title="New task"><NewTask owners={owners as never} asOf={asOf} initiatives={initiatives} /></Card>
      <Card tour="task-list" title={`Tasks (${tasks.length})`} subtitle={overdue ? `${overdue} overdue` : undefined} right={<TaskFilters owners={owners as never} initiatives={initiatives} />}>
        {tasks.length === 0 ? <Note>No tasks match. Create one above, or draft them from the Pipeline page or the chat.</Note> : (
          <TableWrap>
            <table className="data">
              <thead><tr><th></th><th>Task</th><th>Owner</th><th>Due</th><th>Status</th><th>Created</th></tr></thead>
              <tbody>{tasks.map((t) => <TaskRow key={t.id} t={t as never} owners={owners as never} initiatives={initiatives} />)}</tbody>
            </table>
          </TableWrap>
        )}
      </Card>
    </div>
  );
}
