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

type Env = Record<string, string | undefined>;

export const isDeployed = (env: Env = process.env) => Boolean(env.VERCEL);

// PUBLIC_WRITES=off freezes every edit. Otherwise edits are safe to allow: they only ever change the visitor's own copy (lib/server/scope.ts).
export function writeBlock(env: Env = process.env): string | null {
  return env.PUBLIC_WRITES === 'off' ? 'Editing is paused on this demo.' : null;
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

// ---------- plain wording ----------
// Initiative codes (B1..B5) are internal ids; readers and the model get the plain names.
export const INITIATIVE_NAMES: Record<string, string> = {
  B1: 'payment terms', B2: '7-day proposal rule', B3: 'warm introductions', B4: 'add-ons', B5: 'inbound data room',
};
// Turns a code or a plain name (what a model passes back to propose_tasks) into the stored code.
export function initiativeCode(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim().toLowerCase().replace(/^the\s+/, '');
  if (t === 'target') return 'TARGET';
  if (/^b[1-5]$/.test(t)) return t.toUpperCase();
  const hit = [/^payment/, /^(7|seven)[- ]day/, /^warm/, /^(outcome[- ])?add[- ]?on/, /^inbound/].findIndex((re) => re.test(t));
  return hit < 0 ? null : `B${hit + 1}`;
}

const NAME_HINT = '(?:payment|7[- ]day|seven[- ]day|warm|outcome|add[- ]?on|inbound)';
const CODE_THEN_NAME_IN_BRACKETS = new RegExp(`\\b(?:(?:[Ii]nitiative|[Bb]et)[ \\t]+)?B[1-5][ \\t]*\\(([^()\\n]*${NAME_HINT}[^()\\n]*)\\)`, 'g');
const CODE_BEFORE_NAME = new RegExp(`\\b(?:(?:[Ii]nitiative|[Bb]et)[ \\t]+)?B[1-5][ \\t]*[:–—-][ \\t]*(?=(?:[Tt]he[ \\t]+)?(?:${NAME_HINT}|Payment|Warm|Outcome|Add|Inbound|Seven))`, 'g');
export function plainCodes(s: string): string {
  return s
    .replace(CODE_THEN_NAME_IN_BRACKETS, '$1')
    .replace(CODE_BEFORE_NAME, '')
    // "the 7-day rule (B2)": the name is already there, so the code in brackets goes.
    .replace(/[ \t]*\((?:(?:initiative|bet)[ \t]+)?(B[1-5])\)/gi, (m, code: string, at: number, all: string) => {
      const name = INITIATIVE_NAMES[code.toUpperCase()];
      return all.slice(Math.max(0, at - 40), at).toLowerCase().includes(name.split(' ')[0].replace(/s$/, '')) ? '' : ` (${name})`;
    })
    .replace(/\b(?:[Ii]nitiative|[Bb]et)[ \t]+(B[1-5])\b/g, (_m, code: string) => INITIATIVE_NAMES[code])
    .replace(/\bB[1-5]\b/g, (code) => INITIATIVE_NAMES[code]);
}

// Database rows still carry the old source label; it is replaced when read.
const PAST = 'previous fest sponsorship experience';
export function plainWording(s: string): string {
  return s
    .replace(/[ \t]*(?:\b(?:at|of|from)[ \t]+)?\b(?:IIT[ -]?Madras|IITM)\b/gi, '')
    .replace(/\bGHC effort model\b/g, `effort model from ${PAST}`)
    .replace(/\bGHC(?:[ \t]+20\d\d)?(?:[ \t]+(?:experience|records))?\b/g, (_m, at: number) => (at === 0 ? `P${PAST.slice(1)}` : PAST));
}

// A cleaned COPY of a tool result (every string value). The input is not touched: a task draft keeps its stored codes.
export function plainDeep<T>(v: T): T {
  if (typeof v === 'string') return plainCodes(plainWording(v)) as unknown as T;
  if (Array.isArray(v)) return v.map(plainDeep) as unknown as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plainDeep(x)])) as T;
  return v;
}

