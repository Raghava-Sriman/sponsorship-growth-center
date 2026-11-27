exec(open('sponsor_analysis.py').read().split("print('\\n================ CAMPAIGN FUNNEL")[0].replace("print(","(lambda *a,**k:None)("))
import pandas as pd
o=latest(oh,'opportunity_id',CUT).merge(op[['opportunity_id','sponsor_campaign_id','support_type']],on='opportunity_id')
q=latest(bq,'brand_id',CUT); ixc=ix[ix.occurred_at<=CUT]
root=ixc[ixc.event_type.isin(['outreach_sent','introduction_received','web_inbound'])]
WARM=['SC02','SC04','SC05']
# 2025 funnel in brief's stages
ever=oh.groupby('opportunity_id').stage.apply(set)
print('2025 funnel: prospects',root.brand_id.nunique(),'| conversations (positive reply)',ixc[ixc.outcome=="positive"].brand_id.nunique(),
 '| meetings',ixc[ixc.event_type=="meeting_held"].brand_id.nunique(),'| proposals',ever.apply(lambda s:'proposal_sent' in s).sum(),
 '| signed ever',ever.apply(lambda s:'partner_confirmed' in s).sum(),'| standing',(o.stage=='partner_confirmed').sum())
cf=o[o.stage=='partner_confirmed']; cash=cf[cf.support_type=='cash']
print('cash deals',len(cash),'cash value',cash.confirmed_value_inr.sum(),'avg cash deal',cash.confirmed_value_inr.mean())
wb=root[root.sponsor_campaign_id.isin(WARM)].brand_id.nunique()
wq=q[(q.sponsor_campaign_id.isin(WARM))&(q.qualification_status=='qualified')]
wo=o[o.sponsor_campaign_id.isin(WARM)]
print('warm brands',wb,'warm qualified',len(wq),'warm opps',len(wo),'warm confirmed',(wo.stage=='partner_confirmed').sum(),
      'idle warm qualified',(~wq.brand_id.isin(o.brand_id)).sum())
actv=cf[cf.opportunity_id.isin(act.opportunity_id)]; non=cf[~cf.opportunity_id.isin(act.opportunity_id)]
print('activated avg',actv.confirmed_value_inr.mean(),'non-activated avg',non.confirmed_value_inr.mean())
first_conf=oh[oh.stage=='partner_confirmed'].groupby('opportunity_id').effective_at.min()
print('confirmed within 30 days of event', (first_conf>='2025-03-13').sum(),'of',len(first_conf))

# ---------- 2026 model ----------
A=dict(cash_share=20/24, avg_cash=cash.confirmed_value_inr.mean(), withdraw=1/25, prefest=0.70,
       warm_q=len(wq)/wb, q_to_opp_2025=len(wo)/len(wq), close_existing=24/25)
def run(name, warm_brands, q_to_opp, close_new, extra_deals_other=0, upsell_share=0, upsell_amt=0, prefest=0.70):
    qual=warm_brands*A['warm_q']; opps=qual*q_to_opp
    base_opps=25*(warm_brands/wb) if False else 25
    # 2025's 24 standing warm deals are already net of withdrawals; apply the 1-in-25 withdrawal only to NEW deals
    existing=min(opps,25)*A['close_existing']; new=(max(opps-25,0)*close_new+extra_deals_other)*(1-A['withdraw'])
    deals=existing+new; signed=deals; cashdeals=signed*A['cash_share']
    avg=A['avg_cash']+upsell_share*upsell_amt
    signed_cash=cashdeals*avg; collected=signed_cash*prefest
    print(f"{name:<28} warm {warm_brands:>3} qual {qual:5.1f} opps {opps:5.1f} deals {deals:5.1f} standing {signed:5.1f} cash deals {cashdeals:5.1f} avg {avg/1e5:4.2f}L signed cash {signed_cash/1e5:5.1f}L collected pre-fest {collected/1e5:5.1f}L")
    return collected
print()
r0=run('2025 replay (est.)',44,A['q_to_opp_2025'],0)
r1=run('Base: SLA only',44,0.90,0.50)
r2=run('+ warm intro engine',59,0.90,0.50)
r3=run('+ CSR/HR pool test',59,0.90,0.50,extra_deals_other=3)
r4=run('+ activation bundles',59,0.90,0.50,3,0.25,50000)
r5=run('Stretch (+ advance incentive)',59,0.90,0.50,3,0.25,50000,0.85)
print('\nsensitivity: base with new-opp close 30%'); run('base low',44,0.90,0.30)
print('sensitivity: stretch with prefest 70% and close 30%'); run('stretch low',59,0.90,0.30,3,0.25,50000,0.70)
