import Link from 'next/link';
import { redirect } from 'next/navigation';
import { rpc, rpcOne } from '@/lib/server/db';
import { DEFAULT_AS_OF, istDate, lakh } from '@/lib/format';
import { LogoMark, Wordmark } from '@/components/Logo';
import { ForecastChart } from '@/components/ForecastChart';
import { Metric } from '@/components/Metric';
import Footer from '@/components/Footer';
import evidence from '@/lib/evidence.json';
import saved from '@/lib/front-example.json';

export const dynamic = 'force-dynamic';

type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Example = typeof saved;
const EVENT_DATE = '2025-04-12';

// The same functions the dashboard uses. If they cannot be read, a saved example is shown and labelled as one.
async function live(asOf: string): Promise<Example | null> {
  try {
    const [t, f, c, w, stale, trend] = await Promise.all([
      rpcOne<R>('get_targets', { as_of: asOf }), rpcOne<R>('get_forecast', { as_of: asOf }), rpcOne<R>('get_cash_position', { as_of: asOf }),
      rpcOne<R>('what_if_proposals', { as_of: asOf }), rpc<R>('list_stale_opportunities', { as_of: asOf, days: 14 }), rpc<R>('get_target_trend', { p_to: asOf, step_days: 7 }),
    ]);
    // A visitor who has already sent every proposal in their own copy sees the saved example, not an empty one.
    if (!t || !f || !c || !w || Number(w.brands) === 0) return null;
    return {
      asOf, signed: Number(t.partnerships_actual), goal: Number(t.partnerships_goal), forecastDeals: Number(f.projected_confirmed),
      forecastCash: Number(f.projected_cash_before_event_inr), signedCash: Number(c.signed_cash_inr), received: Number(c.received_before_event_inr),
      idle: Number(w.brands), stale: stale.length, addedCash: Number(w.added_cash_inr),
      trend: trend.map((r) => ({ date: String(r.as_of_date), actual: Number(r.partnerships_actual) })),
    };
  } catch { return null; }
}

// Each row links to the exact screen that does the task.
const TASKS: [string, string, string][] = [
  ['See if we are on track to hit the target, and why', 'This week', '/dashboard'],
  ['Decide which sponsors to contact this week', 'Brands waiting for a proposal', '/pipeline#interested'],
  ['Test a plan before committing to it', 'Next year\u2019s plan, nothing saved', '/plan?try=1#try'],
];

const LOOP: [string, string][] = [
  ['Measure', 'Deals signed, cash received and days left, against the target.'],
  ['Diagnose', 'Where sponsors stall: which source, which stage, who is waiting.'],
  ['Decide', 'Actions ranked by the money that depends on each.'],
  ['Execute', 'Tasks with an owner and a date, saved only when you confirm.'],
  ['Verify', 'Next Monday, what moved and what did not.'],
];

