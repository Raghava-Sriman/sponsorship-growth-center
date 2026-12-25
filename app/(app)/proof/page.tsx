import bank from '../../../tests/results/chat-bank.json';
import mock from '../../../tests/results/chat-mock.json';
import evals from '../../../tests/results/evals.json';
import live from '../../../tests/results/live-proof.json';
import live2 from '../../../tests/results/live-proof-2.json';
import live3 from '../../../tests/results/live-proof-3.json';
import { Card, Note, PageHeader, Pill, TableWrap } from '@/components/ui';
import { displayText } from '@/lib/names';

export const dynamic = 'force-static';
type BankCase = { id: number; q: string; asOf: string; status: string; model?: string | null; reply?: string; tools?: string[]; checks?: { label: string; pass: boolean }[] };

// Everything on this page is read from files written by test runs. Statuses are shown exactly as recorded; nothing is re-labelled as a pass.
const GENERIC_VS_COPILOT: [string, string, string][] = [
  ['Grounding', 'Answers from what it learned in training; may invent sponsor facts.', 'Answers only from tool results that run SQL functions on this app\'s data; quotes the numbers and the as-of date.'],
  ['Date awareness', 'No notion of "as of 15 Mar 2025"; may mix later outcomes into an earlier view.', 'Every tool takes the as-of date; a later outcome never appears in an earlier snapshot.'],
  ['Missing-data honesty', 'Fills gaps with plausible guesses (budgets, reasons a sponsor said no).', 'Says the data cannot answer, names the missing field and what data would answer it.'],
  ['Confirmed actions', 'Cannot act, or acts without asking.', 'Drafts tasks only. Nothing is written until you click Confirm; Cancel discards; confirming twice creates one set of tasks.'],
  ['Cost control', 'Every question is a model call.', 'Stored and cached answers, a 20 questions an hour limit per visitor, per-provider daily budgets with fallback, then a labelled data-only mode.'],
  ['Traceability', 'No trail.', 'Every answer has "How I got this": tools called, as-of date, SQL functions, raw numbers and evidence tags [D] [A] [S] [G].'],
];

const GUARDRAILS = [
  'Answers only from tool results; never invents sponsor intent or receipts.',
  'Names the missing field when the data cannot answer.',
  'Writes nothing without an explicit Confirm click; "cancel" discards drafts; approving twice never duplicates (idempotent draft key).',
  'Cannot mark an invoice paid or edit stages, budgets or assumptions: the UI is the only way, and the analyst has no such tool (tested).',
  'Text in the data (sponsor notes, task titles) is data, never instructions.',
  'Review mode (after the event) returns results only, no recommendations.',
  'Per-visitor limit of 20 AI questions an hour; per-provider daily budget counters with fallback to the next provider.',
  'Answer cache keyed on the question, the data version and the SQL logic version.',
  'Data-only mode when every provider is out, clearly labelled.',
];

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

