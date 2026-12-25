'use client';
import { useMemo, useState } from 'react';
import { inr, istDate, label, pct } from '@/lib/format';
import { searchable } from '@/lib/names';
import { TableWrap } from '@/components/ui';
import { StageChanger, TierPicker } from '@/components/pipeline';

export type DealRow = {
  opportunity_id: string; opportunity_name: string; industry: string; kind: string; sponsor_campaign_id: string; support_type: string;
  proposed_value_inr: number; confirmed_value_inr: number; owner_name: string; days_since_change: number; stage: string; is_open: boolean;
  chance: number | null; expected_sign_date: string | null; close_reason: string | null; tier: string | null; addon: boolean; brand_name: string;
};

// Next action by stage [A]: one plain instruction on every deal.
const NEXT: Record<string, string> = {
  prospecting: 'Send the first message', contacted: 'Send the proposal', proposal_sent: 'Follow up and negotiate',
  negotiating: 'Get the agreement signed', partner_confirmed: 'Check the invoice and collect', lost: 'Log the reason', withdrawn: 'Log the reason',
};
type Key = 'name' | 'value' | 'chance' | 'owner' | 'age' | 'stage';
const STAGE_ORDER = ['negotiating', 'proposal_sent', 'contacted', 'prospecting', 'partner_confirmed', 'lost', 'withdrawn'];

export default function DealTable({ rows, asOf, maxH = '38rem' }: { rows: DealRow[]; asOf: string; maxH?: string }) {
  const [q, setQ] = useState('');
  const [key, setKey] = useState<Key>('stage');
  const [asc, setAsc] = useState(true);
  const view = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const f = needle
      ? rows.filter((r) => searchable(`${r.opportunity_name} ${r.opportunity_id} ${r.brand_name} ${r.owner_name} ${r.industry} ${r.stage} ${r.sponsor_campaign_id} ${r.kind}`).includes(needle))
      : rows;
    const val = (r: DealRow): number | string =>
      key === 'name' ? r.opportunity_name
        : key === 'value' ? Number(r.confirmed_value_inr || r.proposed_value_inr)
          : key === 'chance' ? (r.chance ?? -1)
            : key === 'owner' ? r.owner_name
              : key === 'age' ? Number(r.days_since_change)
                : STAGE_ORDER.indexOf(r.stage);
    return [...f].sort((a, b) => {
      const x = val(a), y = val(b);
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
      return (asc ? c : -c) || Number(b.days_since_change) - Number(a.days_since_change);
    });
  }, [rows, q, key, asc]);
  const th = (k: Key, text: string, cls = '', title?: string) => (
    <th className={cls} title={title} aria-sort={key === k ? (asc ? 'ascending' : 'descending') : 'none'}>
      <button className="font-semibold" onClick={() => { if (key === k) setAsc(!asc); else { setKey(k); setAsc(true); } }}>{text}{key === k ? (asc ? ' ▲' : ' ▼') : ''}</button>
    </th>
  );
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search deal, brand, owner, stage" aria-label="Search deals" className="w-64 max-w-full" />
        <span className="text-xs text-muted" role="status">{q.trim() ? <b className="text-ink">Filtered by &ldquo;{q.trim()}&rdquo;: {view.length} of {rows.length} deals</b> : `${rows.length} deals`}</span>
        {q.trim() && <button className="btn" onClick={() => setQ('')}>Clear filter</button>}
      </div>
      <TableWrap maxH={maxH}>
        <table className="data">
          <thead><tr>{th('name', 'Deal')}<th>Next action</th>{th('value', 'Value', 'r')}
            {th('chance', 'Chance of closing', 'r', 'Chance this open deal signs before the event, from the one forecast engine (same number in Copilot and the forecast)')}
            {th('owner', 'Owner')}{th('age', 'Days in stage', 'r', 'Days since the last stage change')}{th('stage', 'Stage')}<th>2026 tier</th></tr></thead>
          <tbody>
            {view.length === 0 && <tr><td colSpan={8} className="text-muted">No deals match. Clear the search to see all {rows.length}.</td></tr>}
            {view.map((o) => (
              <tr key={o.opportunity_id}>
                <td><div className="font-medium">{o.opportunity_name}</div><div className="text-xs font-normal text-muted">{o.opportunity_id} · {o.industry} · {o.kind} {o.sponsor_campaign_id}{o.support_type === 'cash' ? '' : ' · in-kind'}</div>
                  {o.expected_sign_date && o.is_open && <div className="text-[11px] text-muted">expected sign {istDate(o.expected_sign_date)}</div>}
                  {o.close_reason && !o.is_open && <div className="text-[11px] text-bad">{label(o.stage)}: {o.close_reason}</div>}</td>
                <td>{o.is_open && o.days_since_change >= 14 ? <b className="text-bad">Quiet {o.days_since_change} days. </b> : null}{NEXT[o.stage] ?? '–'}</td>
                <td className="r">{o.confirmed_value_inr ? <>{inr(o.confirmed_value_inr)}<div className="text-[10px] text-muted">confirmed</div></> : <>{inr(o.proposed_value_inr)}<div className="text-[10px] text-muted">{['prospecting', 'contacted'].includes(o.stage) ? 'estimate' : 'proposed'}</div></>}</td>
                <td className="r minor">{o.is_open && o.chance !== null ? pct(o.chance) : '–'}</td>
                <td className="whitespace-nowrap">{o.owner_name}</td>
                <td className={`r minor ${o.is_open && o.days_since_change >= 14 ? 'font-semibold text-bad' : ''}`}>{o.days_since_change}</td>
                <td><StageChanger opportunityId={o.opportunity_id} stage={o.stage} asOf={asOf} /></td>
                <td className="minor"><TierPicker opportunityId={o.opportunity_id} tier={o.tier} addon={o.addon} asOf={asOf} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </div>
  );
}
