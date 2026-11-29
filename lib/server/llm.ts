// Provider layer for the chatbot: Gemini key 1 -> Gemini key 2 -> OpenRouter -> Groq -> data-only mode.
// Pure helpers only (no imports) so tests/llm.test.mjs can load this file directly under Node.
// The neutral conversation format is Gemini's Content[] (what the browser keeps); OpenAI-compatible providers
// get it converted on every call, so a follow-up question can land on a different provider than the last one.

// 'gemini' = the first Gemini key (alias gemini-1), 'gemini2' = the second (alias gemini-2). Each key has its own free quota and its own
// daily budget counter, keyed by the alias below (never by the key).
export type Provider = 'gemini' | 'gemini2' | 'groq' | 'openrouter';
export const PROVIDER_ORDER: Provider[] = ['gemini', 'gemini2', 'openrouter', 'groq'];
export const isGemini = (p: string): boolean => p === 'gemini' || p === 'gemini2';
export const budgetAlias = (p: string): string => (p === 'gemini' ? 'gemini-1' : p === 'gemini2' ? 'gemini-2' : p);
export const geminiKeyEnv = (p: string): string => (p === 'gemini2' ? 'GEMINI_API_KEY_2' : 'GEMINI_API_KEY');
// What the reply footer shows: which provider and which key answered.
export const providerLabel = (p: string | null | undefined): string => (p === 'gemini' ? 'Gemini · key 1' : p === 'gemini2' ? 'Gemini · key 2' : p === 'openrouter' ? 'OpenRouter' : p === 'groq' ? 'Groq' : p ? String(p) : '');
export const UNAVAILABLE_MESSAGE = 'SponsorOS Copilot is unavailable right now; the dashboard numbers are unaffected.';
export const CALL_TIMEOUT_MS = Number(process.env.PROVIDER_TIMEOUT_MS) || 20000;

export type GPart = { text?: string; functionCall?: { name: string; args?: Record<string, unknown> }; functionResponse?: unknown; thoughtSignature?: string; thought?: boolean };
export type GContent = { role: 'user' | 'model'; parts: GPart[] };
export type Decl = { name: string; description?: string; parameters?: unknown };

// ---------- errors ----------
// kind: quota = HTTP 429 (or a daily-quota message); error = 5xx, timeout, network, other HTTP failures; malformed = bad tool call; config = key missing.
export class ProviderError extends Error {
  kind: 'quota' | 'error' | 'malformed' | 'config';
  status?: number;
  constructor(kind: 'quota' | 'error' | 'malformed' | 'config', message: string, status?: number) {
    super(message);
    this.kind = kind;
    this.status = status;
  }
}
export const classifyHttp = (status: number): 'quota' | 'error' => (status === 429 ? 'quota' : 'error');

// ---------- tool declarations: Gemini -> OpenAI ----------
const lowerTypes = (s: unknown): unknown => {
  if (Array.isArray(s)) return s.map(lowerTypes);
  if (s && typeof s === 'object') {
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(s as Record<string, unknown>)) o[k] = k === 'type' && typeof v === 'string' ? v.toLowerCase() : lowerTypes(v);
    return o;
  }
  return s;
};
export function toOpenAITools(decls: Decl[]) {
  return decls.map((d) => ({
    type: 'function' as const,
    function: { name: d.name, description: d.description ?? '', parameters: lowerTypes(d.parameters ?? { type: 'OBJECT', properties: {} }) },
  }));
}

// ---------- history: Gemini Content[] -> OpenAI messages ----------
type OAIMessage = { role: 'system' | 'user' | 'assistant' | 'tool'; content?: string | null; tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[]; tool_call_id?: string };

