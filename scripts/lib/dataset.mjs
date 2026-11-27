// Reads data/Sponsor_Dataset.xlsx into plain row objects, one array per table.
// Rules applied here (see README "Data rules"):
//  - original column names are kept
//  - rows whose stable ID is empty are dropped (every sheet has trailing blank rows)
//  - rows are deduplicated on the stable ID; a repeated ID with a DIFFERENT payload is an error
//  - Excel datetimes are naive IST values; they are emitted as ISO strings with +05:30
import ExcelJS from 'exceljs';

// sheet name -> [table name, stable id column(s)]
export const SHEETS = {
  'Read me': ['read_me', ['topic', 'description']],
  'Field guide': ['field_guide', ['source_table', 'field']],
  Event: ['event', ['event_name']],
  Targets: ['targets', ['target_version']],
  Brands: ['brands', ['brand_id']],
  'Sponsor contacts': ['sponsor_contacts', ['contact_id']],
  'Sponsor campaigns': ['sponsor_campaigns', ['sponsor_campaign_id']],
  'Sponsor interactions': ['sponsor_interactions', ['interaction_id']],
  'Brand qualification': ['brand_qualification', ['history_id']],
  'Partner opportunities': ['partner_opportunities', ['opportunity_id']],
  'Opportunity history': ['opportunity_history', ['history_id']],
  'Sponsor activations': ['sponsor_activations', ['activation_id']],
};

const pad = (n) => String(n).padStart(2, '0');
function istString(d) {
  // ExcelJS returns the naive Excel value labelled as UTC. Round to the second.
  const t = new Date(Math.round(d.getTime() / 1000) * 1000);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}T${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}:${pad(t.getUTCSeconds())}+05:30`;
}

function cellValue(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return istString(v);
  if (typeof v === 'object') {
    if ('result' in v) return cellValue(v.result);
    if ('richText' in v) return v.richText.map((p) => p.text).join('');
    if ('text' in v) return v.text;
  }
  if (typeof v === 'string') {
    const s = v.trim();
    return s === '' ? null : s;
  }
  return v;
}

// Attendee workbook (data/Attendee_Dataset.xlsx): only the sheets the audience card needs, same cleaning rules.
// Check-ins repeat 20 event_ids as exact copies (import retries); dedupe on event_id like every other stable ID.
export const ATTENDEE_SHEETS = {
  Targets: ['att_targets', ['target_version']],
  People: ['att_people', ['person_id']],
  Registrations: ['att_registrations', ['registration_id']],
  'Check-ins': ['att_checkins', ['event_id']],
};

// source: a file path, or a Buffer/ArrayBuffer (uploaded workbook)
export async function readDataset(source) {
  return readSheets(source, SHEETS);
}
export async function readAttendee(source) {
  return readSheets(source, ATTENDEE_SHEETS);
}

async function readSheets(source, sheets) {
  const wb = new ExcelJS.Workbook();
  if (typeof source === 'string') await wb.xlsx.readFile(source);
  else await wb.xlsx.load(source);
  const out = {};
  const report = [];
  for (const [sheetName, [table, idCols]] of Object.entries(sheets)) {
    const ws = wb.getWorksheet(sheetName);
    if (!ws) throw new Error(`Sheet missing: ${sheetName}`);
    const header = ws.getRow(1).values.slice(1).map((h) => String(h).trim());
    const rows = [];
    let raw = 0;
    let nonEmpty = 0;
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      if (n > 1) nonEmpty++;
      if (n === 1) return;
      const obj = {};
      header.forEach((h, i) => (obj[h] = cellValue(row.getCell(i + 1).value)));
      if (idCols.some((c) => obj[c] === null || obj[c] === undefined)) return; // blank / trailing row
      raw++;
      rows.push(obj);
    });
    const seen = new Map();
    for (const r of rows) {
      const key = idCols.map((c) => r[c]).join('||');
      if (seen.has(key)) {
        if (JSON.stringify(seen.get(key)) !== JSON.stringify(r)) {
          throw new Error(`${table}: id ${key} repeats with a different payload`);
        }
        continue;
      }
      seen.set(key, r);
    }
    out[table] = { columns: header, rows: [...seen.values()] };
    const rowsInSheet = Math.max(ws.rowCount - 1, nonEmpty);
    report.push({
      table, sheet: sheetName, rows_in_sheet: rowsInSheet, blank_rows_dropped: rowsInSheet - raw,
      rows_with_id: raw, duplicates_removed: raw - seen.size, after_dedupe: seen.size,
    });
  }
  return { tables: out, report };
}
