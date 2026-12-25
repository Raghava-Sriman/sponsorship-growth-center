import { rpc } from '@/lib/server/db';
import { istDate, istDateTime } from '@/lib/format';
import { Card, ErrorBox, Note, PageHeader, Pill, TableWrap } from '@/components/ui';
import { ResetDemo } from '@/components/admin';
import { initiativeName } from '@/lib/names';

export const dynamic = 'force-dynamic';
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

// Initiative ids (also inside a row's JSON) read as names.
const named = (v: string) => v.replace(/\bB[1-5]\b/g, (id) => initiativeName(id));
const short = (v: unknown) => {
  const s = v === null || v === undefined ? '–' : named(String(v));
  return s.length > 120 ? s.slice(0, 117) + '…' : s;
};

export default async function EditLog() {
  let rows: R[];
  try {
    rows = await rpc<R>('get_edit_log', { p_limit: 300 });
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  return (
    <div className="space-y-5">
      <PageHeader title="Edit log" subtitle="Every write made in the app, recorded by database triggers: who, what, old value, new value, the as-of date in use, and when.">
        <ResetDemo />
      </PageHeader>
      <Note>&ldquo;Who&rdquo; is the channel (web user, chatbot draft confirmed by a web user, or system). The app has no login, so individual names are not known.
        Stage and qualification changes are new history rows, so the old value is the previous version.</Note>
      <Card title={`Latest ${rows.length} changes`}>
        {rows.length === 0 ? <div className="text-sm text-muted">No edits yet.</div> : (
          <TableWrap>
            <table className="data">
              <thead><tr><th>When (IST)</th><th>Who</th><th>What</th><th>Record</th><th>Field</th><th>Old value</th><th>New value</th><th>As-of date</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap text-xs">{istDateTime(r.at)}</td>
                    <td className="text-xs">{r.actor}</td>
                    <td><Pill tone={r.action === 'reset' || r.action === 'delete' ? 'bad' : r.action === 'create' ? 'good' : 'info'}>{r.action}</Pill></td>
                    <td className="text-xs">{r.entity} {named(String(r.entity_id ?? ''))}{r.note ? <div className="text-[11px] text-muted">{short(r.note)}</div> : null}</td>
                    <td className="text-xs">{r.field ?? '–'}</td>
                    <td className="max-w-[16rem] text-xs text-muted">{short(r.old_value)}</td>
                    <td className="max-w-[16rem] text-xs">{short(r.new_value)}</td>
                    <td className="whitespace-nowrap text-xs">{r.as_of ? istDate(r.as_of) : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>
    </div>
  );
}
