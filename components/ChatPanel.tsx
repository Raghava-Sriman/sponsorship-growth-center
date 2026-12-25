'use client';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { act } from '@/lib/client';
import CopilotActions from '@/components/CopilotActions';
import { istDate, parseAsOf } from '@/lib/format';
import { addDays } from '@/lib/dates';
import { providerLabel } from '@/lib/server/llm';

type ToolCall = { name: string; args: Record<string, unknown>; rows: number; error?: string; as_of?: string; functions?: string[]; sample?: string; records?: string[] };
type DraftTask = { title: string; description?: string | null; owner_id: string | null; owner_name: string | null; due_date: string;
  related_brand_id?: string | null; related_opportunity_id?: string | null; related_campaign_id?: string | null };
type Draft = { draft_id: string; tasks: DraftTask[]; state?: 'pending' | 'saving' | 'confirmed' | 'discarded'; error?: string };
type Msg = { role: 'user' | 'assistant'; text: string; toolCalls?: ToolCall[]; drafts?: Draft[]; error?: boolean; notice?: boolean; model?: string | null; provider?: string | null; cached?: boolean; dataOnly?: boolean };

// The guided tour's questions: their answers about the clean seeded data are stored, so they never need an AI call.
const SUGGESTIONS = [
  'Why are we behind on partnerships?',
  'How many partnerships are confirmed against the target?',
  'Compare warm and cold campaigns: which source closes?',
  'What if the close rate is 40%?',
  'Which sponsor has the biggest marketing budget?',
];
const STORE = 'sgc-chat-v1';

const TAG: Record<string, { cls: string; title: string }> = {
  '[D]': { cls: 'bg-info-bg text-info', title: 'Data: from the source dataset' },
  '[A]': { cls: 'bg-warn-bg text-warn', title: 'Assumption: from the assumptions table or the plan model' },
  '[S]': { cls: 'bg-neutral-bg text-muted', title: 'Simulated: payments, cash received, budgets or costs' },
  '[G]': { cls: 'bg-good-bg text-good', title: 'Previous fest sponsorship experience (0.70 pre-fest collection, hours per deal)' },
};
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|\[[DAGS]\])/g).map((s, i) => {
    if (s.startsWith('**') && s.endsWith('**')) return <b key={i}>{s.slice(2, -2)}</b>;
    if (TAG[s]) return <span key={i} title={TAG[s].title} className={`mx-0.5 rounded px-1 text-[10px] font-bold ${TAG[s].cls}`}>{s.slice(1, 2)}</span>;
    return <Fragment key={i}>{s}</Fragment>;
  });
}
function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => { if (list.length) { blocks.push(<ul key={blocks.length} className="my-1 list-disc space-y-0.5 pl-4">{list.map((l, i) => <li key={i}>{inline(l)}</li>)}</ul>); list = []; } };
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    const m = line.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)$/);
    if (m) { list.push(m[1]); continue; }
    flush();
    if (!line.trim()) continue;
    const h = line.match(/^#{1,4}\s+(.*)$/);
    blocks.push(h ? <p key={blocks.length} className="mt-2 font-semibold">{inline(h[1])}</p> : <p key={blocks.length} className="my-1">{inline(line)}</p>);
  }
  flush();
  return <div className="text-[13px] leading-relaxed">{blocks}</div>;
}

// The reply arrives as lines: {step} per figure the server reads, {delta} pieces of the answer text ({reset} clears them), then the
// whole result, which replaces the partial text. A plain JSON reply (an error) also works.
type Reply = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
async function readReply(res: Response, onStep: (name: string) => void, onText: (delta: string | null) => void): Promise<Reply> {
  if (!res.headers.get('content-type')?.includes('ndjson') || !res.body) return res.json();
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    buffer += value ?? '';
    const lines = buffer.split('\n');
    buffer = done ? '' : lines.pop() ?? '';
    for (const line of lines.filter(Boolean)) {
      const item = JSON.parse(line);
      if (item.step) onStep(item.step);
      else if (typeof item.delta === 'string') onText(item.delta);
      else if (item.reset) onText(null);
      else return item;
    }
    if (done) throw new Error('the reply was cut off');
  }
}

