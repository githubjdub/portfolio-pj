# Builds the app's 2026 state income tax table from PolicyEngine's parameters (each cites the state's own documents).
import json, math
from policyengine_us import CountryTaxBenefitSystem
S = CountryTaxBenefitSystem()
P = S.parameters('2026-01-01').gov.states
def sc(x): return list(x.thresholds), [round(r * 100, 4) for r in x.rates]
def br(x):
    th, rt = sc(x); out = []
    for t, r in zip(th, rt):
        if math.isinf(t): continue
        if out and out[-1][0] == r: continue
        out.append([r, max(0, t)])
    return out
def single_amt(x): return [[max(0, t) if not math.isinf(t) else 0, a] for t, a in zip(x.thresholds, x.amounts)]  # [from, amount]
fs = lambda node: {'s': node.SINGLE, 'm': node.JOINT, 'h': node.HEAD_OF_HOUSEHOLD}
def brs(node, s='single', m='joint', h='head_of_household'):
    return {'s': br(getattr(node, s)), 'm': br(getattr(node, m)), 'h': br(getattr(node, h))}
fed = 'fed'
T = {}
i = lambda st: getattr(P, st.lower()).tax.income
# ---- no wage income tax ----
for st in ['AK', 'FL', 'NV', 'NH', 'SD', 'TN', 'TX', 'WY']: T[st] = {'none': True}
T['WA'] = {'none': True, 'note': 'No tax on wages. Washington taxes long-term capital gains above a high threshold, which isn’t included here.'}
# ---- states ----
a = i('AL'); T['AL'] = {'b': brs(a.rates), 'sd': {'s': a.deductions.standard.amount.max.SINGLE, 'm': a.deductions.standard.amount.max.JOINT, 'h': a.deductions.standard.amount.max.HEAD_OF_HOUSEHOLD},
  'sdMin': {'s': a.deductions.standard.amount.min.SINGLE, 'm': a.deductions.standard.amount.min.JOINT, 'h': a.deductions.standard.amount.min.HEAD_OF_HOUSEHOLD},
  'sdPhase': {'start': fs(a.deductions.standard.phase_out.threshold), 'step': fs(a.deductions.standard.phase_out.increment), 'cut': fs(a.deductions.standard.phase_out.rate)},
  'pex': fs(a.exemptions.personal), 'depTable': single_amt(a.exemptions.dependent), 'fedTaxDed': True}
a = i('AZ'); T['AZ'] = {'b': {'s': br(a.main.single), 'm': br(a.main.joint), 'h': br(a.main.head_of_household)}, 'sd': fs(a.deductions.standard.amount), 'depCreditByAge': single_amt(a.credits.dependent_credit.amount)}
a = i('CA'); T['CA'] = {'b': brs(a.rates), 'sd': fs(a.deductions.standard.amount), 'pcr': a.exemptions.amount, 'dcr': a.exemptions.dependent_amount, 'sur': [round(getattr(a, 'mental_health_services').rates[1] * 100, 4), getattr(a, 'mental_health_services').thresholds[1]],
  'note': 'Includes the 1% surcharge on income over $1 million.'}
a = i('AR'); T['AR'] = {'b': {'s': [[round(r * 100, 4), t] for t, r in zip(a.rates.main.rate.thresholds, a.rates.main.rate.amounts) if t != float('inf')]}, 'sd': fs(a.deductions.standard), 'pcr': a.credits.personal.amount.base if hasattr(a.credits.personal, 'amount') else None}
a = i('CO'); T['CO'] = {'base': 'fti', 'b': {'s': [[round(a.rate * 100, 4), 0]]}}
a = i('CT'); T['CT'] = {'b': brs(a.rates), 'pex': fs(a.exemptions.personal.max_amount), 'pexPhase': {'start': fs(a.exemptions.personal.reduction.start), 'step': a.exemptions.personal.reduction.increment, 'cut': a.exemptions.personal.reduction.amount}}
a = i('DC'); T['DC'] = {'b': {'s': br(a.rates)}, 'sd': fs(a.deductions.standard.amount)}
a = i('DE'); T['DE'] = {'b': {'s': br(a.rate)}, 'sd': fs(a.deductions.standard.amount), 'pcr': a.credits.personal_credits.personal, 'dcr': a.credits.personal_credits.personal}
a = i('GA'); T['GA'] = {'b': {'s': [[round(a.main.flat_rate * 100, 4), 0]]}, 'sd': fs(a.deductions.standard.amount), 'dex': a.exemptions.dependent}
a = i('HI'); T['HI'] = {'b': brs(a.rates), 'sd': fs(a.deductions.standard.amount), 'pex1': a.exemptions.base, 'dex': a.exemptions.base}
a = i('ID'); T['ID'] = {'b': {'s': br(a.main.single), 'm': br(a.main.joint), 'h': br(a.main.head_of_household)}, 'sd': fed}
a = i('IL'); T['IL'] = {'b': {'s': [[round(a.rate * 100, 4), 0]]}, 'pex1': a.exemption.personal, 'dex': a.exemption.dependent, 'exLimit': fs(a.exemption.income_limit)}
a = i('IN'); T['IN'] = {'b': {'s': [[round(a.agi_rate * 100, 4), 0]]}, 'pex1': a.exemptions.base.amount, 'dex': a.exemptions.base.amount + a.exemptions.additional.amount,
  'note': 'Indiana counties add their own income tax (about 1–3%), which isn’t included here.'}
