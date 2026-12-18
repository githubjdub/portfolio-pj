# Second pass: state-specific phase-outs, recaptures and credits, from the same PolicyEngine 2026 parameters.
exec(open('gen_states.py').read().split('T = {}')[0])
import json
T = json.load(open('states2026.json'))
i = lambda st: getattr(P, st.lower()).tax.income
sa = lambda x: [[t if not math.isinf(t) else -1e15, a] for t, a in zip(x.thresholds, x.amounts)]
def sas(node, s='single', m='joint', h='head_of_household'):
    return {'s': sa(getattr(node, s)), 'm': sa(getattr(node, m)), 'h': sa(getattr(node, h))}
def mr(x): return [[t, r] for t, r in zip(x.thresholds, x.rates)]
# Married couples may file separately on one return and pay the lower total.
for st in ['AR', 'DE', 'DC', 'KY', 'MT', 'VA', 'IA', 'MS', 'WV']:
    T[st]['split'] = True
# Connecticut: phase-out add-back, benefit recaptures, personal credit rate
a = i('CT')
step = lambda n: {'start': fs(n.start), 'inc': fs(n.increment), 'amt': fs(n.amount), 'max': fs(n.max_amount)}
T['CT']['steps'] = [step(a.add_back), step(a.recapture.low), step(a.recapture.middle), step(a.recapture.high)]
T['CT']['pcrRate'] = sas(a.agi)
# Maine: deduction and exemption phase-outs, dependent credit phase-out, 2% surcharge
a = i('ME')
T['ME']['sdPhaseLinear'] = {'start': fs(a.deductions.phase_out.start), 'width': fs(a.deductions.phase_out.width)}
T['ME']['pexPhaseLinear'] = {'start': fs(a.deductions.personal_exemption.phaseout.start), 'width': fs(a.deductions.personal_exemption.phaseout.width)}
d = a.credits.dependent_exemption.phase_out
T['ME']['dcrPhase'] = {'start': fs(d.start), 'inc': d.increment, 'amt': d.step}
T['ME']['sur'] = [round(a.surcharge.rate * 100, 4), fs(a.surcharge.threshold)]
# Minnesota: standard deduction and dependent exemption reductions
a = i('MN'); r = a.deductions.standard.reduction
T['MN']['mnSd'] = {'low': fs(r.agi_threshold.low), 'high': fs(r.agi_threshold.high), 'lowRate': r.excess_agi_fraction.low, 'highRate': r.excess_agi_fraction.high, 'alt': r.alternate.income_threshold, 'altRate': r.alternate.rate}
T['MN']['exPhase'] = {'start': fs(a.exemptions.agi_threshold), 'step': fs(a.exemptions.agi_step_size), 'frac': a.exemptions.agi_step_fraction}
# New York supplemental tax (recapture of the lower brackets at high income)
a = i('NY'); s = a.supplemental
T['NY']['nySup'] = {'base': sas(s.recapture_base), 'inc': sas(s.incremental_benefit), 'minAgi': s.min_agi, 'len': s.phase_in_length}
# Rhode Island: deduction and exemptions shrink 20% per step above $261,000
a = i('RI')
T['RI']['phaseAll'] = {'start': a.exemption.reduction.start, 'inc': a.exemption.reduction.increment, 'pct': a.exemption.reduction.rate}
# Wisconsin: sliding standard deduction, married couple credit
a = i('WI')
T['WI']['wiSd'] = {'max': fs(a.deductions.standard.max), 'phase': {'s': mr(a.deductions.standard.phase_out.single), 'm': mr(a.deductions.standard.phase_out.joint), 'h': mr(a.deductions.standard.phase_out.head_of_household)}}
T['WI'].pop('sd', None)
T['WI']['mcc'] = {'rate': a.credits.married_couple.rate, 'max': a.credits.married_couple.max}
# California: exemption credits shrink $6 per $2,500 above the threshold
a = i('CA')
T['CA']['crPhase'] = {'start': fs(a.exemptions.phase_out.start), 'inc': fs(a.exemptions.phase_out.increment), 'amt': a.exemptions.phase_out.amount}
T['CA']['sur'] = [T['CA']['sur'][0], T['CA']['sur'][1]]
# Arizona: dependent credit shrinks 5% per $1,000 above the threshold
a = i('AZ'); r = a.credits.dependent_credit.reduction
T['AZ']['depCreditPhase'] = {'start': fs(r.start), 'inc': r.increment, 'pct': r.percentage}
# Ohio joint filing credit
a = i('OH'); j = a.credits.joint_filing
T['OH']['ohJoint'] = {'rate': sa(j.rate), 'cap': j.cap, 'min': j.income_threshold}
# South Carolina: dependent exemption, two-wage-earner credit
a = i('SC')
T['SC']['dex'] = a.deductions.dependent_exemption.amount
T['SC']['twoEarner'] = {'rate': a.credits.two_wage_earner.rate.rates[0], 'cap': a.credits.two_wage_earner.rate.thresholds[1]}
# Oregon: federal tax subtraction, capped by income
a = i('OR')
T['OR']['fedTaxSub'] = sas(a.subtractions.federal_tax_liability.cap)
# North Carolina child deduction
a = i('NC')
T['NC']['childDed'] = sas(a.deductions.child)
# Missouri: part of federal tax is deductible
a = i('MO'); f = a.deductions.federal_income_tax
T['MO']['fedTaxDed'] = {'rate': sa(f.rate), 'cap': fs(f.cap)}
# Massachusetts: Social Security and Medicare paid, up to $2,000 a worker
T['MA']['ficaDed'] = i('MA').deductions.public_retirement_contributions
# Maryland: two-income subtraction; dependents use the filing status table
T['MD']['twoIncome'] = 1200
T['MD'].pop('dexTableFromSingle', None); T['MD']['dexFromTable'] = True
# New Mexico: deduction for dependents beyond the first; low and middle income exemption
a = i('NM')
T['NM']['certDeps'] = fs(a.deductions.certain_dependents.amount)
l = a.exemptions.low_and_middle_income
T['NM']['lmiEx'] = {'max': l.max_amount, 'limit': fs(l.income_limit), 'start': fs(l.reduction.income_threshold), 'rate': fs(l.reduction.rate)}
# Colorado adds back federal deductions above $1,000 ($2,000 joint) when AGI is over $300,000
a = i('CO').additions.federal_deductions
T['CO']['fedDedAddback'] = {'agi': a.agi_threshold, 'keep': fs(a.exemption)}
# North Dakota marriage penalty credit
m = i('ND').credits.marriage_penalty
T['ND']['ndMpc'] = {'base': m.taxable_income_base, 'max': round(m.maximum)}
print('MS', T['MS']['b'])
json.dump(T, open('states2026.json', 'w'), default=float)
# Mississippi: spouses report in two columns and can share deductions, so the zero bracket is effectively doubled.
T = json.load(open('states2026.json'))
T['MS'].pop('split', None)
T['MS']['b']['m'] = [[r, t * 2] for r, t in T['MS']['b']['s']]
json.dump(T, open('states2026.json', 'w'), default=float)
# Arkansas: above the high-income threshold, a separate rate table applies to all income, less a small bracket adjustment.
T = json.load(open('states2026.json'))
h = i('AR').rates.main.high_income
T['AR']['arHigh'] = {'thr': h.threshold, 'b': br(h.rate), 'adj': [[t, a] for t, a in zip(h.bracket_adjustment.thresholds, h.bracket_adjustment.amounts)]}
T['AR']['dcr'] = T['AR']['pcr']  # the $29 personal credit also applies per dependent
# Missouri: a married couple's income is taxed in two columns, each through the full rate table.
T['MO']['columns'] = True
T['WV'].pop('split', None)
# Minnesota marriage credit
m = i('MN').credits.marriage
T['MN']['mnMarriage'] = {'max': m.maximum_amount, 'minEach': m.minimum_individual_income, 'minTaxable': m.minimum_taxable_income, 'sdFrac': m.standard_deduction_fraction}
print('ARHIGH', T['AR']['arHigh']['b'], T['AR']['arHigh']['thr'])
json.dump(T, open('states2026.json', 'w'), default=float)
T = json.load(open('states2026.json'))
mm = T['MN'].pop('mnMarriage')
T['MN']['mpc'] = {'base': mm['sdFrac'] * T['MN']['sd']['m'], 'max': mm['max']}
T['ND']['mpc'] = T['ND'].pop('ndMpc')
json.dump(T, open('states2026.json', 'w'), default=float)
T = json.load(open('states2026.json'))
c = i('OK').credits.child
T['OK']['okCtc'] = {'frac': c.ctc_fraction, 'agi': c.agi_limit}
f = i('PA').forgiveness
T['PA']['paForgive'] = {'base': f.base, 'dep': f.dependent_rate, 'inc': f.rate_increment, 'back': f.tax_back}
json.dump(T, open('states2026.json', 'w'), default=float)
