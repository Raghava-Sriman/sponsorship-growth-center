import pandas as pd, numpy as np
pd.set_option('display.width',250)
S=pd.read_excel('data/Sponsor_Dataset.xlsx',sheet_name=None)
def dd(df,key):
    n=len(df); full=df.drop_duplicates(); k=full.drop_duplicates(key)
    print(f'  {key}: rows {n}, after exact dedupe {len(full)}, unique ids {len(k)}'); return k
print('Dedup check')
br=dd(S['Brands'],'brand_id'); ct=dd(S['Sponsor contacts'],'contact_id')
ix=dd(S['Sponsor interactions'],'interaction_id'); bq=dd(S['Brand qualification'],'history_id')
op=dd(S['Partner opportunities'],'opportunity_id'); oh=dd(S['Opportunity history'],'history_id')
act=S['Sponsor activations']; camp=S['Sponsor campaigns']
CUT=pd.Timestamp('2025-04-20 23:59:59'); PRE=pd.Timestamp('2025-04-11 23:59:59')
def latest(h,key,cut): h=h[h.effective_at<=cut]; return h.sort_values(['effective_at','history_id']).groupby(key).tail(1)
for name,cut in [('END 20 Apr',CUT),('PRE-EVENT 11 Apr',PRE)]:
    print('\n#####',name)
    q=latest(bq,'brand_id',cut); print('qualification:',dict(q.qualification_status.value_counts()))
    o=latest(oh,'opportunity_id',cut); print('opp stages:',dict(o.stage.value_counts()))
    print('confirmed value',o.confirmed_value_inr.sum(),' open pipeline (proposed, open stages)', o[o.stage.isin(['prospecting','contacted','proposal_sent','negotiating'])].proposed_value_inr.sum())
print('\nTargets'); print(S['Targets'].to_string())
print('industries',dict(br.industry.value_counts()))
print('titles',dict(ct.job_title.value_counts()))
print('interaction events',dict(ix.event_type.value_counts())); print('outcomes',dict(ix.outcome.value_counts()))
print('ix date range',ix.occurred_at.min(),ix.occurred_at.max())
print('support types',dict(op.support_type.value_counts()))

print('\n================ CAMPAIGN FUNNEL (brand level, as of 20 Apr)')
ixc=ix[ix.occurred_at<=CUT]
root=ixc[ixc.event_type.isin(['outreach_sent','introduction_received','web_inbound'])]
q=latest(bq,'brand_id',CUT); o=latest(oh,'opportunity_id',CUT).merge(op[['opportunity_id','sponsor_campaign_id','support_type','created_at','primary_contact_id']],on='opportunity_id')
rows=[]
for _,c in camp.iterrows():
    cid=c.sponsor_campaign_id; x=ixc[ixc.sponsor_campaign_id==cid]; r=root[root.sponsor_campaign_id==cid]
    oc=o[o.sponsor_campaign_id==cid]
    rows.append(dict(campaign=c.campaign_name, attempts=r.attempt_id.nunique(), touches=len(r),
      brands_touched=r.brand_id.nunique(),
      brands_replied=x[x.event_type=='replied'].brand_id.nunique(),
      brands_positive=x[x.outcome=='positive'].brand_id.nunique(),
      brands_meeting=x[x.event_type=='meeting_held'].brand_id.nunique(),
      optouts=x[x.event_type=='opt_out'].brand_id.nunique(),
      qualified=(q[(q.sponsor_campaign_id==cid)&(q.qualification_status=='qualified')]).brand_id.nunique(),
      opps=len(oc), confirmed=(oc.stage=='partner_confirmed').sum(), lost=oc.stage.isin(['lost','withdrawn']).sum(),
      conf_value=oc.confirmed_value_inr.sum(), open_value=oc[oc.stage.isin(['prospecting','contacted','proposal_sent','negotiating'])].proposed_value_inr.sum()))
F=pd.DataFrame(rows).set_index('campaign'); F.loc['TOTAL']=F.sum()
F['touch->confirm%']=(100*F.confirmed/F.brands_touched).round(1)
F['opp->confirm%']=(100*F.confirmed/F.opps).round(1)
F['avg_deal']=(F.conf_value/F.confirmed).round(0)
print(F.to_string())
print('distinct brands touched overall',root.brand_id.nunique(),'distinct brands with positive reply',ixc[ixc.outcome=="positive"].brand_id.nunique())
# does qualification campaign match opp campaign? brands with opps vs qualified
print('brands with opps',o.brand_id.nunique(),' opps per brand max',o.groupby('brand_id').size().max())
cf=o[o.stage=='partner_confirmed']
print('\nconfirmed deal size describe'); print(cf.confirmed_value_inr.describe()); print(cf.confirmed_value_inr.value_counts().sort_index())
print('confirmed by support type', cf.groupby('support_type').confirmed_value_inr.agg(['count','sum']))
# timing
first_conf=oh[oh.stage=='partner_confirmed'].groupby('opportunity_id').effective_at.min()
cf2=cf.set_index('opportunity_id').join(first_conf.rename('conf_at'))
cf2['days_to_close']=(cf2.conf_at-cf2.created_at).dt.days
print('\ndays created->confirmed'); print(cf2.days_to_close.describe())
print('confirmations by month', cf2.conf_at.dt.to_period('M').value_counts().sort_index().to_dict())
print('confirmed after 15 Mar target change', (cf2.conf_at>='2025-03-15').sum())
# stage reach conversion
ever=oh.groupby('opportunity_id').stage.apply(set)
order=['prospecting','contacted','proposal_sent','negotiating','partner_confirmed']
for s in order: print('ever reached',s,(ever.apply(lambda z:s in z)).sum())
print('ever proposal_sent and confirmed',ever.apply(lambda z:'proposal_sent' in z and 'partner_confirmed' in z).sum())
# lost stage before
for oid in o[o.stage.isin(['lost','withdrawn'])].opportunity_id:
    h=oh[oh.opportunity_id==oid].sort_values('effective_at'); print(' lost path',oid,list(h.stage),list(h.proposed_value_inr))