a = i('IA'); T['IA'] = {'base': 'fti', 'b': {'s': br(a.rates.by_filing_status.other), 'm': br(a.rates.by_filing_status.joint)}, 'pcr': a.credits.exemption.personal, 'dcr': a.credits.exemption.dependent}
a = i('KS'); T['KS'] = {'b': {'s': br(a.rates.other), 'm': br(a.rates.joint)}, 'sd': fs(a.deductions.standard.base_amount),
  'pexStatus': fs(a.exemptions.by_filing_status.amount), 'dex': a.exemptions.by_filing_status.dependent, 'hohExtra': a.exemptions.by_filing_status.hoh_additional_amount}
a = i('KY'); T['KY'] = {'b': {'s': [[round(a.rate * 100, 4), 0]]}, 'sd': {'s': a.deductions.standard, 'm': a.deductions.standard, 'h': a.deductions.standard},
  'note': 'Kentucky cities and counties add occupational taxes, which aren’t included here.'}
a = i('LA'); T['LA'] = {'b': {'s': [[round(a.main.flat.rate * 100, 4), 0]]}, 'sd': fs(a.deductions.standard.amount)}
a = i('ME'); T['ME'] = {'b': {'s': br(a.main.single), 'm': br(a.main.joint), 'h': br(a.main.head_of_household)}, 'sd': fs(a.deductions.standard.amount), 'pex1': a.deductions.personal_exemption.amount, 'dcr': a.credits.dependent_exemption.amount}
a = i('MD'); T['MD'] = {'b': brs(a.rates), 'sd': fs(a.deductions.standard.flat_deduction.amount),
  'pexTable': {'s': single_amt(a.exemptions.personal.single), 'm': single_amt(a.exemptions.personal.joint), 'h': single_amt(a.exemptions.personal.head)}, 'dexTableFromSingle': True,
  'note': 'Maryland counties add their own income tax (about 2.25–3.3%), which isn’t included here.'}
a = i('MA'); T['MA'] = {'b': {'s': [[round(a.rates.part_b * 100, 4), 0], [round((a.rates.part_b + a.rates.additional.rates[1]) * 100, 4), a.rates.additional.thresholds[1]]]},
  'pexStatus': fs(a.exemptions.personal), 'dex': a.exemptions.dependent}
a = i('MI'); T['MI'] = {'b': {'s': [[round(a.rate * 100, 4), 0]]}, 'pex1': a.exemptions.personal, 'dex': a.exemptions.personal,
  'note': 'Some Michigan cities (such as Detroit) add a city income tax, which isn’t included here.'}
a = i('MN'); T['MN'] = {'b': brs(a.rates), 'sd': fs(a.deductions.standard.base), 'dex': a.exemptions.amount}
a = i('MS'); T['MS'] = {'b': {'s': br(a.rate)}, 'sd': fs(a.deductions.standard.amount), 'pexStatus': fs(a.exemptions.regular.amount), 'dex': a.exemptions.dependents.amount}
a = i('MO'); T['MO'] = {'b': {'s': br(a.rates)}, 'sd': fed}
a = i('MT'); T['MT'] = {'base': 'fti', 'b': {'s': br(a.main.single), 'm': br(a.main.joint), 'h': br(a.main.head_of_household)}}
a = i('NE'); T['NE'] = {'b': brs(a.rates), 'sd': fs(a.deductions.standard.base_amount), 'pcr': a.exemptions.amount, 'dcr': a.exemptions.amount}
a = i('NJ'); T['NJ'] = {'b': {'s': br(a.main.single), 'm': br(a.main.joint), 'h': br(a.main.joint)}, 'pexStatus': fs(a.exemptions.regular.amount), 'dex': a.exemptions.dependents.amount}
a = i('NM'); T['NM'] = {'b': {'s': br(a.main.single), 'm': br(a.main.joint), 'h': br(a.main.head_of_household)}, 'sd': fed}
a = i('NY'); T['NY'] = {'b': {'s': br(a.main.single), 'm': br(a.main.joint), 'h': br(a.main.head_of_household)}, 'sd': fs(a.deductions.standard.amount), 'dex': a.exemptions.dependent,
  'note': 'New York City and Yonkers add their own income tax, which isn’t included here.'}
