import { rpc } from '@/lib/server/db';
import { istDateTime } from '@/lib/format';
import { Card, ErrorBox, PageHeader, Pill, TableWrap } from '@/components/ui';
import { DatasetUpload } from '@/components/insights';

export const dynamic = 'force-dynamic';
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export default async function DataChecks() {
  let d;
  try {
    const [checks, imports] = await Promise.all([rpc<R>('get_data_checks'), rpc<R>('get_import_log')]);
    d = { checks, imports };
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  const { checks, imports } = d;
  const passed = checks.filter((c) => c.pass).length;
  return (
    <div className="space-y-5">
      <PageHeader title="Data checks" subtitle="Every trap in the dataset, how the app handles it, and a live pass/fail against hand-verified values." >
        <Pill tone={passed === checks.length ? 'good' : 'bad'}>{passed} of {checks.length} pass</Pill>
      </PageHeader>

      <Card title="Traps and live checks">
        <TableWrap>
          <table className="data">
            <thead><tr><th>Trap</th><th>How it is handled</th><th>Check</th><th>Expected (hand-verified)</th><th>Actual (live SQL)</th><th>Result</th></tr></thead>
            <tbody>
              {checks.map((c, i) => (
                <tr key={i}>
                  <td className="font-medium">{c.trap}</td><td className="text-xs text-muted">{c.how_handled}</td><td className="text-xs">{c.check_name}</td>
                  <td className="whitespace-nowrap">{c.expected}</td><td className="whitespace-nowrap font-semibold">{c.actual}</td>
                  <td>{c.pass ? <Pill tone="good">✓ pass</Pill> : <Pill tone="bad">✗ fail</Pill>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Card>

      <Card title="Last import" subtitle="What the loader did to each sheet: blank rows dropped (rows with an empty stable ID), duplicate IDs removed.">
        <TableWrap>
          <table className="data">
            <thead><tr><th>Table</th><th>Sheet</th><th className="r">Rows in sheet</th><th className="r">Blank rows dropped</th><th className="r">Rows with ID</th><th className="r">Duplicates removed</th><th className="r">Loaded</th></tr></thead>
            <tbody>
              {imports.map((r) => (
                <tr key={r.table_name}><td>{r.table_name}</td><td className="text-muted">{r.sheet}</td><td className="r">{r.rows_in_sheet}</td>
                  <td className="r">{r.blank_rows_dropped}</td><td className="r">{r.rows_with_id}</td>
                  <td className={`r ${r.duplicates_removed ? 'font-semibold text-warn' : ''}`}>{r.duplicates_removed}</td><td className="r font-semibold">{r.rows_loaded}</td></tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        {imports[0] && <p className="mt-2 text-[11px] text-muted">Source: {imports[0].source_file} · loaded {istDateTime(imports[0].loaded_at)} IST</p>}
      </Card>

      <Card title="Test with changed data" subtitle="Download the original workbook, change it, upload it: the app re-seeds with the same cleaning rules, re-runs these checks and shows what changed.">
        <DatasetUpload />
      </Card>
    </div>
  );
}