export default async function FrontPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Old links to the dashboard carried ?asof= on "/".
  const asof = (await searchParams).asof;
  if (typeof asof === 'string') redirect(`/dashboard?asof=${encodeURIComponent(asof)}`);
  const found = await live(DEFAULT_AS_OF);
  const x = found ?? saved;
  const after = x.forecastCash + x.addedCash;
  const h2 = 'text-2xl font-bold tracking-[-0.01em]';
  return (
    <>
      <header className="mx-auto flex max-w-[72rem] items-center justify-between gap-3 px-4 py-3">
        <span className="flex items-center gap-2"><LogoMark /><span className="leading-tight"><Wordmark className="text-base" /><span className="block text-xs text-muted">From prospect to payment.</span></span></span>
        <Link href="/dashboard" className="text-sm font-semibold text-accent">Open the tool</Link>
      </header>
      <main className="mx-auto max-w-[72rem] px-4">
        <section className="grid items-center gap-x-12 gap-y-6 border-t border-ink py-6 lg:grid-cols-[1fr_1.15fr] lg:py-14">
          <div>
            <h1 className="text-[2rem] font-bold leading-[1.1] tracking-[-0.02em] sm:text-5xl">Know what your fest sponsorship team should do this week.</h1>
            <p className="mt-4 max-w-xl text-base">SponsorOS follows every sponsor from first message to money received, and shows the action that most changes where you finish.</p>
            <div className="mt-5 flex flex-wrap items-center gap-4">
              <Link href="/dashboard" className="btn btn-primary">See this week&rsquo;s decision</Link>
              <a href="#how" className="text-sm font-semibold text-accent underline">How it works</a>
            </div>
            <p className="mt-3 text-xs text-muted">No sign-up. A demonstration on synthetic data; payments are simulated.</p>
          </div>
          <div>
            <p className="mb-2 text-sm font-bold">Sponsor deals signed, against the target{found ? '' : ' (saved example)'}</p>
            <ForecastChart points={x.trend} asOf={x.asOf} eventDate={EVENT_DATE} forecast={x.forecastDeals} target={x.goal} />
          </div>
        </section>

        <section className="border-t border-line py-12">
          <h2 className={h2}>Two mistakes cost a fest its sponsor money</h2>
          <div className="mt-4 grid gap-8 md:grid-cols-2">
            <p className="text-base"><b>Chasing quiet deals while interested sponsors wait.</b> On {istDate(x.asOf)} this team had {x.stale} deals with no movement in two weeks, and {x.idle} warm brands that had shown interest and never received a proposal.</p>
            <p className="text-base"><b>Counting a signature as money.</b> {lakh(x.signedCash)} of cash had been signed, but only {lakh(x.received)} had arrived (simulated payments). Money that lands after the fest cannot pay for it.</p>
          </div>
        </section>

        <section className="border-t border-line py-12">
          <h2 className={h2}>One Monday, worked through</h2>
          <p className="mt-1 text-sm text-muted">{found ? 'Read from the app just now' : 'A saved example, because the live figures are not available'}, for {istDate(x.asOf)}.</p>
          <dl className="mt-5 max-w-3xl border-t border-ink">
            {([
              ['Behind', <><Metric id="deals_signed" asOf={x.asOf}>{x.signed}</Metric> of <Metric id="deals_target" asOf={x.asOf}>{x.goal}</Metric> deals signed. The forecast ends at {x.forecastDeals.toFixed(1)}.</>],
              ['Found', <>{x.idle} warm brands that already showed interest have no proposal.</>],
              ['Action', <>Send those {x.idle} proposals this week, one owner each.</>],
              ['Effect', <>Forecast cash before the fest goes from <b className="num"><Metric id="forecast_cash" asOf={x.asOf}>{lakh(x.forecastCash)}</Metric></b> to about <b className="num">{lakh(after)}</b>. An estimate, using simulated payments.</>],
            ] as [string, React.ReactNode][]).map(([k, v]) => (
              <div key={k} className="grid gap-1 border-b border-line py-3 sm:grid-cols-[7rem_1fr]">
                <dt className="text-sm font-bold">{k}</dt>
                <dd className="text-base">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4"><Link href="/dashboard" className="btn">Open this week</Link></p>
        </section>

        <section className="border-t border-line py-12">
          <h2 className={h2}>What you can do with it</h2>
          <ul className="mt-5 max-w-3xl border-t border-ink">
            {TASKS.map(([task, where, href]) => (
              <li key={href} className="border-b border-line">
                <Link href={href} className="flex flex-wrap items-baseline justify-between gap-x-6 py-3">
                  <span className="text-base font-semibold">{task}</span>
                  <span className="text-sm text-accent underline">{where}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section id="how" className="scroll-mt-4 border-t border-line py-12">
          <h2 className={h2}>How it works, week after week</h2>
          <ol className="mt-6 grid gap-y-0 md:grid-cols-5">
            {LOOP.map(([name, what], i) => (
              <li key={name} className="relative border-l-2 border-ink pb-5 pl-4 last:pb-0 md:border-l-0 md:border-t-2 md:pb-0 md:pl-0 md:pr-4 md:pt-4">
                <span aria-hidden className="absolute -left-[5px] top-1.5 h-2 w-2 bg-ink md:-top-[5px] md:left-0" />
                <h3 className="text-base font-bold">{name}</h3>
                <p className="mt-1 text-sm text-muted">{what}</p>
                {i === LOOP.length - 1 && <p className="mt-2 text-xs text-muted">Then back to Measure.</p>}
              </li>
            ))}
          </ol>
        </section>

        <section className="border-t border-line py-12">
          <h2 className={h2}>How the AI works</h2>
          <div className="mt-4 grid gap-8 md:grid-cols-2">
            <ul className="space-y-3 text-base">
              <li><b>Ask it in plain words.</b> Why a target is being missed, who is waiting, which deals went quiet. It can draft tasks and a follow-up message.</li>
              <li><b>Code does the arithmetic.</b> The assistant picks which of the app&rsquo;s calculations to read and explains them. It does not add up money itself, and each answer lists what it read.</li>
              <li><b>A person approves every change.</b> A draft is only saved when you press Confirm. The app never messages a sponsor for you.</li>
              <li><b>It says when the data cannot answer,</b> and still works without AI: the common questions also have rule-written buttons. Answers have a 15 second limit, after which the app shows its own figures.</li>
            </ul>
            <div>
              <h3 className="text-sm font-bold">Test results</h3>
              {([
                ['Checks run by code', [
                  ['Automated tests', evidence.tests.failed === 0 ? `${evidence.tests.passed} passed, run in three groups` : `${evidence.tests.passed} of ${evidence.tests.passed + evidence.tests.failed} passed, run in three groups`],
                  ['Mocked Copilot checks (scripted model, not a real AI)', `${evidence.mock.passed} of ${evidence.mock.total}`],
                ]],
                ['Five real questions to a live AI model, one run before release', [
                  ['Test questions answered by the AI', `${evidence.copilot.answeredByAi} of ${evidence.copilot.asked}${evidence.copilot.fromCache ? ` (${evidence.copilot.fromCache} a saved answer)` : ''}`],
                  ['Fell back to figures only', String(evidence.copilot.dataOnly)],
                  ['Slowest answer', `${evidence.copilot.slowestSeconds} seconds`],
                  ]],
              ] as [string, [string, string][]][]).map(([group, rows]) => (
                <div key={group}>
                  <h4 className="mt-3 text-xs font-semibold text-muted">{group}</h4>
                  <dl className="mt-1 border-t border-ink text-sm">
                    {rows.map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-4 border-b border-line py-2"><dt>{k}</dt><dd className="num text-right font-bold">{v}</dd></div>
                    ))}
                  </dl>
                </div>
              ))}
              <p className="mt-2 text-xs text-muted">The model runs on free tiers, so answers can be slow or unavailable.</p>
            </div>
          </div>
        </section>

        <section className="border-t border-line py-12">
          <h2 className={h2}>What to know before trusting it</h2>
          <ul className="mt-4 max-w-3xl list-disc space-y-2 pl-5 text-base">
            <li>The sponsors, deals and attendees are synthetic. CampusFest is fictional.</li>
            <li>Payments, costs and deliverables are simulated, and are marked where they appear.</li>
            <li>The forecast rests on one season of 24 signed deals. In a check against that season it was far too low early on. <Link href="/forecast" className="font-semibold text-accent underline">How it works and where it is wrong</Link></li>
            <li>Each visitor edits a private copy that expires after a day. There is no sign-in, so do not enter real information.</li>
          </ul>
        </section>
      </main>
      <Footer />
    </>
  );
}
