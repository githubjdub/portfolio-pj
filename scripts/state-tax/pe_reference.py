import json, sys, itertools, time
from policyengine_us import Simulation
STATES = 'AL AZ AR CA CO CT DE DC GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NJ NM NY NC ND OH OK OR PA RI SC UT VT VA WV WI AK FL NV NH SD TN TX WA WY'.split()
WAGES = [15000, 40000, 75000, 150000, 400000, 1500000]
def sit(state, wages, joint, kids, extra=None):
    people = {'you': {'age': {2026: 40}, 'employment_income': {2026: wages if not joint else wages * 0.6}}}
    members = ['you']
    if joint:
        people['spouse'] = {'age': {2026: 40}, 'employment_income': {2026: wages * 0.4}}; members.append('spouse')
    for i in range(kids):
        people[f'kid{i}'] = {'age': {2026: 8 + i}}; members.append(f'kid{i}')
    if extra: people['you'].update(extra)
    return {'people': people, 'tax_units': {'tu': {'members': members}}, 'spm_units': {'s': {'members': members}},
            'households': {'h': {'members': members, 'state_name': {2026: state}}}, 'families': {'f': {'members': members}},
            'marital_units': {'m': {'members': ['you', 'spouse']} if joint else {'members': ['you']}}}
out = []
t = time.time()
for st in STATES:
    for wages, joint, kids in itertools.product(WAGES, [False, True], [0, 2]):
        s = Simulation(situation=sit(st, wages, joint, kids))
        row = dict(st=st, wages=wages, joint=joint, kids=kids,
                   before=float(s.calculate('state_income_tax_before_refundable_credits', 2026)[0]),
                   tax=float(s.calculate('state_income_tax', 2026)[0]),
                   agi=float(s.calculate('adjusted_gross_income', 2026)[0]),
                   fti=float(s.calculate('taxable_income', 2026)[0]))
        out.append(row)
    print(st, round(time.time() - t), file=sys.stderr, flush=True)
json.dump(out, open('pe_reference.json', 'w'))
