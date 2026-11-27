# CampusFest 2026 sponsorship model v4. Tags: [D] dataset, [G] GHC experience, [A] assumption.
QR=36/44            # [D] warm brands that qualified
INB_Q=13/17         # [D] inbound form brands that qualified
WD=1/25             # [D] Cobalt Learning withdrew after signing; applied to new deals only
CASH=20/24          # [D] cash share of signed deals
AVG=100000          # [D] average cash deal ~Rs 1.0L
H_SIGN=1+2.5*3+2*3+1; H_LOST=1+2*3+0.5   # [G] effort per deal; 1h meeting length is [A]
def run(warm=44,inb=0,fnb=0,q2o=25/36,c_old=24/25,c_new=0.5,tiers=False,pf=0.70):
    extra_q=(warm-44)*QR+inb*INB_Q+fnb*0.25
    if abs(q2o-25/36)<1e-9: opps=25+extra_q*q2o
    else: opps=(36+extra_q)*q2o
    old=min(opps,25); new=opps-old
    deals=old*c_old+new*c_new*(1-WD)
    signed=deals*CASH*(AVG+(0.25*50000 if tiers else 0))
    return dict(opps=opps,deals=deals,signed=signed,cash=signed*pf,new=new)
L=lambda v:f"{v/1e5:.1f}L"
y25=run(); base=run(q2o=0.9)
S=dict(q2o=0.9,warm=59,inb=8,tiers=True,pf=0.85); st=run(**S)
print('2025',L(y25['cash']),'| base',L(base['cash']),f"({base['deals']:.1f} deals)",'| stretch',L(st['cash']),f"signed {L(st['signed'])} ({st['deals']:.1f} deals, {st['opps']:.0f} opps)")
print('signed multiple',round(st['signed']/y25['signed'],2))
def hrs(newopps,fixed=0,touch=0): nd=newopps*0.5*(1-WD); return fixed+touch+nd*H_SIGN+(newopps-nd)*H_LOST
bets=[('Warm-intro engine',dict(q2o=0.9,warm=59),1.0,lambda r,b:hrs(r['new']-b['new'],fixed=15*2,touch=15),10000),
      ('Upfront terms',dict(q2o=0.9,pf=0.85),0.7,lambda r,b:30,0),
      ('7-day rule',dict(q2o=0.9),1.0,lambda r,b:hrs(r['new']-y25['new']),0),
      ('Tier ladder',dict(q2o=0.9,tiers=True),0.4,lambda r,b:25,80000),
      ('Inbound sponsor page',dict(q2o=0.9,inb=8),0.5,lambda r,b:hrs(r['new']-b['new'],fixed=15,touch=8),5000),
      ('F&B package (not chosen)',dict(q2o=0.9,fnb=16),0.4,lambda r,b:hrs(r['new']-b['new'],fixed=8,touch=16),20000)]
print('\nstandalone (vs base; 7-day vs 2025)')
tot=0
for n,kw,conf,h,cost in bets:
    r=run(**kw); ref=y25 if n=='7-day rule' else base; inc=r['cash']-ref['cash']; hh=h(r,ref)
    if 'not' not in n: tot+=hh
    print(f"  {n:<26} +{L(inc)}  {hh:4.0f}h  conf {conf}  score {inc*conf/1e5:.2f}  budget Rs{cost:,}  Rs raised per Rs spent {'-' if cost==0 else round(inc/cost,1)}")
print('stacked:'); prev=y25['cash']
for n,kw in [('7-day',dict(q2o=0.9)),('warm',dict(q2o=0.9,warm=59)),('inbound',dict(q2o=0.9,warm=59,inb=8)),('tiers',dict(q2o=0.9,warm=59,inb=8,tiers=True)),('upfront',S)]:
    c=run(**kw)['cash']; print(f'  +{n:<8} {(c-prev)/1e5:+.1f} -> {c/1e5:.1f}'); prev=c
base_hours=44*1+24*H_SIGN+1*H_LOST
print(f'\nhours: base-pipeline work ~{base_hours:.0f}h + bets ~{tot:.0f}h = {base_hours+tot:.0f}h')
for w in [12,8]: print(f'  capacity {w} weeks x 10 people x 10h = {w*100}h')
per_extra=2+1+QR*0.9*(0.5*H_SIGN+0.5*H_LOST); spare=1200-(base_hours+tot); W=59+spare/per_extra
print(f'ceiling at 12 weeks: +{spare/per_extra:.0f} warm brands -> {W:.0f}: cash {L(run(**{**S,"warm":W})["cash"])}')
print('\nclose-rate stress (all warm opportunities):')
for c in [0.6,0.4]:
    b=run(q2o=0.9,c_old=c,c_new=min(c,0.5)); s=run(**{**S,'c_old':c,'c_new':min(c,0.5)})
    print(f'  {c:.0%}: base {L(b["cash"])} stretch {L(s["cash"])}')