// One reply can arrive as several text parts that split a word or a tag, so they are joined with nothing between them.
// Draft bookkeeping (ids, status codes, initiative codes) is for the app, not the reader. Every rule stays inside one line.
export function replyText(parts: { text?: string; thought?: boolean }[]): string {
  const raw = parts.filter((p) => p.text && !p.thought).map((p) => p.text).join('')
    // a line that is only the draft's ID (with at most a status or a tag after it)
    .replace(/^[ \t]*(?:[-*][ \t]*)?\**draft[ _-]?id\b[ \t:*`]*(?:draft-[a-z0-9]+|the draft)?[`*. \t]*(?:\(status[^)\n]*\))?[ \t]*(?:\[[DAGS]\])?[ \t.]*(?:\n|$)/gim, '')
    .replace(/[ \t]*\(status:?[ \t]*`?DRAFT_NOT_SAVED`?\)/gi, '').replace(/\bDRAFT_NOT_SAVED\b/g, 'not saved')
    .replace(/[ \t]*\((?:draft(?:[ _-]?id)?:?[ \t]*|id:?[ \t]*)?\**`?\bdraft-(?=[a-z0-9]*\d)[a-z0-9]{6,}\b`?\**\)/gi, '')
    .replace(/`?\bdraft-(?=[a-z0-9]*\d)[a-z0-9]{6,}\b`?/g, 'the draft')
    .replace(/[ \t]*\((?:draft(?:[ _-]?id)?:?[ \t]*)?(?:the draft|not saved draft)(?:[ \t]*\[[DAGS]\])?\)/gi, '')
    .replace(/\b([Dd])raft(?:[ _-]?(?:ID|id):?)?[ \t]+the draft\b/g, (_m, d: string) => (d === 'D' ? 'The draft' : 'the draft'))
    .replace(/\b(the|a) the draft\b/gi, 'the draft');
  return plainCodes(plainWording(raw)).trim();
}

// ---------- streaming ----------
// Partial text is shown only as whole lines, cleaned exactly like the final reply.
export function lineStreamer(emit: (e: { delta: string } | { reset: true }) => void) {
  let raw = '';
  let sent = '';
  return (chunk: string) => {
    raw += chunk;
    const end = raw.lastIndexOf('\n');
    if (end < 0 || !chunk.includes('\n')) return;
    const clean = replyText([{ text: raw.slice(0, end) }]);
    if (clean === sent) return;
    if (clean.startsWith(sent)) emit({ delta: clean.slice(sent.length) });
    else { emit({ reset: true }); emit({ delta: clean }); }
    sent = clean;
  };
}

// Server-sent events: calls onData with the text after each "data:" until "[DONE]". Decoding is streamed, so a ₹ split in two stays whole.
export async function readSSE(body: ReadableStream<Uint8Array>, onData: (data: string) => void): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    buffer += done ? `${decoder.decode()}\n` : decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.startsWith('data:')) continue; // blank lines, ": keep-alive" comments, event names
      const data = line.slice(5).trim();
      if (data === '[DONE]') { void reader.cancel().catch(() => {}); return; }
      if (data) onData(data);
    }
    if (done) return;
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
// OpenAI-compatible stream chunks -> the same JSON a non-streaming call returns. A stream with no finish_reason was cut off.
export async function collectOpenAIStream(body: ReadableStream<Uint8Array>, onText: (t: string) => void) {
  let content = '';
  let finish: string | null = null;
  let error: unknown = null;
  const calls: { id?: string; function: { name: string; arguments: string } }[] = [];
  await readSSE(body, (data) => {
    const j = JSON.parse(data) as any;
    if (j.error) { error = j.error; return; }
    const choice = j.choices?.[0];
    const d = choice?.delta;
    if (typeof d?.content === 'string' && d.content) { content += d.content; onText(d.content); }
    for (const t of d?.tool_calls ?? []) {
      const c = (calls[t.index ?? 0] ??= { function: { name: '', arguments: '' } });
      if (t.id) c.id = t.id;
      c.function.name += t.function?.name ?? '';
      c.function.arguments += t.function?.arguments ?? '';
    }
    if (choice?.finish_reason) finish = choice.finish_reason;
  });
  if (error) return { error };
  if (!finish) return { error: { message: 'stream ended early' } };
  return { choices: [{ message: { content: content || null, ...(calls.length ? { tool_calls: calls.filter(Boolean) } : {}) }, finish_reason: finish }] };
}