export function toOpenAIMessages(system: string, contents: GContent[]): OAIMessage[] {
  const out: OAIMessage[] = [{ role: 'system', content: system }];
  let n = 0;
  let pending: { id: string; name: string }[] = []; // calls of the last model turn, answered by the next user turn (matched by name, then order)
  for (const c of contents) {
    const parts = c.parts ?? [];
    if (c.role === 'model') {
      const text = parts.filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join('\n');
      const calls = parts.filter((p) => p.functionCall).map((p) => ({ id: `call_${++n}`, name: p.functionCall!.name, args: p.functionCall!.args ?? {} }));
      pending = calls.map((x) => ({ id: x.id, name: x.name }));
      const m: OAIMessage = { role: 'assistant', content: text || null };
      if (calls.length) m.tool_calls = calls.map((x) => ({ id: x.id, type: 'function', function: { name: x.name, arguments: JSON.stringify(x.args) } }));
      if (m.content || m.tool_calls) out.push(m);
    } else {
      for (const p of parts.filter((x) => x.functionResponse)) {
        const fr = p.functionResponse as { name: string; response: unknown };
        const i = pending.findIndex((x) => x.name === fr.name);
        const id = i >= 0 ? pending.splice(i, 1)[0].id : `call_orphan_${++n}`;
        out.push({ role: 'tool', tool_call_id: id, content: JSON.stringify(fr.response) });
      }
      const text = parts.filter((p) => typeof p.text === 'string').map((p) => p.text).join('\n');
      if (text) out.push({ role: 'user', content: text });
    }
  }
  return out;
}

// ---------- reply: OpenAI assistant message -> Gemini parts ----------
export function fromOpenAIMessage(msg: { content?: string | null; tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[] } | undefined, toolNames: Set<string>): GPart[] {
  if (!msg) throw new ProviderError('error', 'empty response');
  const parts: GPart[] = [];
  const calls = msg.tool_calls ?? [];
  for (const tc of calls) {
    const name = tc.function?.name ?? '';
    if (!toolNames.has(name)) throw new ProviderError('malformed', `unknown tool "${name.slice(0, 60)}"`);
    let args: unknown = {};
    const raw = tc.function?.arguments;
    if (typeof raw === 'string' && raw.trim()) {
      try { args = JSON.parse(raw); } catch { throw new ProviderError('malformed', `tool call ${name}: arguments are not valid JSON`); }
    } else if (raw && typeof raw === 'object') args = raw;
    if (args === null || typeof args !== 'object' || Array.isArray(args)) throw new ProviderError('malformed', `tool call ${name}: arguments are not an object`);
    parts.push({ functionCall: { name, args: args as Record<string, unknown> } });
  }
  const text = typeof msg.content === 'string' ? msg.content.trim() : '';
  if (text && !calls.length) parts.unshift({ text });
  return parts;
}

// ---------- OpenAI-compatible call ----------
export type OAIConfig = { baseUrl: string; key: string; model: string; headers?: Record<string, string>; timeoutMs?: number; fetchImpl?: typeof fetch };
// Remaining-quota hints go to the server log in development only (or with CHAT_DEBUG=1), never to the UI.
export const devLog = (...a: unknown[]) => { if (process.env.NODE_ENV !== 'production' || process.env.CHAT_DEBUG) console.log('[chat:dev]', ...a); };
export function quotaHint(provider: string, model: string, headers: Headers) {
  const pick = (k: string) => headers.get(k);
  const hint = ['x-ratelimit-remaining-requests', 'x-ratelimit-remaining-tokens', 'x-ratelimit-remaining', 'x-ratelimit-reset-requests']
    .map((k) => (pick(k) ? `${k.replace('x-ratelimit-', '')}=${pick(k)}` : null)).filter(Boolean).join(' ');
  devLog(`${provider} ${model} quota: ${hint || 'no rate-limit headers'}`);
}

