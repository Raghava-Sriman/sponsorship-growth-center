import { rpc } from '@/lib/server/db';
import { parseAsOf, istDate } from '@/lib/format';
import { Card, ErrorBox, Note, PageHeader, Pill, Sim, SimulatedBadge, TableWrap } from '@/components/ui';
import { DeliverableEditor } from '@/components/post';

export const dynamic = 'force-dynamic';
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const TONE: Record<string, 'good' | 'warn' | 'bad' | 'neutral'> = { 'proof logged': 'good', delivered: 'warn', pending: 'bad', upcoming: 'neutral' };

export default async function Deliverables({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const asOf = parseAsOf((await searchParams).asof);
  let rows: R[];
  try {
    rows = await rpc<R>('list_deliverables', { as_of: asOf });
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  const c = (s: string) => rows.filter((r) => r.shown_status === s).length;
  return (
    <div className="space-y-5">
      <PageHeader title="Deliverables proof log"
        subtitle={<>What each confirmed sponsor was promised and whether proof was logged, as of {istDate(asOf)}. The dataset has no deliverables, so every seeded row is simulated.</>}>
        <SimulatedBadge />
      </PageHeader>
      <Note tone="warn">Simulated rule: every 2025 sponsor gets a logo (due 5 Apr) and two social posts (due 10 Apr); cash sponsors also get a stall (12 Apr). Every 7th item is left pending and every 5th delivered without proof, so the log has gaps to chase. An edited row stops being simulated.</Note>
      <div className="flex flex-wrap gap-2 text-xs">
        {['proof logged', 'delivered', 'pending', 'upcoming'].map((s) => <Pill key={s} tone={TONE[s]}>{s}: {c(s)}<Sim /></Pill>)}
      </div>
      <Card title={`Deliverables (${rows.length})`}>
        <TableWrap>
          <table className="data">
            <thead><tr><th>Due</th><th>Sponsor</th><th>Deliverable</th><th>Status on {istDate(asOf)}</th><th>Owner</th><th>Update</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap text-xs">{istDate(r.due_date)}</td>
                  <td className="font-medium">{r.brand_name}</td>
                  <td>{r.item}</td>
                  <td><Pill tone={TONE[r.shown_status] ?? 'neutral'}>{r.shown_status}</Pill>{r.simulated && <Sim />}
                    {r.proof_note && <div className="text-[11px] text-muted">{r.proof_note}</div>}</td>
                  <td className="text-xs">{r.owner_name ?? '–'}</td>
                  <td><DeliverableEditor id={Number(r.id)} status={r.status} proof={r.proof_note} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Card>
    </div>
  );
}
