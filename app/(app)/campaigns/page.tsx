import { rpc } from '@/lib/server/db';
import { parseAsOf, inr, lakh, pct, istDate } from '@/lib/format';
import Link from 'next/link';
import { Card, ErrorBox, Flag, KindPill, Note, PageHeader, Sim, TableWrap } from '@/components/ui';
import { CampaignRow, NewCampaign } from '@/components/admin';
import { withAsOf } from '@/lib/format';
import { initiativeName } from '@/lib/names';

export const dynamic = 'force-dynamic';
type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const CHANNELS = ['email', 'linkedin', 'introduction', 'web_inbound'];

export default async function Campaigns({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const asOf = parseAsOf((await searchParams).asof);
  let d;
  try {
    const [camps, touches, lost, acts, sla, coldUnq, overlap, findings, ...channels] = await Promise.all([
      rpc<R>('compare_campaigns', { as_of: asOf }),
      rpc<R>('get_reply_rates_by_touch', { as_of: asOf }),
      rpc<R>('get_lost_deal_pricing', { as_of: asOf }),
      rpc<R>('list_activations', { as_of: asOf }),
      rpc<R>('get_proposal_sla', { as_of: asOf }),
      rpc<R>('get_cold_unqualified', { as_of: asOf }),
      rpc<R>('get_kind_overlap', { as_of: asOf }),
      rpc<R>('get_findings', { as_of: asOf }),
      ...CHANNELS.map((c) => rpc<R>('get_funnel', { as_of: asOf, p_channel: c })),
    ]);
    const [segments, cutoffSnap, budgets, campaignList, owners] = await Promise.all([
      rpc<R>('get_segments', { as_of: asOf }), asOf >= '2025-04-12' ? rpc<R>('get_cutoff_snapshot') : Promise.resolve([] as R[]),
      rpc<R>('get_budget_summary', { as_of: asOf }), rpc<R>('list_campaigns'), rpc<R>('list_owners'),
    ]);
    d = { findings, camps, touches, lost, acts, sla, coldUnq: coldUnq[0], overlap: overlap[0], channels: channels.map((x) => x[0]), segments, cutoffSnap: cutoffSnap[0], budgets, campaignList, owners };
  } catch (e) {
    return <ErrorBox error={e} />;
  }
  const { camps, touches, lost, acts, channels, coldUnq, overlap, segments, cutoffSnap, budgets, campaignList, owners, findings } = d;
  const finding = (k: string) => findings.find((f) => f.key === k)?.text as string | undefined;
  

  return (
    <div className="space-y-5">
      <PageHeader title="SponsorOS Analytics: campaigns"
        subtitle={<>One row per sponsor acquisition campaign, as of {istDate(asOf)}. Brands are counted on the campaign of each record
          (interaction, latest qualification, originating deal). Campaign links are associations, not proof of cause.</>} />

      {coldUnq && Number(coldUnq.cold_opportunities) > 0 && (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-xl border border-bad/40 bg-bad-bg p-4 text-sm text-bad">
            <div className="text-xs font-semibold uppercase tracking-wide">Finding</div>
            <div className="mt-1" data-testid="finding-cold"><b>{finding('cold_unqualified')}</b> {finding('cold_confirmed')} Opening deals before qualification spent effort on brands that had not shown fit.</div>
          </div>
          {overlap && (
            <div className="rounded-xl border border-line bg-surface p-4 text-sm">
              <div className="text-xs font-semibold uppercase tracking-wide text-muted">Counting note</div>
              <div className="mt-1">Warm ({overlap.warm_prospects}) + cold ({overlap.cold_prospects}) = {overlap.warm_plus_cold} prospects, but only {overlap.total_prospects} distinct brands:
                {' '}{overlap.both_kinds} brands came through both a warm and a cold campaign. Campaign rows below count each brand once per campaign.</div>
            </div>
          )}
        </div>
      )}

      <Card title="Stage counts and decision flag">
        <TableWrap>
          <table className="data">
            <thead>
              <tr>
                <th>Campaign</th><th>Kind</th><th className="r">Prospects</th><th className="r">Replied</th><th className="r" title="Brands with a positive reply">Conversations<br/>(positive)</th>
                <th className="r">Meetings</th><th className="r">Qualified</th><th className="r">Idle qual.</th><th className="r">Opps</th>
                <th className="r">Proposals</th><th className="r">Confirmed</th><th className="r">Lost</th><th className="r">Open</th>
                <th className="r">Confirmed value</th><th className="r">Cash</th><th>Flag</th>
              </tr>
            </thead>
            <tbody>
              {camps.map((c) => (
                <tr key={c.sponsor_campaign_id}>
                  <td><div className="font-semibold">{c.campaign_name}</div><div className="text-xs text-muted">{c.sponsor_campaign_id} · {c.channel} · {c.owner_name}</div></td>
                  <td><KindPill kind={c.kind} /></td>
                  <td className="r">{c.prospects}</td><td className="r">{c.replied_brands}</td><td className="r">{c.positive_reply_brands}</td>
                  <td className="r">{c.meeting_held_brands}</td><td className="r">{c.qualified_brands}</td>
                  <td className={`r ${c.idle_qualified_brands ? 'font-semibold text-warn' : ''}`}>{c.idle_qualified_brands}</td>
                  <td className="r">{c.opportunities}</td><td className="r">{c.proposals}</td>
                  <td className={`r font-semibold ${c.confirmed === 0 ? 'text-bad' : ''}`}>{c.confirmed}</td>
                  <td className="r">{c.lost}</td><td className="r">{c.open_opportunities}</td>
                  <td className="r">{lakh(c.confirmed_value_inr, 2)}</td><td className="r">{lakh(c.confirmed_cash_inr, 2)}</td>
                  <td><Flag flag={c.flag} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        <div className="mt-3 space-y-1.5">
          {camps.map((c) => (
            <div key={c.sponsor_campaign_id} className="flex gap-2 text-xs"><Flag flag={c.flag} /><span><b>{c.sponsor_campaign_id}</b>: {c.flag_reason}</span></div>
          ))}
        </div>
      </Card>

      <Card title="Conversion and reply rate by touch" subtitle="Touch = 1st, 2nd, 3rd+ outreach_sent to the same contact. Reply rate = replies / sends.">
        <TableWrap>
          <table className="data">
            <thead>
              <tr>
                <th>Campaign</th><th className="r">Prospect → positive</th><th className="r" title="Share of qualified brands that have a deal">Qualified with a deal</th><th className="r">Opp → confirmed</th>
                <th className="r">Prospect → confirmed</th><th className="r">Proposal in 7 days</th>
                <th className="r">Touch 1 (sends · reply)</th><th className="r">Touch 2</th><th className="r">Touch 3+</th>
                <th className="r">Follow-ups · positive</th>
              </tr>
            </thead>
            <tbody>
              {camps.map((c) => (
                <tr key={c.sponsor_campaign_id}>
                  <td className="font-medium">{c.sponsor_campaign_id} {c.campaign_name}</td>
                  <td className="r">{pct(c.rate_prospect_to_positive)}</td><td className="r">{pct(c.rate_qualified_to_opportunity)}</td>
                  <td className="r">{pct(c.rate_opportunity_to_confirmed)}</td><td className="r">{pct(c.rate_prospect_to_confirmed, 1)}</td>
                  <td className="r">{pct(c.proposal_sla_rate)}</td>
                  <td className="r">{c.touch1_sends ? `${c.touch1_sends} · ${pct(c.touch1_reply_rate)}` : '–'}</td>
                  <td className="r">{c.touch2_sends ? `${c.touch2_sends} · ${pct(c.touch2_reply_rate)}` : '–'}</td>
                  <td className="r">{c.touch3_sends ? `${c.touch3_sends} · ${pct(c.touch3_reply_rate)}` : '–'}</td>
                  <td className={`r ${c.follow_up_sends >= 30 && c.follow_up_positive === 0 ? 'font-semibold text-bad' : ''}`}>
                    {c.follow_up_sends} · {c.follow_up_positive}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="All outreach by touch number">
          <table className="data">
            <thead><tr><th>Touch</th><th className="r">Sends</th><th className="r">Replies</th><th className="r">Positive</th><th className="r">Reply rate</th><th className="r">Positive rate</th></tr></thead>
            <tbody>
              {touches.map((t) => (
                <tr key={t.touch}><td>{t.touch}</td><td className="r">{t.sends}</td><td className="r">{t.replies}</td>
                  <td className="r font-semibold">{t.positive_replies}</td><td className="r">{pct(t.reply_rate, 1)}</td><td className="r">{pct(t.positive_rate, 1)}</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title="By channel">
          <table className="data">
            <thead><tr><th>Channel</th><th className="r">Prospects</th><th className="r">Conversations (positive)</th><th className="r">Qualified</th><th className="r">Opps</th><th className="r">Confirmed</th><th className="r">Prospect → confirmed</th></tr></thead>
            <tbody>
              {channels.map((c, i) => c && (
                <tr key={CHANNELS[i]}><td>{CHANNELS[i]}</td><td className="r">{c.prospects}</td><td className="r">{c.positive_reply_brands}</td>
                  <td className="r">{c.qualified_brands}</td><td className="r">{c.opportunities}</td><td className="r font-semibold">{c.confirmed}</td>
                  <td className="r">{pct(c.rate_prospect_to_confirmed, 1)}</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Lost opportunities: did the ask go up?" subtitle="First vs highest proposed value in each lost deal's history.">
          <table className="data">
            <thead><tr><th>Deal</th><th>Campaign</th><th className="r">First ask</th><th className="r">Peak ask</th><th>Raised</th></tr></thead>
            <tbody>
              {lost.map((l) => (
                <tr key={l.opportunity_id}><td>{l.opportunity_name}</td><td className="text-muted">{l.campaign_name}</td>
                  <td className="r">{inr(l.first_ask_inr)}</td><td className="r">{inr(l.peak_ask_inr)}</td>
                  <td>{l.ask_raised ? <span className="font-semibold text-bad">yes</span> : 'no'}</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title="Sponsor activations" subtitle="Links between confirmed deals and attendee campaigns.">
          <Note tone="warn">Association only: an activation records that a sponsor supported an attendee campaign. It does not show the sponsor caused extra visitors or bigger deals.</Note>
          <table className="data mt-2">
            <thead><tr><th>Brand</th><th>Attendee campaign</th><th>Stage</th><th className="r">Confirmed value</th></tr></thead>
            <tbody>
              {acts.map((a) => (
                <tr key={a.activation_id}><td>{a.brand_name}</td><td>{a.attendee_campaign_name}</td><td>{a.stage}</td><td className="r">{inr(a.confirmed_value_inr)}</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>

      <Card title="Segments (industry)" subtitle={<>As of {istDate(asOf)}. Average deal two ways: all confirmed deals (cash + in-kind reported value) and cash only. Dormant = latest qualification dormant.{cutoffSnap ? <> At the pre-event cutoff (12 Apr 10:00) Mobility had <b>{cutoffSnap.mobility_dormant}</b> dormant brands.</> : null}</>}>
        <TableWrap>
          <table className="data">
            <thead><tr><th>Industry</th><th className="r">Brands</th><th className="r">Warm brands</th><th className="r">Qualified</th><th className="r">Engaged</th><th className="r">Dormant</th>
              <th className="r">Deals</th><th className="r">Signed</th><th className="r">Avg deal (all)</th><th className="r">Avg deal (cash only)</th><th className="r">Confirmed value</th></tr></thead>
            <tbody>
              {segments.map((g) => (
                <tr key={g.industry}><td className="font-medium">{g.industry}</td><td className="r">{g.brands}</td><td className="r">{g.warm_brands}</td>
                  <td className="r">{g.qualified}</td><td className="r">{g.engaged}</td><td className="r">{g.dormant}</td><td className="r">{g.opportunities}</td>
                  <td className="r font-semibold">{g.confirmed}</td><td className="r">{inr(g.avg_deal_all_inr)}</td><td className="r font-semibold">{inr(g.avg_deal_cash_inr)}</td>
                  <td className="r">{lakh(g.confirmed_value_inr)}</td></tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Card>

      <Card title="Manage campaigns: owners, dates, cost per ₹ raised" subtitle="Create campaigns, reassign owners, set planned start and end dates. Costs and campaign budgets are simulated [S] where the data has none; edit them on the Budgets page. Every change is in the edit log; Reset demo data restores the originals."
        right={<Link href={withAsOf('/budgets', asOf)} className="text-xs font-semibold text-accent">Cost table →</Link>}>
        <TableWrap>
          <table className="data">
            <thead><tr><th>Campaign</th><th>Channel</th><th>Owner</th><th>Planned start</th><th>Planned end</th><th></th></tr></thead>
            <tbody>{campaignList.map((c) => <CampaignRow key={c.sponsor_campaign_id} c={c as never} owners={owners as never} />)}</tbody>
          </table>
        </TableWrap>
        <table className="data mt-3">
          <thead><tr><th>Campaign / bet</th><th className="r">Budget</th><th className="r">Cost</th><th className="r">Raised (confirmed)</th><th className="r">Cost per ₹ raised</th></tr></thead>
          <tbody>
            {[...budgets.filter((b) => b.scope === 'campaign'), ...budgets.filter((b) => b.scope === 'initiative')].map((b) => (
              <tr key={b.scope + b.scope_id}><td>{b.scope === 'initiative' ? initiativeName(b.scope_id, b.name) : `${b.scope_id} ${b.name}`}</td>
                <td className="r">{inr(b.budget_inr)}{b.budget_source === 'simulated' ? <Sim /> : b.budget_source === 'assumption' ? ' [A]' : ''}</td>
                <td className="r">{inr(b.total_cost_inr)}{Number(b.total_cost_inr) > 0 && <Sim />}</td>
                <td className="r">{b.scope === 'campaign' ? inr(b.raised_inr) : '–'}</td>
                <td className="r">{b.scope === 'campaign' ? (b.cost_per_rupee_raised !== null ? `₹${Number(b.cost_per_rupee_raised).toFixed(3)}` : 'nothing raised') : '–'}</td></tr>
            ))}
          </tbody>
        </table>
        <div className="mt-4 border-t border-line pt-3">
          <div className="mb-2 text-xs font-semibold text-muted">New campaign</div>
          <NewCampaign owners={owners as never} />
        </div>
      </Card>
    </div>
  );
}