export async function openAIComplete(cfg: OAIConfig, body: { messages: OAIMessage[]; tools: unknown[]; toolChoice: 'required' | 'auto' | 'none' }) {
  const f = cfg.fetchImpl ?? fetch;
  const make = (toolChoice: string) => JSON.stringify({ model: cfg.model, messages: body.messages, tools: body.tools, tool_choice: toolChoice, temperature: 0.2, stream: false });
  const post = async (payload: string) => {
    try {
      return await f(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.key}`, ...(cfg.headers ?? {}) },
        body: payload, signal: AbortSignal.timeout(cfg.timeoutMs ?? CALL_TIMEOUT_MS),
      });
    } catch (e) {
      throw new ProviderError('error', `${cfg.model}: ${e instanceof Error && /timeout|abort/i.test(e.name) ? 'timeout' : 'network error'}`);
    }
  };
  let res = await post(make(body.toolChoice));
  let text = '';
  if (!res.ok) {
    text = await res.text();
    // Some free models reject tool_choice "required": retry once with "auto".
    if (res.status === 400 && body.toolChoice === 'required' && /tool_choice|required/i.test(text) && !/tool_use_failed/i.test(text)) {
      res = await post(make('auto'));
      text = res.ok ? '' : await res.text();
    }
  }
  quotaHint(cfg.baseUrl.includes('groq') ? 'groq' : 'openrouter', cfg.model, res.headers);
  if (!res.ok) throw new ProviderError(classifyHttp(res.status), `${cfg.model} ${res.status}: ${text.slice(0, 160)}`, res.status);
  let j: { choices?: { message?: { content?: string | null; tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[] }; finish_reason?: string }[]; error?: { message?: string; code?: number } };
  try { j = await res.json(); } catch { throw new ProviderError('error', `${cfg.model}: response was not JSON`); }
  if (j.error) throw new ProviderError(j.error.code === 429 ? 'quota' : 'error', `${cfg.model}: ${String(j.error.message ?? 'error').slice(0, 160)}`, Number(j.error.code) || undefined);
  const msg = j.choices?.[0]?.message;
  if (!msg) throw new ProviderError('error', `${cfg.model}: no choices returned`);
  return msg;
}

// ---------- model selection from the live lists ----------
const GROQ_PREFERRED = ['llama-3.3-70b-versatile', 'openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'meta-llama/llama-4-scout-17b-16e-instruct', 'qwen/qwen3-32b', 'llama-3.1-8b-instant'];
const GROQ_EXCLUDE = /whisper|tts|orpheus|guard|safeguard|embed|distil-whisper|prompt-guard|compound|allam/i;
export function pickGroqModels(list: { id: string; active?: boolean }[], max = 3): string[] {
  const ids = list.filter((m) => m.active !== false && !GROQ_EXCLUDE.test(m.id)).map((m) => m.id);
  const ranked = [...GROQ_PREFERRED.filter((p) => ids.includes(p)), ...ids.filter((i) => !GROQ_PREFERRED.includes(i))];
  return ranked.slice(0, max);
}
export const GROQ_FALLBACK_MODELS = ['llama-3.3-70b-versatile', 'openai/gpt-oss-120b'];

type ORModel = { id: string; context_length?: number; pricing?: { prompt?: string | number; completion?: string | number }; supported_parameters?: string[] };
const OR_PREFERENCE = [/llama-3\.3-70b/i, /gpt-oss-120b/i, /qwen3.*(235|next|coder)/i, /gemma-?3?-?27b/i, /gpt-oss-20b/i, /llama-4/i, /mistral/i, /glm/i, /nemotron/i];
export function pickOpenRouterModels(list: ORModel[], max = 3): string[] {
  const free = list.filter((m) => (m.id.endsWith(':free') || (Number(m.pricing?.prompt) === 0 && Number(m.pricing?.completion) === 0)) && (m.supported_parameters ?? []).includes('tools'));
  const score = (m: ORModel) => { const i = OR_PREFERENCE.findIndex((re) => re.test(m.id)); return i < 0 ? 99 : i; };
  free.sort((a, b) => score(a) - score(b) || (b.context_length ?? 0) - (a.context_length ?? 0) || a.id.localeCompare(b.id));
  return free.slice(0, max).map((m) => m.id);
}
export const OPENROUTER_FALLBACK_MODELS = ['meta-llama/llama-3.3-70b-instruct:free', 'openai/gpt-oss-120b:free'];

// ---------- fallback driver ----------
export type Failure = { provider: Provider; kind: ProviderError['kind']; message: string };
// Runs the WHOLE question on each provider in order; the first that completes wins. Never mixes providers inside one answer.
export async function runFallback<T>(order: Provider[], run: (p: Provider) => Promise<T>, onFailure?: (f: Failure) => void): Promise<{ provider: Provider; value: T; failures: Failure[] } | { provider: null; value: null; failures: Failure[] }> {
  const failures: Failure[] = [];
  for (const provider of order) {
    try {
      return { provider, value: await run(provider), failures };
    } catch (e) {
      const f: Failure = { provider, kind: e instanceof ProviderError ? e.kind : 'error', message: e instanceof Error ? e.message : String(e) };
      failures.push(f);
      onFailure?.(f);
    }
  }
  return { provider: null, value: null, failures };
}
export const allQuota = (failures: Failure[]) => failures.length > 0 && failures.every((f) => f.kind === 'quota');
