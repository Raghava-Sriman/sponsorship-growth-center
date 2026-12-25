// Display names for the team. The dataset (and every source row) keeps the original names; the app shows these.
// The table team_display_names in the database mirrors this list (a test keeps them equal).
export const DISPLAY_NAMES: { id: string; dataset: string; first: string; display: string }[] = [
  { id: 'T02', dataset: 'Kabir Shah', first: 'Kabir', display: 'Prem' },
  { id: 'T03', dataset: 'Meera Iyer', first: 'Meera', display: 'Russel' },
  { id: 'T01', dataset: 'Riya Kapoor', first: 'Riya', display: 'Sunitha' },
  { id: 'T05', dataset: 'Nisha Rao', first: 'Nisha', display: 'Sagar' },
];
export const HEAD_LABEL = 'Sponsorship head (you)';

const FULL = DISPLAY_NAMES.map((d) => [d.dataset, d.display] as const);
const FIRST = DISPLAY_NAMES.map((d) => [new RegExp('\\b' + d.first + '\\b', 'g'), d.display] as const);

// Plain names for the five 2026 initiatives. The ids (B1..B5) stay in the data; a visitor reads the name.
const INITIATIVE_NAMES: Record<string, string> = {
  B1: 'Payment terms', B2: '7-day proposal rule', B3: 'Warm introductions', B4: 'Add-ons', B5: 'Inbound data room',
};
export const initiativeName = (id: string, fallback: string = id) => INITIATIVE_NAMES[id] ?? fallback;

/** Older wording still held in seeded rows ("GHC ...", "Bet 2 ...") reads plainly. Safe to apply twice; bare ids are left alone. */
function plainWording(s: string): string {
  return s
    .replace(/\bGHC saw\b/g, 'Previous fest sponsorships saw')
    .replace(/\bGHC experience\b/g, 'previous fest sponsorship experience')
    .replace(/\bGHC(?: 20\d\d)?\b/g, 'previous fest')
    .replace(/\b([Bb])et ([1-5])\b(?: (?:Payment terms|7-day rule|Warm-intro engine|Outcome add-ons|Inbound data room))?/g,
      (_m, b: string, no: string) => (b === 'B' ? INITIATIVE_NAMES['B' + no] : INITIATIVE_NAMES['B' + no].toLowerCase()));
}

/** Replace dataset names with display names inside one string. */
export function displayText(s: string): string {
  let out = plainWording(s);
  out = out.replace(/\bOpportunities\b/g, 'Deals').replace(/\bopportunities\b/g, 'deals').replace(/\bOpportunity\b/g, 'Deal').replace(/\bopportunity\b/g, 'deal');
  out = out.replace(/\ban deal/g, 'a deal').replace(/\bAn deal/g, 'A deal');
  for (const [from, to] of FULL) if (out.includes(from)) out = out.split(from).join(to);
  for (const [re, to] of FIRST) out = out.replace(re, to);
  return out;
}

/** Walk any JSON-like value and replace dataset names in every string. Input is not mutated. */
export function displayDeep<T>(v: T): T {
  if (typeof v === 'string') return displayText(v) as unknown as T;
  if (Array.isArray(v)) return v.map(displayDeep) as unknown as T;
  if (v && typeof v === 'object') {
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) o[k] = displayDeep(x);
    return o as T;
  }
  return v;
}

export function datasetNameFor(display: string): string | null {
  return DISPLAY_NAMES.find((d) => d.display === display)?.dataset ?? null;
}

/** Search text that matches either name: "prem" and "kabir" both find the same person. */
export function searchable(s: string): string {
  let out = s.toLowerCase();
  for (const d of DISPLAY_NAMES) if (out.includes(d.display.toLowerCase())) out += ' ' + d.dataset.toLowerCase();
  for (const d of DISPLAY_NAMES) if (out.includes(d.first.toLowerCase())) out += ' ' + d.display.toLowerCase();
  return out;
}
