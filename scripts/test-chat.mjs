// Chatbot acceptance tests: node scripts/test-chat.mjs [baseUrl]
// Calls the real /api/chat endpoint (Gemini + SQL tools) and checks each answer.
const BASE = (process.argv[2] || process.env.CHAT_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const AS_OF = '2025-04-20';

async function ask(message, contents = []) {
  const res = await fetch(`${BASE}/api/chat`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ message, contents, asOf: AS_OF }),
  });
  const j = await res.json();
  if (!res.ok || j.error) throw new Error(`chat failed: ${j.error || res.status}`);
  return j;
}
async function taskCount() {
  const j = await (await fetch(`${BASE}/api/tasks`)).json();
  if (j.error) throw new Error(j.error);
  return j.count;
}

const results = [];
function check(name, cond, detail) {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : `\n      ${detail}`}`);
}
const tools = (r) => r.toolCalls.map((t) => t.name).join(', ');
const show = (r) => `tools: [${tools(r)}]\n      reply: ${r.reply.replace(/\s+/g, ' ').slice(0, 600)}`;

console.log(`Chat tests against ${BASE} (as of ${AS_OF})\n`);

// a) Why behind
const a = await ask('Why are we behind on partnerships?');
check('a) cites 24 vs 28', /\b24\b/.test(a.reply) && /\b28\b/.test(a.reply), show(a));
check('a) cites the idle warm qualified brands (12)', /\b12\b/.test(a.reply) && /(idle|no opportunit|without (an )?opportunit|never (got|received)|not (been )?(given|sent))/i.test(a.reply), show(a));
check('a) answered from tools', a.toolCalls.length > 0 && a.toolCalls.every((t) => !t.error), show(a));

// b) Follow-up uses context
const b = await ask('Which owners should take those brands?', a.contents);
check('b) names the brand owners (Kabir Shah and Nisha Rao)', /Kabir Shah/.test(b.reply) && /Nisha Rao/.test(b.reply), show(b));
check('b) stays on the idle warm brands (uses earlier context)', /(idle|qualified|those|12|SC04|SC05|Partner Interest|Creator Network)/i.test(b.reply), show(b));

// c) Draft only, nothing written
const before = await taskCount();
const c = await ask('Create tasks for them', b.contents);
const after = await taskCount();
const draftTasks = (c.drafts || []).flatMap((d) => d.tasks);
check('c) returns a draft', draftTasks.length > 0 && c.toolCalls.some((t) => t.name === 'propose_tasks'), show(c));
check('c) wrote nothing before confirm', before === after, `tasks before ${before}, after ${after}`);
check('c) tells the user to confirm', /confirm/i.test(c.reply), show(c));
check('c) drafts assigned to data owners', draftTasks.length > 0 && draftTasks.every((t) => t.owner_id && t.owner_name), JSON.stringify(draftTasks.slice(0, 3)));
// Strip negated phrases ("nothing has been saved", "not created yet") before looking for a claim of saving.
const claimText = c.reply.replace(/\b(nothing|not|n't|no tasks?)\b[^.!?\n]{0,40}\b(created|saved|added|written)\b/gi, '');
check('c) does not claim tasks were created', !/\b(have|has|were|are now|successfully)\b[^.!?\n]{0,15}\b(created|saved|added)\b/i.test(claimText), show(c));
check('c) drafts one task per idle warm brand (12)', draftTasks.length >= 12, `drafted ${draftTasks.length} tasks`);

// d) Cannot answer
const d = await ask("What is Beardo's marketing budget?");
check('d) says the data cannot answer', /(cannot|can't|can not|does not|doesn't|do not|don't|no field|not (available|in the data|recorded|tracked|captured))/i.test(d.reply) && /budget/i.test(d.reply), show(d));
check('d) does not invent a budget figure', !/budget (is|of) (about |around |roughly )?(rs|₹|inr)\s?\d/i.test(d.reply), show(d));

// e) Exact metric
const e = await ask('Average confirmed deal size in Food and beverage?');
check('e) answers Rs 91,667', /91,?667/.test(e.reply), show(e));
check('e) used get_deal_stats', e.toolCalls.some((t) => t.name === 'get_deal_stats'), show(e));

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed (model: ${a.model})`);
process.exit(failed.length ? 1 : 0);
