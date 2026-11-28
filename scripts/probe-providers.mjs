// Probe: one tiny tool-calling round trip per provider, through the same converters the chatbot uses (lib/server/llm.ts).
// Usage: node scripts/probe-providers.mjs [groq|openrouter|gemini]   (keys come from .env.local; nothing secret is printed)
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local', quiet: true });
import { toOpenAITools, toOpenAIMessages, fromOpenAIMessage, openAIComplete, pickGroqModels, pickOpenRouterModels } from '../lib/server/llm.ts';

const only = process.argv[2];
const DECLS = [{ name: 'get_number', description: 'Returns the secret number for a given label.', parameters: { type: 'OBJECT', properties: { label: { type: 'STRING', description: 'label' } }, required: ['label'] } }];
const NAMES = new Set(DECLS.map((d) => d.name));
const SYSTEM = 'You are a test bot. Always call get_number first, then state the number it returned in one sentence.';

async function oai(provider, baseUrl, key, listUrl, pick, headers) {
  const res = await fetch(listUrl, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15000) });
  const list = (await res.json()).data ?? [];
  const models = pick(list, 4);
  const rows = [];
  for (const model of models) {
    const row = { provider, model, listed: list.length, ok: false, toolCall: false, roundTrip: false, note: '' };
    try {
      const history = [{ role: 'user', parts: [{ text: 'What is the secret number for label "alpha"?' }] }];
      const m1 = await openAIComplete({ baseUrl, key, model, headers }, { messages: toOpenAIMessages(SYSTEM, history), tools: toOpenAITools(DECLS), toolChoice: 'required' });
      const parts = fromOpenAIMessage(m1, NAMES);
      row.toolCall = parts.some((p) => p.functionCall);
      history.push({ role: 'model', parts }, { role: 'user', parts: parts.filter((p) => p.functionCall).map((p) => ({ functionResponse: { name: p.functionCall.name, response: { result: { number: 4217 } } } })) });
      const m2 = await openAIComplete({ baseUrl, key, model, headers }, { messages: toOpenAIMessages(SYSTEM, history), tools: toOpenAITools(DECLS), toolChoice: 'auto' });
      const final = fromOpenAIMessage(m2, NAMES);
      row.roundTrip = final.some((p) => p.text && /4217|4,217/.test(p.text));
      row.ok = row.toolCall && row.roundTrip;
    } catch (e) { row.note = String(e.message).slice(0, 140); }
    rows.push(row);
    if (row.ok) break; // the first working model is the one the chain would use
  }
  return rows;
}

async function gemini() {
  const key = process.env.GEMINI_API_KEY;
  const rows = [];
  for (const model of ['gemini-flash-latest', 'gemini-flash-lite-latest']) {
  const row = { provider: 'gemini', model, ok: false, toolCall: false, roundTrip: false, note: '' };
  try {
    const body = (contents) => JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM }] }, contents, tools: [{ functionDeclarations: DECLS }], toolConfig: { functionCallingConfig: { mode: contents.length === 1 ? 'ANY' : 'AUTO' } } });
    const call = async (contents) => {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${row.model}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: body(contents), signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return (await r.json()).candidates?.[0]?.content?.parts ?? [];
    };
    const contents = [{ role: 'user', parts: [{ text: 'What is the secret number for label "alpha"?' }] }];
    const p1 = await call(contents);
    row.toolCall = p1.some((p) => p.functionCall);
    contents.push({ role: 'model', parts: p1 }, { role: 'user', parts: p1.filter((p) => p.functionCall).map((p) => ({ functionResponse: { name: p.functionCall.name, response: { result: { number: 4217 } } } })) });
    const p2 = await call(contents);
    row.roundTrip = p2.some((p) => p.text && /4217|4,217/.test(p.text));
    row.ok = row.toolCall && row.roundTrip;
  } catch (e) { row.note = String(e.message).slice(0, 140); }
  rows.push(row);
  if (row.ok) break;
  }
  return rows;
}

const jobs = {
  gemini: () => gemini(),
  groq: () => oai('groq', 'https://api.groq.com/openai/v1', process.env.GROQ_API_KEY, 'https://api.groq.com/openai/v1/models', pickGroqModels),
  openrouter: () => oai('openrouter', 'https://openrouter.ai/api/v1', process.env.OPENROUTER_API_KEY, 'https://openrouter.ai/api/v1/models', pickOpenRouterModels, { 'X-Title': 'Sponsorship Growth Center' }),
};
let failed = false;
for (const [name, job] of Object.entries(jobs)) {
  if (only && only !== name) continue;
  try {
    for (const r of await job()) {
      console.log(`${r.provider.padEnd(10)} ${r.model.padEnd(48)} ${r.ok ? 'OK ' : 'FAIL'} tool_call=${r.toolCall} round_trip=${r.roundTrip}${r.note ? '  ' + r.note : ''}`);
      if (!r.ok && name !== 'gemini') failed = failed || false;
    }
  } catch (e) { console.log(`${name.padEnd(10)} probe error: ${String(e.message).slice(0, 140)}`); }
}
