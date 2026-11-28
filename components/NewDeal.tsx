'use client';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { act, endOfDayIst } from '@/lib/client';

type Brand = { brand_id: string; brand_name: string; industry: string | null; owner_id: string | null; owner_name: string | null };
type Campaign = { sponsor_campaign_id: string; campaign_name: string; channel: string; kind: string };
type Owner = { owner_id: string; owner_name: string };
type Tier = { tier: string; price_inr: number | string };

const STAGES = ['prospecting', 'contacted', 'proposal_sent', 'negotiating', 'partner_confirmed'];
const short = (n: number) => (n >= 100000 ? `${n / 100000}L` : `${n / 1000}k`);

// "New deal": pick an existing brand (searchable) or create one, then the deal fields. Writes a brand (if new), a qualification
// version, an opportunity and its history row dated to the as-of date, with U-prefixed ids (see sql/06_deals.sql).
export function NewDealButton({ asOf, brands, campaigns, owners, tiers, review, plus }: {
  asOf: string; brands: Brand[]; campaigns: Campaign[]; owners: Owner[]; tiers: Tier[]; review?: boolean; plus?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [mode, setMode] = useState<'existing' | 'new'>('existing');
  const [q, setQ] = useState('');
  const [brandId, setBrandId] = useState('');
  const [name, setName] = useState('');
  const [industry, setIndustry] = useState('');
  const [brandOwner, setBrandOwner] = useState('');
  const [campaign, setCampaign] = useState('');
  const [tier, setTier] = useState('');
  const [value, setValue] = useState('');
  const [support, setSupport] = useState('cash');
  const [account, setAccount] = useState('');
  const [stage, setStage] = useState('proposal_sent');
  const [sign, setSign] = useState('');

  const industries = useMemo(() => [...new Set(brands.map((b) => b.industry).filter(Boolean) as string[])].sort(), [brands]);
  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    return brands.filter((b) => !s || b.brand_name.toLowerCase().includes(s)).slice(0, 8);
  }, [brands, q]);
  const picked = brands.find((b) => b.brand_id === brandId);
  const duplicate = mode === 'new' && name.trim() !== '' &&
    brands.some((b) => b.brand_name.trim().replace(/ +/g, ' ').toLowerCase() === name.trim().replace(/ +/g, ' ').toLowerCase());
  const price = tiers.find((t) => t.tier === tier)?.price_inr;

  const submit = async () => {
    setBusy(true); setMsg(null);
    try {
      await act('new_deal', {
        brand_id: mode === 'existing' ? brandId : undefined,
        brand_name: mode === 'new' ? name : undefined, industry: mode === 'new' ? industry : undefined,
        brand_owner_id: mode === 'new' ? brandOwner : undefined,
        campaign_id: campaign, tier: tier || undefined, value_inr: value === '' ? undefined : Number(value),
        support_type: support, owner_id: account || (mode === 'existing' ? picked?.owner_id ?? undefined : brandOwner) || undefined,
        stage, expected_sign_date: sign || undefined, effective_at: endOfDayIst(asOf),
      }, asOf);
      setOpen(false); setQ(''); setBrandId(''); setName(''); setValue(''); setTier('');
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  };
  const ready = !duplicate && campaign !== '' && (tier !== '' || Number(value) > 0) &&
    (mode === 'existing' ? brandId !== '' : name.trim() !== '' && industry.trim() !== '' && brandOwner !== '');

  return (
    <>
      <button disabled={review} onClick={() => setOpen(true)} aria-label="New deal"
        title={review ? 'Review mode: results only, no new deals' : `Add a deal dated ${asOf}`}
        className={plus ? 'grid h-7 w-7 place-items-center rounded-full bg-accent-strong text-base font-bold leading-none text-white disabled:opacity-40'
          : 'rounded-md bg-accent-strong px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40'}>{plus ? '+' : 'New deal'}</button>
      {open && (
        <div className="fixed inset-0 z-50 grid place-items-start justify-center overflow-y-auto bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="New deal">
          <div className="w-full max-w-xl rounded-xl border border-line bg-surface p-4 shadow-xl">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-base font-semibold">New deal <span className="text-xs font-normal text-muted">dated {asOf}</span></h2>
              <button onClick={() => setOpen(false)} className="text-sm text-muted" aria-label="Close">✕</button>
            </div>
            <div className="mb-3 flex gap-2 text-xs">
              {(['existing', 'new'] as const).map((m) => (
                <button key={m} onClick={() => setMode(m)} className={`rounded-full px-3 py-1 ${mode === m ? 'bg-accent-strong font-semibold text-white' : 'border border-line'}`}>
                  {m === 'existing' ? 'Existing brand' : 'New brand'}</button>
              ))}
            </div>
            {mode === 'existing' ? (
              <div className="mb-3">
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search brands by name" aria-label="Search brands" className="w-full" />
                <ul className="mt-1 max-h-40 overflow-y-auto rounded border border-line text-sm">
                  {matches.map((b) => (
                    <li key={b.brand_id}>
                      <button onClick={() => { setBrandId(b.brand_id); setAccount(b.owner_id ?? ''); }}
                        className={`flex w-full justify-between px-2 py-1 text-left hover:bg-surface-2 ${brandId === b.brand_id ? 'bg-info-bg font-semibold' : ''}`}>
                        <span>{b.brand_name}</span><span className="text-xs text-muted">{b.industry} · {b.owner_name}</span></button>
                    </li>
                  ))}
                  {matches.length === 0 && <li className="px-2 py-1 text-xs text-muted">No brand matches. Use New brand.</li>}
                </ul>
                {picked && <p className="mt-1 text-xs text-muted">Selected: <b className="text-ink">{picked.brand_name}</b> ({picked.brand_id}). Qualified automatically if it is not already.</p>}
              </div>
            ) : (
              <div className="mb-3 grid grid-cols-2 gap-2 text-xs">
                <label className="col-span-2">Brand name<input value={name} onChange={(e) => setName(e.target.value)} className="mt-0.5 w-full" aria-label="Brand name" /></label>
                {duplicate && <p className="col-span-2 text-bad">A brand with this name already exists (case and spaces ignored). Choose it under Existing brand.</p>}
                <label>Industry<input list="nd-industries" value={industry} onChange={(e) => setIndustry(e.target.value)} className="mt-0.5 w-full" aria-label="Industry" /></label>
                <datalist id="nd-industries">{industries.map((i) => <option key={i} value={i} />)}</datalist>
                <label>Brand owner
                  <select value={brandOwner} onChange={(e) => setBrandOwner(e.target.value)} className="mt-0.5 w-full" aria-label="Brand owner">
                    <option value="">Choose…</option>{owners.map((o) => <option key={o.owner_id} value={o.owner_id}>{o.owner_name}</option>)}
                  </select></label>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label>Channel / campaign
                <select value={campaign} onChange={(e) => setCampaign(e.target.value)} className="mt-0.5 w-full" aria-label="Campaign">
                  <option value="">Choose…</option>
                  {campaigns.map((c) => <option key={c.sponsor_campaign_id} value={c.sponsor_campaign_id}>{c.sponsor_campaign_id} {c.campaign_name} ({c.kind})</option>)}
                </select></label>
              <label>Tier
                <select value={tier} onChange={(e) => setTier(e.target.value)} className="mt-0.5 w-full" aria-label="Tier">
                  <option value="">Custom value</option>
                  {tiers.map((t) => <option key={t.tier} value={t.tier}>{t.tier} · ₹{short(Number(t.price_inr))}</option>)}
                </select></label>
              <label>{tier ? `Value (₹, default ${price ? short(Number(price)) : ''})` : 'Value (₹)'}
                <input type="number" min="0" value={value} onChange={(e) => setValue(e.target.value)} className="mt-0.5 w-full" aria-label="Value" /></label>
              <label>Support type
                <select value={support} onChange={(e) => setSupport(e.target.value)} className="mt-0.5 w-full" aria-label="Support type">
                  <option value="cash">cash</option><option value="in_kind">in-kind</option></select></label>
              <label>Account owner
                <select value={account} onChange={(e) => setAccount(e.target.value)} className="mt-0.5 w-full" aria-label="Account owner">
                  <option value="">Same as brand owner</option>{owners.map((o) => <option key={o.owner_id} value={o.owner_id}>{o.owner_name}</option>)}
                </select></label>
              <label>Stage
                <select value={stage} onChange={(e) => setStage(e.target.value)} className="mt-0.5 w-full" aria-label="Stage">
                  {STAGES.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}</select></label>
              <label className="col-span-2">Expected sign date
                <input type="date" value={sign} onChange={(e) => setSign(e.target.value)} className="mt-0.5 w-full" aria-label="Expected sign date" /></label>
            </div>
            <p className="mt-2 text-[11px] text-muted">
              Saved as new rows with U ids (brand, qualification version, opportunity, history row) dated {asOf}; Gold and Title are refused when another sponsor in the
              same industry holds one. A confirmed cash deal gets a simulated invoice. Everything is logged in the edit log and removed by Reset demo data.
            </p>
            {msg && <p className="mt-2 text-xs text-bad">{msg}</p>}
            <div className="mt-3 flex justify-end gap-2">
              <button onClick={() => setOpen(false)} className="rounded-md border border-line px-3 py-1.5 text-xs">Cancel</button>
              <button disabled={busy || !ready} onClick={submit} className="rounded-md bg-accent-strong px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">{busy ? 'Saving…' : 'Add deal'}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
