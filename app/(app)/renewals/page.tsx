import { rpc } from '@/lib/server/db';
import { parseAsOf, inr, istDate, label } from '@/lib/format';
import { Card, ErrorBox, Note, PageHeader, Pill, TableWrap } from '@/components/ui';
import { RenewalEditor } from '@/components/post';
import { AskButton } from '@/components/AskButton';

export const dynamic = 'force-dynamic';
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export default async function Renewals({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  parseAsOf((await searchParams).asof);
  let rows: R[];
  try {
    rows = await rpc<R>('get_renewals');
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  const count = (s: string) => rows.filter((r) => r.status === s).length;
  return (
    <div className="space-y-5">
      <PageHeader title="Renewal list"
        subtitle="The 2025 confirmed sponsors (standing confirmed at the end of the data, 20 Apr 2025) and their 2026 status. The 2026 status is app data you edit here; every change goes to the edit log." />
      <div className="flex flex-wrap gap-2 text-xs">
        {['not contacted', 'contacted', 'in talks', 'renewed', 'declined'].map((s) => <Pill key={s}>{s}: {count(s)}</Pill>)}
      </div>
      <Card title={`2025 sponsors (${rows.length})`} subtitle="Value is the 2025 confirmed value (reported, not cash). Activation = linked to an attendee campaign in 2025 (association only).">
        <TableWrap>
          <table className="data">
            <thead><tr><th>Brand</th><th>Segment</th><th>2025 deal</th><th className="r">2025 value</th><th>Owner</th><th>Last interaction</th><th>2026 status</th><th>Copilot</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.brand_id}>
                  <td className="font-medium">{r.brand_name}<div className="text-[11px] text-muted">{r.brand_id}</div></td>
                  <td>{r.industry}</td>
                  <td>{label(r.support_type)} {r.activation_linked && <Pill tone="info">activation</Pill>}</td>
                  <td className="r">{inr(r.value_2025_inr)}</td>
                  <td>{r.owner_name}</td>
                  <td className="text-xs">{istDate(r.last_interaction_at)}</td>
                  <td><RenewalEditor brandId={r.brand_id} status={r.status} note={r.note} /></td>
                  <td><AskButton q={`Draft an outreach email and proposal outline for ${r.brand_name}`} label="Draft outreach" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Card>
      <Note>Draft outreach asks SponsorOS Copilot to write a short email and a proposal outline from the brand&apos;s data. It never sends anything; guesses are tagged [A].</Note>
    </div>
  );
}
