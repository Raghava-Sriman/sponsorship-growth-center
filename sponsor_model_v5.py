# CampusFest 2026 sponsorship model v5. [D] dataset (pre-event cutoff 12 Apr 2025 10:00), [G] GHC, [A] assumption.
QR=36/44; INB_Q=13/17; WD=1/25; CASH=20/24; AVG=100000
H_SIGN=1+2.5*3+2*3+1; H_LOST=1+2*3+0.5
def run(warm=44,inb=0,q2o=25/36,close=None,c_old=24/25,c_new=0.5,addon=False,pf=0.70,cap=None):
    extra=(warm-44)*QR+inb*INB_Q
    opps = 25+extra*q2o if abs(q2o-25/36)<1e-9 else (36+extra)*q2o
    if close is not None: deals=opps*close*(1-WD)
    else: old=min(opps,25); deals=old*c_old+(opps-old)*c_new*(1-WD)
    if cap: deals=min(deals,cap)
    avg=AVG+(0.25*50000 if addon else 0); signed=deals*CASH*avg
    return dict(opps=opps,deals=deals,signed=signed,cash=signed*pf)
L=lambda v:f"₹{v/1e5:.1f}L"
y25=run()
SC={'Downside':dict(q2o=0.9,close=0.40,pf=0.60),
    'Base':dict(q2o=0.9,warm=59,inb=8,close=0.60,pf=0.70),
    'Stretch':dict(q2o=0.9,warm=59,inb=8,addon=True,pf=0.85)}
print('2025 modelled', L(y25['cash']), 'from', L(y25['signed']), 'signed cash')
for k,v in SC.items():
    r=run(**v); print(f"{k:<9} opps {r['opps']:.0f} deals {r['deals']:.1f} signed {L(r['signed'])} cash {L(r['cash'])}  proposal->sign {r['deals']/r['opps']:.0%}")
S=SC['Stretch']; prev=y25['cash']
for n,kw in [('7-day',dict(q2o=0.9)),('warm',dict(q2o=0.9,warm=59)),('inbound',dict(q2o=0.9,warm=59,inb=8)),('packages',dict(q2o=0.9,warm=59,inb=8,addon=True)),('upfront',S)]:
    c=run(**kw)['cash']; print(f'  +{n:<9}{(c-prev)/1e5:+.1f} -> {c/1e5:.1f}'); prev=c
# ceilings
SLOTS=40  # [A] sponsor inventory: 1 Title, 8 Gold, 31 Partner/Associate slots incl. stalls and stage branding
inv=run(**{**S,'warm':200,'cap':SLOTS}); print('inventory ceiling (40 slots):',L(inv['cash']))
per_extra=2+1+QR*0.9*(0.5*H_SIGN+0.5*H_LOST); base_h=44+24*H_SIGN+H_LOST; bets_h=394
spare=1200-(base_h+bets_h); W=59+spare/per_extra; hr=run(**{**S,'warm':W}); print(f'hours ceiling: {W:.0f} warm brands, {hr["deals"]:.0f} deals, {L(hr["cash"])}')
print(f'hours: pipeline {base_h:.0f} + bets {bets_h} = {base_h+bets_h:.0f} of 1200')
# referral sourcing check for +15 warm: 24 sponsors x 2 asks x 30%
print('referral sourcing', 24*2*0.30)
