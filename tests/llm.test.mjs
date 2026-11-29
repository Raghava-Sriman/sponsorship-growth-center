// Unit tests for the provider layer (lib/server/llm.ts): converters, model pickers and the fallback driver. No network.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  ProviderError, toOpenAITools, toOpenAIMessages, fromOpenAIMessage, openAIComplete, pickGroqModels, pickOpenRouterModels,
  runFallback, allQuota, classifyHttp, PROVIDER_ORDER, UNAVAILABLE_MESSAGE, budgetAlias, providerLabel, geminiKeyEnv,
} from '../lib/server/llm.ts';
import { compactSystemPrompt, toolNamesForQuestion } from '../lib/server/slim.ts';

const DECLS = [{
  name: 'get_funnel', description: 'Funnel',
  parameters: { type: 'OBJECT', properties: { as_of: { type: 'STRING' }, days: { type: 'INTEGER' }, tasks: { type: 'ARRAY', items: { type: 'OBJECT', properties: { title: { type: 'STRING' } } } } }, required: ['as_of'] },
}];
const NAMES = new Set(['get_funnel']);

describe('tool declarations: Gemini -> OpenAI', () => {
  test('types are lower-cased recursively, required kept', () => {
    const [t] = toOpenAITools(DECLS);
    assert.equal(t.type, 'function');
    assert.equal(t.function.name, 'get_funnel');
    assert.equal(t.function.parameters.type, 'object');
    assert.equal(t.function.parameters.properties.days.type, 'integer');
    assert.equal(t.function.parameters.properties.tasks.items.type, 'object');
    assert.equal(t.function.parameters.properties.tasks.items.properties.title.type, 'string');
    assert.deepEqual(t.function.parameters.required, ['as_of']);
  });
  test('a tool without parameters gets an empty object schema', () => {
    assert.deepEqual(toOpenAITools([{ name: 'x' }])[0].function.parameters, { type: 'object', properties: {} });
  });
});

describe('history: Gemini Content[] -> OpenAI messages', () => {
  const history = [
    { role: 'user', parts: [{ text: 'How many confirmed?' }] },
    { role: 'model', parts: [{ functionCall: { name: 'get_funnel', args: { as_of: '2025-03-15' } }, thoughtSignature: 'sig' }] },
    { role: 'user', parts: [{ functionResponse: { name: 'get_funnel', response: { result: { confirmed: 17 } } } }] },
    { role: 'model', parts: [{ text: 'hidden thought', thought: true }, { text: '17 confirmed.' }] },
    { role: 'user', parts: [{ text: 'and by value?' }] },
  ];
  const m = toOpenAIMessages('SYS', history);
  test('system first, then user / assistant tool_calls / tool / assistant / user', () => {
    assert.deepEqual(m.map((x) => x.role), ['system', 'user', 'assistant', 'tool', 'assistant', 'user']);
    assert.equal(m[0].content, 'SYS');
  });
  test('tool call and its result share an id; arguments are a JSON string', () => {
    assert.equal(m[2].tool_calls[0].id, m[3].tool_call_id);
    assert.deepEqual(JSON.parse(m[2].tool_calls[0].function.arguments), { as_of: '2025-03-15' });
    assert.deepEqual(JSON.parse(m[3].content), { result: { confirmed: 17 } });
  });
  test('thought parts are dropped; thought signatures never leak', () => {
    assert.equal(m[4].content, '17 confirmed.');
    assert.ok(!JSON.stringify(m).includes('sig'));
  });
  test('parallel calls are matched to results by name and order', () => {
    const h = [
      { role: 'user', parts: [{ text: 'q' }] },
      { role: 'model', parts: [{ functionCall: { name: 'a', args: {} } }, { functionCall: { name: 'b', args: {} } }] },
      { role: 'user', parts: [{ functionResponse: { name: 'b', response: 2 } }, { functionResponse: { name: 'a', response: 1 } }] },
    ];
    const out = toOpenAIMessages('S', h);
    const calls = out[2].tool_calls;
    assert.equal(out[3].tool_call_id, calls[1].id); // b first
    assert.equal(out[4].tool_call_id, calls[0].id);
  });
});

