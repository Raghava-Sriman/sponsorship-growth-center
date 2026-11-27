WB25=44; QR=36/44; WD=1/25; CASH=20/24; AVG=100000
H_SIGN=1+2.5*3+2*3+1; H_LOST=1+2*3+0.5
def run(warm=44, q2o=25/36, c_old=24/25, c_new=0.5, fnb=False, tiers=False, pf=0.70):
    qual_warm=warm*QR; fq=16*0.25 if fnb else 0
    if abs(q2o-25/36)<1e-9: opps=25+(warm-44)*QR*q2o+fq*q2o
    else: opps=(qual_warm+fq)*q2o
    old=min(opps,25); new=opps-old
    deals=old*c_old + new*c_new*(1-WD)
    avg=AVG+(0.25*50000 if tiers else 0); signed=deals*CASH*avg
    return dict(opps=opps,deals=deals,signed=signed,cash=signed*pf)
f=lambda r:f"opps {r['opps']:4.1f} deals {r['deals']:4.1f} signed {r['signed']/1e5:4.1f}L cash {r['cash']/1e5:4.1f}L"
y25=run(); base=run(q2o=0.9); st=dict(q2o=0.9,warm=59,fnb=True,tiers=True,pf=0.85); S=run(**st)
print('2025  ',f(y25)); print('base  ',f(base)); print('stretch',f(S))
# waterfall stacked
steps=[('7-day rule',dict(q2o=0.9)),('warm engine',dict(q2o=0.9,warm=59)),('F&B package',dict(q2o=0.9,warm=59,fnb=True)),
       ('tier ladder',dict(q2o=0.9,warm=59,fnb=True,tiers=True)),('upfront terms',st)]
prev=y25['cash']
for n,kw in steps: c=run(**kw)['cash']; print(f'  +{n:<14} {(c-prev)/1e5:+.1f}L -> {c/1e5:.1f}L'); prev=c
print('signed cash multiple stretch/2025', round(S['signed']/y25['signed'],2), ' base/2025', round(base['signed']/y25['signed'],2))
print('\nclose-rate sensitivity (all 2025-type warm opps close at c_old, new at min(c_old,0.5)):')
for c in [0.96,0.75,0.6,0.5]:
    b=run(q2o=0.9,c_old=c,c_new=min(c,0.5)); s=run(**{**st,'c_old':c,'c_new':min(c,0.5)})
    print(f'  c={c:.2f}: base {b["cash"]/1e5:.1f}L ({b["deals"]:.0f} deals)  stretch {s["cash"]/1e5:.1f}L ({s["deals"]:.0f} deals)')
# GHC benchmark: prospect->deal 10% vs data 25/180
print('\nprospect->signed: data',round(25/180,3),'GHC 0.10')
# capacity & ambition
hrs_per_extra_warm=2+1+QR*0.9*(0.5*H_SIGN+0.5*H_LOST); print('\nhours per extra warm brand',round(hrs_per_extra_warm,1))
spare=1100-845; extra=spare/hrs_per_extra_warm; W=59+extra; R=run(**{**st,'warm':W})
print(f'spare {spare}h -> +{extra:.0f} warm brands -> {W:.0f} warm brands: {f(R)}')
print('opps per person stretch', round(S['opps']/10,1))
