import 'server-only';
import fs from 'node:fs';
import path from 'node:path';
import { insertRows, rpc } from './db';
// Same loader as the seed scripts: drops blank rows, dedupes on stable IDs, fails on conflicting duplicates.
import { readDataset } from '../../scripts/lib/dataset.mjs';

const LOAD_ORDER = ['read_me', 'field_guide', 'event', 'targets', 'brands', 'sponsor_contacts', 'sponsor_campaigns',
  'sponsor_interactions', 'brand_qualification', 'partner_opportunities', 'opportunity_history', 'sponsor_activations'];

export const ORIGINAL_DATASET = path.join(process.cwd(), 'data', 'Sponsor_Dataset.xlsx');

type Snapshot = Record<string, string | number>;

async function snapshot(): Promise<{ metrics: Snapshot; checks: { check: string; pass: boolean; actual: string }[] }> {
  const metrics: Snapshot = {};
  for (const d of ['2025-03-15', '2025-04-20']) {
    const [[t], [f]] = await Promise.all([rpc('get_targets', { as_of: d }), rpc('get_funnel', { as_of: d })]);
    metrics[`${d} confirmed`] = Number(t?.partnerships_actual ?? 0);
    metrics[`${d} target`] = Number(t?.partnerships_goal ?? 0);
    metrics[`${d} qualified`] = Number(t?.qualified_actual ?? 0);
    metrics[`${d} prospects`] = Number(f?.prospects ?? 0);
    metrics[`${d} opportunities`] = Number(f?.opportunities ?? 0);
    metrics[`${d} confirmed value (₹)`] = Number(f?.confirmed_value_inr ?? 0);
  }
  const imp = await rpc('get_import_log');
  for (const r of imp) metrics[`rows loaded: ${r.table_name}`] = Number(r.rows_loaded);
  const checks = (await rpc('get_data_checks')).map((c) => ({ check: `${c.trap}: ${c.check_name}`, pass: !!c.pass, actual: String(c.actual) }));
  return { metrics, checks };
}

async function load(source: Buffer | string, sourceName: string) {
  const { tables, report } = (await readDataset(source)) as unknown as {
    tables: Record<string, { columns: string[]; rows: Record<string, unknown>[] }>; report: Record<string, unknown>[];
  };
  await rpc('clear_all_data', {}, { actor: 'system (dataset load)' });
  for (const t of LOAD_ORDER) await insertRows(t, tables[t].columns, tables[t].rows);
  await rpc('record_import', { p_report: report, p_source: sourceName });
  await rpc('seed_app_data');
  return report;
}

export type ReseedResult = {
  ok: boolean; source: string; error?: string; restored?: boolean;
  report?: Record<string, unknown>[];
  changes: { metric: string; before: string | number; after: string | number }[];
  checks: { check: string; before: boolean | null; after: boolean; actual: string }[];
};

// Re-seeds every table from an uploaded workbook (or the original file). On failure, restores the original dataset.
export async function reseed(file: Buffer | null, fileName: string): Promise<ReseedResult> {
  const before = await snapshot().catch(() => ({ metrics: {} as Snapshot, checks: [] as { check: string; pass: boolean; actual: string }[] }));
  const sourceName = file ? `upload: ${fileName}` : 'data/Sponsor_Dataset.xlsx (original)';
  let report: Record<string, unknown>[] | undefined;
  try {
    report = await load(file ?? ORIGINAL_DATASET, sourceName);
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    let restored = false;
    if (file && fs.existsSync(ORIGINAL_DATASET)) {
      try { await load(ORIGINAL_DATASET, 'data/Sponsor_Dataset.xlsx (restored after a failed upload)'); restored = true; } catch { /* leave as is */ }
    }
    return { ok: false, source: sourceName, error, restored, changes: [], checks: [] };
  }
  const after = await snapshot();
  const keys = [...new Set([...Object.keys(before.metrics), ...Object.keys(after.metrics)])];
  const changes = keys.filter((k) => before.metrics[k] !== after.metrics[k])
    .map((k) => ({ metric: k, before: before.metrics[k] ?? '–', after: after.metrics[k] ?? '–' }));
  const checks = after.checks.map((c) => ({ check: c.check, before: before.checks.find((b) => b.check === c.check)?.pass ?? null, after: c.pass, actual: c.actual }));
  return { ok: true, source: sourceName, report, changes, checks };
}