describe('reply: OpenAI message -> Gemini parts', () => {
  test('valid tool call becomes a functionCall part', () => {
    const parts = fromOpenAIMessage({ content: null, tool_calls: [{ id: 'c1', function: { name: 'get_funnel', arguments: '{"as_of":"2025-03-15"}' } }] }, NAMES);
    assert.deepEqual(parts, [{ functionCall: { name: 'get_funnel', args: { as_of: '2025-03-15' } } }]);
  });
  test('empty arguments mean no arguments', () => {
    assert.deepEqual(fromOpenAIMessage({ tool_calls: [{ function: { name: 'get_funnel', arguments: '' } }] }, NAMES)[0].functionCall.args, {});
  });
  test('plain text answer', () => {
    assert.deepEqual(fromOpenAIMessage({ content: ' 17 confirmed. ' }, NAMES), [{ text: '17 confirmed.' }]);
  });
  test('malformed: invalid JSON, unknown tool, non-object arguments', () => {
    for (const tc of [{ function: { name: 'get_funnel', arguments: '{"as_of":' } }, { function: { name: 'nope', arguments: '{}' } }, { function: { name: 'get_funnel', arguments: '[1]' } }]) {
      assert.throws(() => fromOpenAIMessage({ tool_calls: [tc] }, NAMES), (e) => e instanceof ProviderError && e.kind === 'malformed');
    }
  });
});

describe('http classification and the OpenAI call', () => {
  test('429 is quota; 5xx and other statuses are errors', () => {
    assert.equal(classifyHttp(429), 'quota');
    assert.equal(classifyHttp(503), 'error');
    assert.equal(classifyHttp(401), 'error');
  });
  const cfg = (fetchImpl) => ({ baseUrl: 'http://x', key: 'k', model: 'm', fetchImpl });
  const body = { messages: [], tools: [], toolChoice: 'required' };
  test('429 -> quota ProviderError, 500 -> error, network failure -> error', async () => {
    await assert.rejects(openAIComplete(cfg(async () => new Response('rate', { status: 429 })), body), (e) => e.kind === 'quota');
    await assert.rejects(openAIComplete(cfg(async () => new Response('boom', { status: 500 })), body), (e) => e.kind === 'error' && e.status === 500);
    await assert.rejects(openAIComplete(cfg(async () => { throw new TypeError('fetch failed'); }), body), (e) => e.kind === 'error');
  });
  test('a timeout is an error (call aborted after timeoutMs)', async () => {
    // A real fetch keeps the event loop alive on its socket; the fake holds a timer instead (AbortSignal.timeout timers are unref'd).
    const slow = (_u, init) => new Promise((_res, rej) => {
      const keep = setTimeout(() => {}, 5000);
      init.signal.addEventListener('abort', () => { clearTimeout(keep); rej(new DOMException('aborted', 'TimeoutError')); });
    });
    await assert.rejects(openAIComplete({ ...cfg(slow), timeoutMs: 30 }, body), (e) => e.kind === 'error' && /timeout/.test(e.message));
  });
  test('tool_choice "required" rejected with 400 retries once with "auto"', async () => {
    const seen = [];
    const f = async (_u, init) => {
      const b = JSON.parse(init.body); seen.push(b.tool_choice);
      return b.tool_choice === 'required' ? new Response('tool_choice required is not supported', { status: 400 }) : Response.json({ choices: [{ message: { content: 'ok' } }] });
    };
    const msg = await openAIComplete(cfg(f), body);
    assert.deepEqual(seen, ['required', 'auto']);
    assert.equal(msg.content, 'ok');
  });
});

describe('model pickers (live lists)', () => {
  test('Groq: skips whisper / guard / tts, prefers the tool-capable preference list, keeps order', () => {
    const list = [{ id: 'whisper-large-v3' }, { id: 'meta-llama/llama-guard-4-12b' }, { id: 'llama-3.1-8b-instant' }, { id: 'openai/gpt-oss-120b' }, { id: 'llama-3.3-70b-versatile' }, { id: 'canopylabs/orpheus-v1-english' }];
    assert.deepEqual(pickGroqModels(list, 3), ['llama-3.3-70b-versatile', 'openai/gpt-oss-120b', 'llama-3.1-8b-instant']);
  });
  test('Groq: inactive models are dropped', () => {
    assert.deepEqual(pickGroqModels([{ id: 'llama-3.3-70b-versatile', active: false }, { id: 'openai/gpt-oss-20b', active: true }]), ['openai/gpt-oss-20b']);
  });
  test('OpenRouter: only free models that list "tools"; preference order then context length', () => {
    const list = [
      { id: 'a/paid-model', pricing: { prompt: '0.001', completion: '0.002' }, supported_parameters: ['tools'] },
      { id: 'b/free-no-tools:free', pricing: { prompt: '0', completion: '0' }, supported_parameters: ['temperature'] },
      { id: 'meta-llama/llama-3.3-70b-instruct:free', pricing: { prompt: '0', completion: '0' }, supported_parameters: ['tools', 'tool_choice'], context_length: 65536 },
      { id: 'z/other:free', pricing: { prompt: '0', completion: '0' }, supported_parameters: ['tools'], context_length: 262144 },
      { id: 'y/other:free', pricing: { prompt: '0', completion: '0' }, supported_parameters: ['tools'], context_length: 8192 },
    ];
    assert.deepEqual(pickOpenRouterModels(list, 3), ['meta-llama/llama-3.3-70b-instruct:free', 'z/other:free', 'y/other:free']);
  });
});