a = i('NC'); T['NC'] = {'b': {'s': [[round(a.rate * 100, 4), 0]]}, 'sd': fs(a.deductions.standard.amount)}
a = i('ND'); T['ND'] = {'base': 'fti', 'b': {'s': br(a.rates.single), 'm': br(a.rates.joint), 'h': br(a.rates.head_of_household)}}
a = i('OH'); T['OH'] = {'b': {'s': br(a.rates)}, 'zeroBelow': br(a.rates)[1][1] if len(br(a.rates)) > 1 else 0,
  'pexTableAll': single_amt(a.exemptions.personal.amount), 'crPerExTable': single_amt(a.credits.exemption.amount),
  'note': 'Many Ohio cities and school districts add their own income tax, which isn’t included here.'}
a = i('OK'); T['OK'] = {'b': {'s': br(a.rates.single), 'm': br(a.rates.joint), 'h': br(a.rates.head_of_household)}, 'sd': fs(a.deductions.standard.amount), 'pex1': a.exemptions.amount, 'dex': a.exemptions.amount}
a = i('OR'); T['OR'] = {'b': {'s': br(a.rates.single), 'm': br(a.rates.joint), 'h': br(a.rates.head_of_household)}, 'sd': fs(a.deductions.standard.amount), 'pcr': a.credits.exemption.amount, 'dcr': a.credits.exemption.amount,
  'crLimit': fs(a.credits.exemption.income_limit.regular)}
a = i('PA'); T['PA'] = {'b': {'s': [[round(a.rate * 100, 4), 0]]}, 'note': 'Most Pennsylvania towns and school districts add an earned income tax, which isn’t included here.'}
a = i('RI'); T['RI'] = {'b': {'s': br(a.rate)}, 'sd': fs(a.deductions.standard.amount), 'pex1': a.exemption.amount, 'dex': a.exemption.amount}
a = i('SC'); T['SC'] = {'b': {'s': br(a.rates)}, 'sd': fs(a.deductions.sciad.amount), 'sdPhaseLinear': {'start': fs(a.deductions.sciad.phase_out.start), 'width': fs(a.deductions.sciad.phase_out.width)}} if a.deductions.sciad.in_effect else None
a = i('UT'); T['UT'] = {'b': {'s': [[round(a.rate * 100, 4), 0]]}, 'utCredit': {'rate': a.credits.taxpayer.rate, 'ex': a.credits.taxpayer.personal_exemption, 'start': fs(a.credits.taxpayer.phase_out.threshold), 'cut': a.credits.taxpayer.phase_out.rate}}
a = i('VT'); T['VT'] = {'b': {'s': br(a.rates.single), 'm': br(a.rates.joint), 'h': br(a.rates.head_of_household)}, 'sd': fs(a.deductions.standard.base), 'pex1': a.exemption.personal, 'dex': a.exemption.personal}
a = i('VA'); T['VA'] = {'b': {'s': br(a.rates)}, 'sd': fs(a.deductions.standard), 'pex1': a.exemptions.personal, 'dex': a.exemptions.personal}
a = i('WV'); T['WV'] = {'b': {'s': br(a.rates.single), 'm': br(a.rates.joint), 'h': br(a.rates.head)}, 'pex1': a.exemptions.personal, 'dex': a.exemptions.personal}
a = i('WI'); T['WI'] = {'b': {'s': br(a.rates.single), 'm': br(a.rates.joint), 'h': br(a.rates.head_of_household)}, 'sd': fs(a.deductions.standard.max), 'pex1': a.exemption.base, 'dex': a.exemption.base}
json.dump(T, open('states2026.json', 'w'), indent=None, default=float)
print('states', len(T))
