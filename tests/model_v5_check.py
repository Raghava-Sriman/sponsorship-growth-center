# Prints every number the app's SQL port of sponsor_model_v5.py must reproduce, as JSON.
# Uses run() and the constants from sponsor_model_v5.py unchanged (the import also runs its prints, which are discarded).
import contextlib, io, json, os, sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
with contextlib.redirect_stdout(io.StringIO()):
    import sponsor_model_v5 as m

run, QR, H_SIGN, H_LOST = m.run, m.QR, m.H_SIGN, m.H_LOST
L = lambda v: round(v / 1e5, 1)
out = {}
y25 = run()
base7 = run(q2o=0.9)
for k, kw in {'2025': {}, **m.SC}.items():
    r = run(**kw)
    out[k] = dict(opps=round(r['opps'], 2), deals=round(r['deals'], 2), signed=L(r['signed']), cash=L(r['cash']))

prev = y25['cash']; stack = []
for n, kw in [('7-day', dict(q2o=0.9)), ('warm', dict(q2o=0.9, warm=59)), ('inbound', dict(q2o=0.9, warm=59, inb=8)),
              ('addons', dict(q2o=0.9, warm=59, inb=8, addon=True)), ('payment_terms', m.SC['Stretch'])]:
    c = run(**kw)['cash']; stack.append(dict(step=n, adds=round((c - prev) / 1e5, 1), total=L(c))); prev = c
out['stack'] = stack

# Standalone: each bet alone vs the base pipeline with the 7-day rule (the 7-day rule vs 2025), as in v4.
sa = {'payment_terms': run(q2o=0.9, pf=0.85)['cash'] - base7['cash'],
      'seven_day': base7['cash'] - y25['cash'],
      'warm': run(q2o=0.9, warm=59)['cash'] - base7['cash'],
      'addons': run(q2o=0.9, addon=True)['cash'] - base7['cash'],
      'inbound': run(q2o=0.9, inb=8)['cash'] - base7['cash']}
conf = {'payment_terms': 0.7, 'seven_day': 1.0, 'warm': 1.0, 'addons': 0.4, 'inbound': 0.5}
out['standalone'] = {k: dict(adds=round(v / 1e5, 1), score=round(v * conf[k] / 1e5, 2)) for k, v in sa.items()}

S = m.SC['Stretch']
out['inventory_ceiling'] = L(run(**{**S, 'warm': 200, 'cap': m.SLOTS})['cash'])
per_extra = 2 + 1 + QR * 0.9 * (0.5 * H_SIGN + 0.5 * H_LOST); base_h = 44 + 24 * H_SIGN + H_LOST
spare = 1200 - (base_h + m.bets_h); W = 59 + spare / per_extra
out['hours'] = dict(pipeline=round(base_h), bets=m.bets_h, total=round(base_h + m.bets_h), ceiling_warm=round(W),
                    hours_ceiling=L(run(**{**S, 'warm': W})['cash']))
out['ceiling'] = min(out['inventory_ceiling'], out['hours']['hours_ceiling'])
out['referral'] = round(24 * 2 * 0.30, 1)
# What-ifs: Base scenario with a different close rate; stretch with a different repeat-type (renewal) rate.
out['whatif_base_close'] = {str(c): L(run(**{**m.SC['Base'], 'close': c})['cash']) for c in (0.4, 0.5, 0.7)}
out['whatif_stretch_renewal'] = {str(c): L(run(**{**S, 'c_old': c})['cash']) for c in (0.6, 0.8)}
print(json.dumps(out))