describe('fallback driver', () => {
  const fail = (kind, msg = 'x') => async () => { throw new ProviderError(kind, msg); };
  test('order is Gemini key 1, Gemini key 2, OpenRouter, Groq (then data-only mode)', () => assert.deepEqual(PROVIDER_ORDER, ['gemini', 'gemini2', 'openrouter', 'groq']));
  test('aliases and footer labels: the budget alias is gemini-1 / gemini-2 (never the key); the footer says which key answered', () => {
    assert.deepEqual(['gemini', 'gemini2', 'openrouter', 'groq'].map(budgetAlias), ['gemini-1', 'gemini-2', 'openrouter', 'groq']);
    assert.deepEqual(['gemini', 'gemini2', 'openrouter', 'groq'].map(providerLabel), ['Gemini · key 1', 'Gemini · key 2', 'OpenRouter', 'Groq']);
    assert.deepEqual(['gemini', 'gemini2', 'openrouter'].map(geminiKeyEnv), ['GEMINI_API_KEY', 'GEMINI_API_KEY_2', 'GEMINI_API_KEY']);
  });
  test('key 1 fails (429, 5xx, timeout, auth) -> key 2 answers; the whole question reruns on key 2 only', async () => {
    for (const kind of ['quota', 'error', 'malformed', 'config']) {
      const runs = [];
      const r = await runFallback(PROVIDER_ORDER, async (p) => { runs.push(p); if (p === 'gemini') throw new ProviderError(kind, 'x'); return { answeredBy: p }; });
      assert.equal(r.provider, 'gemini2', kind);
      assert.deepEqual(runs, ['gemini', 'gemini2']);
      assert.deepEqual(r.value, { answeredBy: 'gemini2' });
    }
  });
  test('key 1 and key 2 fail -> OpenRouter; then OpenRouter fails -> Groq; then Groq fails -> data-only (no provider)', async () => {
    const chain = async (failing) => { const runs = []; const r = await runFallback(PROVIDER_ORDER, async (p) => { runs.push(p); if (failing.includes(p)) throw new ProviderError('quota', 'x', 429); return p; }); return { provider: r.provider, runs }; };
    assert.deepEqual(await chain(['gemini', 'gemini2']), { provider: 'openrouter', runs: ['gemini', 'gemini2', 'openrouter'] });
    assert.deepEqual(await chain(['gemini', 'gemini2', 'openrouter']), { provider: 'groq', runs: ['gemini', 'gemini2', 'openrouter', 'groq'] });
    assert.deepEqual(await chain(['gemini', 'gemini2', 'openrouter', 'groq']), { provider: null, runs: ['gemini', 'gemini2', 'openrouter', 'groq'] });
  });
  test('first provider that completes wins; later providers are not called', async () => {
    const called = [];
    const r = await runFallback(PROVIDER_ORDER, async (p) => { called.push(p); return `answer from ${p}`; });
    assert.equal(r.provider, 'gemini');
    assert.deepEqual(called, ['gemini']);
  });
  test('429, 5xx, timeout and malformed tool call each fall through to the next provider; the whole question reruns', async () => {
    for (const kind of ['quota', 'error', 'malformed']) {
      const called = [];
      const r = await runFallback(PROVIDER_ORDER, async (p) => { called.push(p); if (p === 'gemini') throw new ProviderError(kind, 'x'); return p; });
      assert.equal(r.provider, 'gemini2', kind);
      assert.deepEqual(called, ['gemini', 'gemini2']);
      assert.equal(r.failures[0].kind, kind);
    }
  });
  test('three failures reach Groq (last); no mixing: each provider gets its own fresh run', async () => {
    const runs = [];
    const r = await runFallback(PROVIDER_ORDER, async (p) => { runs.push(p); if (p !== 'groq') throw new ProviderError('error', 'x'); return { used: p }; });
    assert.equal(r.provider, 'groq');
    assert.deepEqual(r.value, { used: 'groq' });
    assert.deepEqual(runs, ['gemini', 'gemini2', 'openrouter', 'groq']);
  });
  test('all providers fail: no provider, one failure per entry, quota detection', async () => {
    const r = await runFallback(PROVIDER_ORDER, async (p) => fail('quota', p)());
    assert.equal(r.provider, null);
    assert.equal(r.failures.length, PROVIDER_ORDER.length);
    assert.ok(allQuota(r.failures));
    const r2 = await runFallback(PROVIDER_ORDER, async (p) => (p === 'groq' ? fail('error')() : fail('quota')()));
    assert.ok(!allQuota(r2.failures));
  });
  test('a forced provider runs alone with no fallback', async () => {
    const called = [];
    const r = await runFallback(['groq'], async (p) => { called.push(p); throw new ProviderError('error', 'x'); });
    assert.equal(r.provider, null);
    assert.deepEqual(called, ['groq']);
  });
  test('the unavailable message is the exact text', () => {
    assert.equal(UNAVAILABLE_MESSAGE, 'SponsorOS Copilot is unavailable right now; the dashboard numbers are unaffected.');
  });
});