export default function ChatPanel() {
  const router = useRouter();
  const sp = useSearchParams();
  const asOf = parseAsOf(sp.get('asof') ?? undefined);
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [contents, setContents] = useState<unknown[]>([]);
  const [sig, setSig] = useState('');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState<string[]>([]);
  const [partial, setPartial] = useState(''); // the answer while it is being written (not stored)
  const [note, setNote] = useState<string | null>(null);
  const [unread, setUnread] = useState(0);
  const openRef = useRef(false);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { openRef.current = open; if (open) setUnread(0); window.dispatchEvent(new CustomEvent('sgc-chat-open', { detail: open })); }, [open]);

  useEffect(() => {
    try {
      const s = sessionStorage.getItem(STORE);
      if (s) { const j = JSON.parse(s); setMsgs(j.msgs ?? []); setContents(j.contents ?? []); setSig(j.sig ?? ''); }
    } catch { /* storage unavailable */ }
  }, []);
  useEffect(() => {
    try { sessionStorage.setItem(STORE, JSON.stringify({ msgs, contents, sig })); } catch { /* ignore */ }
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [msgs, contents, sig]);
  useEffect(() => { if (partial) endRef.current?.scrollIntoView(); }, [partial]);

  async function send(text: string) {
    if (!text.trim() || busy) return;
    setInput('');
    setMsgs((m) => [...m, { role: 'user', text }]);
    setBusy(true);
    const message = note ? `[App note: ${note}]\n${text}` : text;
    setNote(null);
    try {
      setSteps([]);
      setPartial('');
      const res = await fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/x-ndjson' }, body: JSON.stringify({ message, contents, sig, asOf }) });
      const j = await readReply(res, (name) => setSteps((s) => [...s, name]), (delta) => {
        if (delta === null) { setSteps([]); setPartial(''); } else setPartial((p) => p + delta);
      });
      if (!res.ok || j.error) throw new Error(String(j.error || `HTTP ${res.status}`));
      setContents(j.contents);
      setSig(j.sig ?? '');
      if (!openRef.current) setUnread((u) => u + 1);
      window.dispatchEvent(new CustomEvent('sgc-chat-answered', { detail: { question: text, reply: j.reply, status: j.status, drafts: (j.drafts ?? []).length } }));
      setMsgs((m) => [...m, {
        role: 'assistant', text: j.reply || 'No answer came back. Please try again.', toolCalls: j.toolCalls, model: j.model, provider: j.provider, cached: !!j.cached, dataOnly: j.status === 'data_only',
        notice: j.status && j.status !== 'ok', drafts: (j.drafts ?? []).map((d: Draft) => ({ ...d, state: 'pending' })),
      }]);
    } catch (e) {
      if (!openRef.current) setUnread((u) => u + 1);
      setMsgs((m) => [...m, { role: 'assistant', text: `The AI could not answer (${e instanceof Error ? e.message : String(e)}). Press New chat for the rule-written buttons, which work without AI.`, error: true }]);
    } finally { setBusy(false); setPartial(''); }
  }

  const sendRef = useRef(send);
  useEffect(() => { sendRef.current = send; });
  useEffect(() => {
    // The guided demo asks questions through this event.
    const onAsk = (e: Event) => { setOpen(true); void sendRef.current(String((e as CustomEvent).detail ?? '')); };
    // The guided tour puts a question in the input box (the user presses Send).
    const onPrefill = (e: Event) => { setOpen(true); setInput(String((e as CustomEvent).detail ?? '')); };
    window.addEventListener('sgc-ask', onAsk);
    window.addEventListener('sgc-prefill', onPrefill);
    return () => { window.removeEventListener('sgc-ask', onAsk); window.removeEventListener('sgc-prefill', onPrefill); };
  }, []);

  async function confirm(mi: number, di: number) {
    const d = msgs[mi].drafts![di];
    const update = (patch: Partial<Draft>) => setMsgs((m) => m.map((x, i) => i !== mi ? x : { ...x, drafts: x.drafts!.map((y, j) => j !== di ? y : { ...y, ...patch }) }));
    update({ state: 'saving', error: undefined });
    try {
      await act('create_tasks', { tasks: d.tasks, created_by: 'chatbot', draft_key: d.draft_id });
      update({ state: 'confirmed' });
      setNote(`the user confirmed ${d.draft_id}; ${d.tasks.length} tasks were saved to the Tasks page`);
      router.refresh();
    } catch (e) { update({ state: 'pending', error: e instanceof Error ? e.message : String(e) }); }
  }

  return (
    <>
      {!open && (
        <button data-tour="chat-button" onClick={() => setOpen(true)} aria-label={unread ? `Ask Copilot (${unread} unread repl${unread > 1 ? 'ies' : 'y'})` : undefined}
          className="btn btn-primary fixed right-3 top-2.5 z-40 shadow-lg sm:bottom-5 sm:right-5 sm:top-auto">
          {busy ? 'Working…' : 'Ask Copilot'}
          {unread > 0 && (
            <span data-testid="chat-unread" className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-bad px-1 text-[11px] font-bold text-white ring-2 ring-surface">
              {unread}
            </span>
          )}
        </button>
      )}
      {open && (
        <aside className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[30rem] flex-col border-l border-line bg-surface shadow-2xl" aria-label="SponsorOS Copilot">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <div>
              <div className="text-sm font-semibold">SponsorOS Copilot</div>
              <div className="text-[11px] text-muted">Uses only this app&apos;s data · as of {istDate(asOf)}</div>
            </div>
            <div className="flex items-center gap-2">
              <button className="text-xs text-muted hover:text-ink" onClick={() => { setMsgs([]); setContents([]); setSig(''); setNote(null); }}>New chat</button>
              <button className="rounded-md px-2 py-1 text-lg leading-none text-muted hover:bg-surface-2" onClick={() => setOpen(false)} aria-label="Close">×</button>
            </div>
          </div>
          <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
            {msgs.length === 0 && (
              <div className="space-y-4">
                <CopilotActions asOf={asOf} onAskAi={send} />
                <div className="space-y-2 border-t border-line pt-3">
                  <p className="text-xs font-semibold">Ask the AI</p>
                  <p className="text-xs text-muted">It can only use this app&apos;s data and says when the data can&apos;t answer.</p>
                  {SUGGESTIONS.map((s) => (
                    <button key={s} onClick={() => send(s)} className="block w-full rounded-lg border border-line px-3 py-2 text-left text-xs hover:bg-surface-2">{s}</button>
                  ))}
                </div>
              </div>
            )}
            {msgs.map((m, mi) => (
              <div key={mi} className={m.role === 'user' ? 'ml-8 rounded-lg bg-info-bg px-3 py-2 text-[13px]' : ''}>
                {m.role === 'user' ? m.text : (
                  <div className={m.error ? 'text-bad' : m.notice ? 'rounded-lg border border-warn/40 bg-warn-bg p-2 text-warn' : ''}>
                    <Markdown text={m.text} />
                    {m.model && <div className="mt-1 text-[10px] text-muted">Written by AI (the numbers come from the app) · {m.provider ? `${providerLabel(m.provider)} · ` : ''}{m.model}{m.cached ? ' · cached answer (same question, same date, data unchanged)' : ''} · tags: D = data, A = assumption, G = previous fest sponsorship experience, S = simulated</div>}
                    {m.dataOnly && <div className="mt-1 text-[10px] text-muted">AI unavailable: numbers from the app&apos;s SQL, summary written by code · tags: D = data, A = assumption, G = previous fest sponsorship experience, S = simulated</div>}
                    {!m.error && !m.notice && (
                      <div className="mt-1 flex flex-wrap gap-2">
                        <button className="rounded border border-line px-2 py-0.5 text-[11px] font-semibold" onClick={() => { void navigator.clipboard?.writeText(m.text); }}>Copy</button>
                        {m.toolCalls?.some((c) => c.name === 'draft_outreach') && !m.drafts?.length && (
                          <button className="rounded border border-line px-2 py-0.5 text-[11px] font-semibold" onClick={() => {
                            const call = m.toolCalls!.find((c) => c.name === 'draft_outreach');
                            const brand = String(call?.args.brand ?? 'the brand');
                            const draft: Draft = { draft_id: 'followup-' + mi, state: 'pending', tasks: [{
                              title: 'Follow up: send the outreach to ' + brand,
                              description: 'The analyst drafted the email and proposal outline (tags [A] are guesses). Review, personalise and send it from your own mail; the app never sends.',
                              owner_id: null, owner_name: null, due_date: addDays(asOf, 3) }] };
                            setMsgs((ms) => ms.map((x, i) => i !== mi ? x : { ...x, drafts: [draft] }));
                          }}>Create follow-up task</button>
                        )}
                        {m.toolCalls?.some((c) => c.name === 'draft_outreach') && <span className="text-[10px] text-muted">Draft only: nothing is sent.</span>}
                      </div>
                    )}
                    {m.toolCalls && m.toolCalls.length > 0 && (() => {
                      const used = [...new Set(m.toolCalls!.flatMap((t) => t.records ?? []))];
                      return used.length
                        ? <details className="mt-1 text-[11px] text-muted"><summary className="cursor-pointer font-semibold">Records used ({used.length})</summary><ul className="mt-1 max-h-32 overflow-auto">{used.map((r) => <li key={r}>{r}</li>)}</ul></details>
                        : <p className="mt-1 text-[11px] text-muted">Built from totals; no individual records.</p>;
                    })()}
                    {m.toolCalls && m.toolCalls.length > 0 && (
                      <details className="mt-1 text-[11px] text-muted" data-testid="how-i-got-this">
                        <summary className="cursor-pointer font-semibold">How I got this ({m.toolCalls.length} tool call{m.toolCalls.length > 1 ? 's' : ''})</summary>
                        <div className="mt-1 space-y-1.5">
                          <div>Evidence tags used: {(['D', 'A', 'S', 'G'] as const).filter((k) => m.text.includes(`[${k}]`)).map((k) => `[${k}]`).join(' ') || 'none in this answer'} · [D] dataset, [A] assumption, [S] simulated, [G] previous fest sponsorship experience</div>
                          {m.toolCalls.map((t, i) => (
                            <div key={i} className="rounded border border-line bg-surface-2 p-1.5">
                              <div className="font-mono">{t.name}({Object.entries(t.args).filter(([k]) => k !== 'tasks').map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ')}) → {t.error ? `error: ${t.error}` : `${t.rows} row${t.rows === 1 ? '' : 's'}`}</div>
                              <div>As-of date: {t.as_of ?? 'the selected date'}{t.functions?.length ? ` · SQL functions: ${t.functions.join(', ')}` : ''}</div>
                              {t.sample && <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-all font-mono text-[10px]">{t.sample}</pre>}
                            </div>
                          ))}
                        </div>
                      </details>
                    )}
                    {m.drafts?.map((d, di) => (
                      <div key={d.draft_id} className="mt-2 rounded-lg border border-line bg-surface-2 p-2">
                        <div className="mb-1 text-xs font-semibold">
                          {d.state === 'confirmed' ? `✓ ${d.tasks.length} tasks saved` : d.state === 'discarded' ? 'Cancelled. Nothing was saved.' : `Draft: ${d.tasks.length} tasks (not saved)`}
                        </div>
                        <ul className="max-h-48 space-y-1 overflow-y-auto text-xs">
                          {d.tasks.map((t, i) => (
                            <li key={i} className={`rounded bg-surface px-2 py-1 ${d.state === 'confirmed' ? 'settle' : ''}`}><b>{t.title}</b><div className="text-[11px] text-muted">{t.owner_name ?? 'unassigned'} · due {t.due_date}</div></li>
                          ))}
                        </ul>
                        {(d.state === 'pending' || d.state === 'saving') && (
                          <div className="mt-2 flex gap-2">
                            <button disabled={d.state === 'saving'} onClick={() => confirm(mi, di)} className="btn btn-primary">
                              {d.state === 'saving' ? 'Saving…' : `Confirm and save ${d.tasks.length}`}</button>
                            <button onClick={() => setMsgs((ms) => ms.map((x, i) => i !== mi ? x : { ...x, drafts: x.drafts!.map((y, j) => j !== di ? y : { ...y, state: 'discarded' }) }))}
                              className="btn">Cancel</button>
                          </div>
                        )}
                        {d.error && <div className="mt-1 text-xs text-bad">{d.error}</div>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {busy && partial && <div aria-live="off"><Markdown text={partial} /></div>}
            {busy && (
              <div className="text-xs text-muted" role="status">
                {steps.length === 0 ? 'Choosing which figures to read…' : <ul>{steps.map((n, i) => <li key={i}>Read: {n.replace(/^(get|list)_/, '').replace(/_/g, ' ')}</li>)}<li>Writing the answer…</li></ul>}
              </div>
            )}
            <div ref={endRef} />
          </div>
          <form className="flex gap-2 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); send(input); }}>
            <input data-tour="chat-input" className="flex-1" placeholder="Ask a question…" value={input} onChange={(e) => setInput(e.target.value)} aria-label="Message" />
            <button disabled={busy || !input.trim()} className="rounded-md bg-accent-strong px-3 py-1.5 text-sm font-semibold text-white">Send</button>
          </form>
        </aside>
      )}
    </>
  );
}
