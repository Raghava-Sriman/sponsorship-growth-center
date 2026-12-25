// Pure helpers for the free-tier guardrails (no server imports, so the unit tests can load them directly).

export const VISITOR_HOURLY_LIMIT = 20;

export const normaliseQuestion = (t: string) => t.toLowerCase().replace(/\[app note:[^\]]*\]/g, '').replace(/\s+/g, ' ').replace(/[?.!,;:'"]+/g, '').trim();

// A follow-up depends on the conversation ("and by value?", "create tasks for them"); a standalone question does not.
export function isFollowUp(q: string): boolean {
  const n = normaliseQuestion(q);
  if (n.split(' ').length <= 3) return true;
  return /^(and|what about|how about|also|then|same|those|them|that|it|this)\b/.test(n) || /\b(them|those|these|that one|it)\b/.test(n);
}

// Cache key parts: standalone questions ignore the conversation (so they hit the cache from any history, e.g. the tour or a
// suggested question); follow-ups include the previous user question they depend on.
export function cacheKeyParts(message: string, priorUserQuestions: string[], day: string, version: number | null, forced: string | null) {
  const prior = isFollowUp(message) ? priorUserQuestions.slice(-1).map(normaliseQuestion) : [];
  return { q: normaliseQuestion(message), prior, day, version, forced };
}

export function visitorLimitNote(n: number): string | null {
  return n > VISITOR_HOURLY_LIMIT
    ? `You have asked ${VISITOR_HOURLY_LIMIT} AI questions this hour, the per-visitor limit that keeps the free AI quota available for everyone. This answer shows the data only; suggested and repeated questions still get full answers from the cache.`
    : null;
}

// ---------- public demo guards ----------
// The demo has no login, so anything an anonymous visitor can call must be safe for the next visitor.

// Actions that change what every visitor sees (model inputs, budgets, campaigns) or wipe data. Off on a deployed site.
export const ADMIN_ACTIONS = new Set(['reset_demo', 'update_assumption', 'update_setting', 'update_threshold', 'update_initiative',
  'upsert_budget', 'upsert_cost', 'delete_cost', 'upsert_campaign']);

type Env = Record<string, string | undefined>;
export const isDeployed = (env: Env = process.env) => Boolean(env.VERCEL);

// PUBLIC_WRITES=off freezes every write. ALLOW_ADMIN_WRITES=true re-enables the admin actions on a deployment.
export function writeBlock(action: string, env: Env = process.env): string | null {
  if (env.PUBLIC_WRITES === 'off') return 'Editing is paused on this demo.';
  if (ADMIN_ACTIONS.has(action) && isDeployed(env) && env.ALLOW_ADMIN_WRITES !== 'true') return 'This setting is read-only on the public demo.';
  return null;
}

export const MAX_BODY_CHARS = 100_000;
const MAX_TITLE = 200;
const MAX_TEXT = 2000;
// Rejects oversized text anywhere in a request: titles and names are short, everything else is bounded.
export function oversized(v: unknown, key = '', depth = 0): boolean {
  if (typeof v === 'string') return v.length > (/title|name/i.test(key) ? MAX_TITLE : MAX_TEXT);
  if (depth > 6) return true;
  if (Array.isArray(v)) return v.length > 100 || v.some((x) => oversized(x, key, depth + 1));
  if (v && typeof v === 'object') return Object.entries(v).some(([k, x]) => oversized(x, k, depth + 1));
  return false;
}

export const WRITE_HOURLY_LIMIT = 120;
export const IP_QUESTION_LIMIT = 60; // higher than the per-browser limit: a campus or office can share one address

// The browser sends the whole history back, so old turns are dropped before it gets near the request cap.
export const MAX_HISTORY_CHARS = 300_000;
type Turn = { role?: string; parts?: { text?: unknown }[] };
export function trimHistory<T extends Turn>(turns: T[]): T[] {
  let out = turns;
  const isQuestion = (t: T) => t.role === 'user' && t.parts?.some((p) => typeof p.text === 'string');
  while (out.length && JSON.stringify(out).length > MAX_HISTORY_CHARS) {
    const next = out.findIndex((t, i) => i > 0 && isQuestion(t));
    out = next < 0 ? [] : out.slice(next);
  }
  return out;
}

export function clientIp(headers: Headers): string {
  return headers.get('x-real-ip') ?? headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'unknown';
}