# industry
o2=o.merge(br[['brand_id','industry']],on='brand_id')
print('\nby industry'); print(o2.groupby('industry').agg(opps=('opportunity_id','count'),conf=('stage',lambda s:(s=='partner_confirmed').sum()),value=('confirmed_value_inr','sum')))
qi=q.merge(br[['brand_id','industry']],on='brand_id'); print(pd.crosstab(qi.industry,qi.qualification_status))
# owner
print('\nby owner'); print(o.groupby('owner_name').agg(opps=('opportunity_id','count'),conf=('stage',lambda s:(s=='partner_confirmed').sum()),value=('confirmed_value_inr','sum'),open=('proposed_value_inr',lambda s:0)))
# contact title
o3=o.merge(ct[['contact_id','job_title']],left_on='primary_contact_id',right_on='contact_id')
print(o3.groupby('job_title').agg(opps=('opportunity_id','count'),conf=('stage',lambda s:(s=='partner_confirmed').sum())))
# open pipeline detail
op_open=o[o.stage.isin(['prospecting','contacted','proposal_sent','negotiating'])]
print('\nopen pipeline'); print(op_open[['opportunity_name','stage','proposed_value_inr','owner_name','effective_at']].sort_values('stage').to_string())
# follow-ups: attempts per brand and reply rate by attempt number
r2=root.sort_values('occurred_at'); r2['n']=r2.groupby(['brand_id','sponsor_campaign_id']).cumcount()+1
rep=ixc[ixc.event_type=='replied'][['origin_interaction_id','outcome']]
r2=r2.merge(rep,left_on='interaction_id',right_on='origin_interaction_id',how='left')
print('\nreply rate by touch number')
rep=ixc[ixc.event_type=='replied'][['origin_interaction_id','outcome']].rename(columns={'outcome':'reply'})
r3=root[root.event_type=='outreach_sent'].sort_values('occurred_at').copy()
r3['n']=r3.groupby(['contact_id']).cumcount()+1
r3=r3.merge(rep,left_on='interaction_id',right_on='origin_interaction_id',how='left')
r3['n']=r3.n.clip(upper=4)
print(r3.groupby(['campaign_name','n']).agg(t=('interaction_id','count'),rep=('reply','count'),pos=('reply',lambda s:(s=='positive').sum())).to_string())
o4=o.merge(camp[['sponsor_campaign_id','channel','campaign_name']],on='sponsor_campaign_id')
o4['warm']=o4.channel.isin(['introduction','web_inbound'])
print(o4.groupby('campaign_name').agg(created_min=('created_at','min'),created_max=('created_at','max'),last_update=('effective_at','max'),stages=('stage',lambda s:dict(s.value_counts()))).to_string())
print(o4.groupby('warm').agg(opps=('opportunity_id','count'),conf=('stage',lambda s:(s=='partner_confirmed').sum()),proposed=('proposed_value_inr','mean')))
# max proposed value per opp & stage path for cold
for cid in ['SC01','SC03','SC06']:
    ids=o4[o4.sponsor_campaign_id==cid].opportunity_id
    paths=oh[oh.opportunity_id.isin(ids)].sort_values('effective_at').groupby('opportunity_id').stage.apply(lambda s:'>'.join(x[:4] for x in s))
    print(cid,paths.value_counts().to_dict())
# activations: are activation brands confirmed and value
print(act.merge(o[['opportunity_id','stage','confirmed_value_inr']],on='opportunity_id')[['brand_name','attendee_campaign_name','stage','confirmed_value_inr']])
# daily weeks timeline of confirmations vs targets
cw=cf2.conf_at.dt.to_period('W').value_counts().sort_index(); print(cw.to_string())
print('\n=== distinct brand funnel')
print('replied',ixc[ixc.event_type=="replied"].brand_id.nunique(),'positive',ixc[ixc.outcome=="positive"].brand_id.nunique(),'meeting held',ixc[ixc.event_type=="meeting_held"].brand_id.nunique())
qq=q[q.qualification_status=='qualified']
noopp=qq[~qq.brand_id.isin(o.brand_id)]
print('qualified brands',len(qq),'qualified w/o any opp',len(noopp)); print(noopp.groupby('source_campaign_name').size())
print('qualified w/ opp by campaign'); print(qq[qq.brand_id.isin(o.brand_id)].groupby('source_campaign_name').size())
# when did those become qualified
print(noopp[['brand_name','source_campaign_name','effective_at']].sort_values('effective_at').to_string())