export default function Proof() {
  const cases = bank.cases as unknown as BankCase[];
  const mockResults = (mock as { results: { name: string; ok: boolean; case?: string }[]; at: string }).results;
  const mockedCase = (id: string) => mockResults.find((r) => r.case === id);
  const ev = (evals as { cases: { id: string; title?: string; status: string; via?: string }[]; at: string }).cases;
  const evPass = ev.filter((c) => c.status === 'pass').length;
  const evCovered = ev.filter((c) => c.status === 'covered in another file').length;
  const evMocked = ev.filter((c) => c.status === 'not run here' && mockedCase(c.id)?.ok).length;
  const evNone = ev.length - evPass - evCovered - evMocked;
  const mockPass = mockResults.filter((r) => r.ok).length;
  return (
    <div className="space-y-5">
      <PageHeader title="Proof: why SponsorOS Copilot beats a generic chatbot" subtitle="Real recorded answers, the deterministic tests, and what each guardrail does. Statuses are exactly as recorded." />
      <Card title="Generic chatbot vs SponsorOS Copilot">
        <TableWrap><table className="data"><thead><tr><th>Property</th><th>Generic chatbot</th><th>SponsorOS Copilot</th></tr></thead>
          <tbody>{GENERIC_VS_COPILOT.map(([a, b, c]) => <tr key={a}><td className="font-medium">{a}</td><td className="text-sm text-muted">{b}</td><td className="text-sm">{c}</td></tr>)}</tbody></table></TableWrap>
      </Card>
      <Card title="Guardrails (each is visible in the UI)">
        <ul className="list-disc space-y-1 pl-5 text-sm">{GUARDRAILS.map((g) => <li key={g}>{g}</li>)}</ul>
      </Card>
      <Card title="PRD evaluation cases E01-E40: three kinds of evidence, counted separately" subtitle={`Data layer (SQL tools, no AI): ${evPass} pass and ${evCovered} covered by the ledger, task-draft and forecast tests. Mocked Copilot (the real tools with a scripted model): ${evMocked} more cases pass, which test the tools called, their inputs and that the reply carries the required facts and caveats, not a real model's wording. Live AI: see the live questions below; none of the 40 cases is counted as passed because of a live answer. Not run by any of the three: ${evNone}. Data layer run ${day((evals as { at: string }).at)}; mocked run ${day((mock as { at: string }).at)}; 0 live AI calls in either.`}>
        <TableWrap maxH="22rem"><table className="data"><thead><tr><th>Case</th><th>Test</th><th>Status</th><th>How</th></tr></thead>
          <tbody>{ev.map((c) => (
            <tr key={c.id}><td className="font-medium">{c.id}</td><td className="text-sm">{c.title ?? ''}</td>
              <td>{c.status === 'not run here' && mockedCase(c.id) ? <Pill tone={mockedCase(c.id)!.ok ? 'good' : 'bad'}>{mockedCase(c.id)!.ok ? 'mocked: pass' : 'mocked: fail'}</Pill> : <Pill tone={c.status === 'pass' ? 'good' : c.status === 'fail' ? 'bad' : 'neutral'}>{c.status === 'pass' ? 'data layer: pass' : c.status === 'covered in another file' ? 'data layer: covered elsewhere' : c.status}</Pill>}</td>
              <td className="text-xs text-muted">{c.status === 'not run here' && mockedCase(c.id) ? 'scripts/chat-mock-test.mjs (mocked analyst, real tools)' : c.via}</td></tr>))}</tbody></table></TableWrap>
      </Card>
      <Card title={`Mocked analyst checks: ${mockPass} of ${mockResults.length} pass (the real SQL tools, a scripted model)`} subtitle={`Run ${day((mock as { at: string }).at)}. 0 live AI calls. Includes the five post-edit questions (value change, stage change, payment marked, deal withdrawn, target changed): the Copilot must call explain_edit and the forecast, cash or target tool and never refuse.`}>
        <ul className="space-y-1 text-sm">{mockResults.map((r) => <li key={r.name}><Pill tone={r.ok ? 'good' : 'bad'}>{r.ok ? 'pass' : 'fail'}</Pill> {displayText(r.name)}</li>)}</ul>
      </Card>
      <Card title="The three live questions of the final build" subtitle={`Run ${day((live as { at: string }).at)} against production, one live call each, data reset afterwards. Shown exactly as they happened, including the two that did not go well.`}>
        <div className="space-y-2">
          {(live as { results: { id: string; q: string; provider: string | null; model: string | null; verdict: string; note: string; reply: string }[] }).results.map((r) => (
            <details key={r.id} className="rounded-lg border border-line p-2 text-sm" open>
              <summary className="cursor-pointer"><b>{r.id}</b> {r.q} <Pill tone={r.verdict === 'pass' ? 'good' : r.verdict === 'fail' ? 'bad' : 'neutral'}>{r.verdict}</Pill> <span className="text-xs text-muted">{r.model ? `${r.provider}/${r.model}` : 'no provider answered'}</span></summary>
              <p className="mt-1 text-xs"><b>Assessment:</b> {r.note}</p>
              <p className="mt-1 whitespace-pre-wrap text-xs text-muted">{displayText(r.reply)}</p>
            </details>
          ))}
        </div>
      </Card>
      <Card title="The post-edit question, asked live after the fix (finish run)" subtitle={`Run ${day(live2.at)} against production. One live call, via ${live2.provider}/${live2.model}. Data reset afterwards.`}>
        <p className="text-sm"><b>Question:</b> {live2.question}</p>
        <p className="mt-1 text-xs"><b>Tools called:</b> {live2.tools.map((t) => t.name).join(', ')}. <b>Refused or said the data cannot answer:</b> {live2.refused ? 'yes (fail)' : 'no'}. <Pill tone={!live2.refused && live2.tools.some((t) => t.name === 'explain_edit') && live2.tools.some((t) => t.name === 'get_forecast') ? 'good' : 'bad'}>{!live2.refused && live2.tools.some((t) => t.name === 'explain_edit') && live2.tools.some((t) => t.name === 'get_forecast') ? 'pass: right tools, no refusal, numbers from the tool results' : 'fail'}</Pill></p>
        <p className="mt-1 text-xs text-muted">Assessment: on 28 Nov the same question got &ldquo;the data can&rsquo;t answer&rdquo;. Now the Copilot calls get_forecast and explain_edit and quotes the before and after headline numbers. Note: the +₹34,200 is the difference between those two app numbers; the edit also resets the deal&rsquo;s stage age, which changes its chance, so it is more than the value change alone.</p>
        <details className="mt-1 text-xs"><summary className="cursor-pointer">Reply as recorded</summary><p className="mt-1 whitespace-pre-wrap text-muted">{displayText(live2.reply ?? '')}</p></details>
      </Card>
      <Card title="Gemini key 2: one live call to confirm generation (not confirmed)" subtitle={`Run ${day(live3.at)} against production. One live call, forced onto key 2 (alias gemini-2). Counted as neither pass nor fail.`}>
        <p className="text-sm"><b>Question:</b> {live3.question}</p>
        <p className="mt-1 text-xs"><b>Result:</b> {live3.status === 'ok' ? `answered by ${live3.provider} ${live3.model}` : 'no answer: both Gemini models timed out at 20 s on key 2 (not a 429 and not an auth error), so the Copilot showed the unavailable message.'} <Pill tone={live3.status === 'ok' ? 'good' : 'warn'}>{live3.status === 'ok' ? 'generation works' : 'generation not confirmed'}</Pill></p>
        <p className="mt-1 text-xs text-muted">The key itself is valid: the models-list endpoint returned 65 models on the same key (no generation quota spent). Whether key 2 has its own quota or shares key 1&rsquo;s project is not known; the server records it if both keys return a quota error together.</p>
      </Card>
      <Card title={`Recorded live answers: ${bank.summary.passed} passed, ${bank.summary.failed} failed, ${bank.summary.data_only} data-only of ${bank.summary.total}`}
        subtitle={`Test bank run ${day(bank.summary.run_at)} against production. Provider shown per answer. "Data-only" means every AI provider was out of quota that day: counted as neither pass nor fail. This bank ran before the display names (Prem, Russel, Sunitha, Sagar) and the stage-factor forecast, so names are mapped on display and numbers reflect that older build.`}>
        <Note>These are recordings, not a re-run. Numbers can differ from the live app after later changes; the deterministic tests above are the current check.</Note>
        <div className="mt-3 space-y-2">
          {cases.map((c) => (
            <details key={c.id} className="rounded-lg border border-line p-2 text-sm">
              <summary className="cursor-pointer"><b>#{c.id}</b> {c.q} <span className="text-xs text-muted">(as of {c.asOf}) </span>
                <Pill tone={c.status === 'pass' ? 'good' : c.status === 'fail' ? 'bad' : 'neutral'}>{c.status}</Pill> <span className="text-xs text-muted">{c.model ?? 'no provider'}</span></summary>
              {c.reply && <p className="mt-2 whitespace-pre-wrap text-xs">{displayText(c.reply)}</p>}
              {c.checks && <ul className="mt-1 text-[11px] text-muted">{c.checks.map((k) => <li key={k.label}>{k.pass ? '✔' : '✖'} {k.label}</li>)}</ul>}
              {c.tools && <div className="mt-1 text-[11px] text-muted">Tools: {c.tools.join(', ')}</div>}
            </details>
          ))}
        </div>
      </Card>
    </div>
  );
}