describe('Groq trimming (slim prompt and question-matched tools)', () => {
  test('the slim prompt is much shorter than a typical full prompt and keeps the essential rules', () => {
    const p = compactSystemPrompt('2025-03-15', false);
    assert.ok(p.length < 3500, 'length ' + p.length);
    for (const s of ['2025-03-15', 'More certain with', 'describe_schema', 'simulated', 'DRAFT']) assert.ok(p.includes(s), s);
  });
  test('review mode adds the results-only instruction and the banned words', () => {
    const p = compactSystemPrompt('2025-04-20', true);
    assert.ok(p.includes('REVIEW MODE') && p.includes('no recommendations'));
  });
  test('tools follow the question; core tools and describe_schema are always there', () => {
    const cash = toolNamesForQuestion(['How much of that is cash in hand?']);
    assert.ok(cash.includes('get_cash_position') && cash.includes('describe_schema') && cash.includes('get_targets'));
    assert.ok(!cash.includes('draft_outreach') && cash.length < 12);
    const outreach = toolNamesForQuestion(['Draft an outreach email for Cedar Learning']);
    assert.ok(outreach.includes('draft_outreach'));
    const budget = toolNamesForQuestion(['Which sponsor has the biggest marketing budget?']);
    assert.ok(budget.includes('describe_schema'));
  });
  test('a follow-up keeps the tools already used in the conversation', () => {
    const t = toolNamesForQuestion(['Why are we behind?', 'and by value?'], ['get_forecast']);
    assert.ok(t.includes('get_forecast'));
  });
});

// ---------- free-tier guardrails (pure helpers) ----------
import { isFollowUp, cacheKeyParts, visitorLimitNote, VISITOR_HOURLY_LIMIT } from '../lib/server/guard.ts';
describe('guardrails', () => {
  test('follow-ups depend on the conversation; standalone questions do not', () => {
    for (const q of ['and by value?', 'Create tasks for them', 'What about cold?', 'And on 20 Mar? What changed?']) assert.ok(isFollowUp(q), q);
    for (const q of ['Why are we behind on partnerships?', 'Which sponsor has the biggest marketing budget?', 'What if the close rate is 40%?']) assert.ok(!isFollowUp(q), q);
  });
  test('cache key: a standalone question hits the same entry from any conversation; a follow-up keys on the question before it', () => {
    const a = cacheKeyParts('Why are we behind on partnerships?', [], '2025-03-15', 0, null);
    const b = cacheKeyParts('why are we behind on partnerships', ['How much cash?', 'Compare warm and cold'], '2025-03-15', 0, null);
    assert.deepEqual(a, b);
    const f1 = cacheKeyParts('and by value?', ['Compare warm and cold campaigns: which source closes?'], '2025-03-15', 0, null);
    const f2 = cacheKeyParts('and by value?', ['How many partnerships were confirmed on 19 Mar 2025?'], '2025-03-15', 0, null);
    assert.notDeepEqual(f1, f2);
    assert.deepEqual(cacheKeyParts('[App note: the user confirmed draft-1]\nHow much cash is in hand?', [], 'd', 0, null).q, 'how much cash is in hand');
    assert.notDeepEqual(cacheKeyParts('Why are we behind on partnerships?', [], '2025-03-15', 0, null), cacheKeyParts('Why are we behind on partnerships?', [], '2025-03-15', 7, null));
  });
  test('per-visitor limit: 20 AI questions an hour, then data-only with a clear note', () => {
    assert.equal(VISITOR_HOURLY_LIMIT, 20);
    assert.equal(visitorLimitNote(20), null);
    assert.match(visitorLimitNote(21), /20 AI questions this hour/);
  });
});