// Gemini streamGenerateContent chunks -> the same JSON generateContent returns. Thought text is kept in the parts but never emitted.
export async function collectGeminiStream(body: ReadableStream<Uint8Array>, onText: (t: string) => void) {
  const parts: any[] = [];
  let finishReason: string | undefined;
  let promptFeedback: any;
  await readSSE(body, (data) => {
    const j = JSON.parse(data) as any;
    if (j.error) throw new Error(`stream error ${j.error.code ?? ''}: ${String(j.error.message ?? '').slice(0, 160)}`);
    promptFeedback = j.promptFeedback ?? promptFeedback;
    const cand = j.candidates?.[0];
    finishReason = cand?.finishReason ?? finishReason;
    for (const p of cand?.content?.parts ?? []) {
      if (typeof p.text === 'string' && !p.thought) onText(p.text);
      const last = parts[parts.length - 1];
      if (typeof p.text === 'string' && typeof last?.text === 'string' && Boolean(p.thought) === Boolean(last.thought)) {
        last.text += p.text;
        if (p.thoughtSignature) last.thoughtSignature = p.thoughtSignature;
      } else parts.push({ ...p });
    }
  });
  if (!finishReason && !promptFeedback?.blockReason) throw new Error('stream ended early');
  return { candidates: [{ content: { parts }, finishReason }], promptFeedback };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// ---------- time limits and provider health ----------
// The live order: Groq answers fastest, so it goes first; a rejected key fails in well under a second and is then skipped.
export const CHAT_ORDER = ['groq', 'gemini', 'gemini2', 'openrouter'] as const;

// How long a provider is left alone after a failure.
export function cooldownMs(kind: string, status?: number, message = ''): number {
  if (status === 401 || status === 403 || kind === 'config') return 10 * 60_000;
  if (/free-models-per-day/i.test(message)) return 60 * 60_000; // account-wide; a single model's daily limit is tracked per model
  if (status === 429 || kind === 'quota') return 60_000;
  if (kind === 'malformed') return 0;
  return 30_000;
}
export const keyRejected = (kind: string, status?: number) => status === 401 || status === 403 || kind === 'config';

// Healthy providers first, then the ones resting after a slow or busy answer (last resort). Rejected keys are left out unless nothing else is left.
export function healthyOrder<T>(order: readonly T[], down: Map<T, { until: number; rejected: boolean }>, now = Date.now()): T[] {
  const resting = (p: T) => (down.get(p)?.until ?? 0) > now;
  const out = [...order.filter((p) => !resting(p)), ...order.filter((p) => resting(p) && !down.get(p)!.rejected)];
  return out.length ? out : [...order];
}

// The promise's value, or the fallback once `ms` has passed or it fails.
export function within<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(fallback), Math.max(0, ms));
    p.then((v) => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(fallback); });
  });
}

// An abort signal for one call: fires if nothing arrives in `firstMs`, if a stream then goes quiet (touch), or if the parent aborts.
export function idleAbort(parent: AbortSignal | undefined, firstMs: number) {
  const c = new AbortController();
  let own = false;
  const fire = () => { own = true; c.abort(new DOMException('no answer in time', 'TimeoutError')); };
  let timer = setTimeout(fire, firstMs);
  const onParent = () => c.abort(parent!.reason);
  if (parent?.aborted) onParent(); else parent?.addEventListener('abort', onParent, { once: true });
  return {
    signal: c.signal,
    timedOut: () => own,
    touch: (ms: number) => { clearTimeout(timer); timer = setTimeout(fire, ms); },
    done: () => { clearTimeout(timer); parent?.removeEventListener('abort', onParent); },
  };
}
