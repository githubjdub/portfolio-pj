# State income tax data

The Tax Return tab's state estimates (`STATE_TAX_2026` and `stateIncomeTax` in `src/tools/tax.js`) come from
[PolicyEngine US](https://github.com/PolicyEngine/policyengine-us), an open-source tax model whose parameters cite each
state's tax forms and statutes.

To refresh for a new tax year:

```bash
python3 -m venv .venv && .venv/bin/pip install policyengine-us
cd scripts/state-tax
../../.venv/bin/python gen_states.py && ../../.venv/bin/python gen_extra.py   # writes states2026.json
../../.venv/bin/python pe_reference.py                                         # slow (~30 min): reference results
```

Paste `states2026.json` into `STATE_TAX_2026` (change the year in the scripts first), then run `node check.cjs`.
That scores the calculator against PolicyEngine on 1,224 households (51 jurisdictions; six incomes; single or
married; with or without children). In the 2026 build, 1,124 of the 1,178 comparable cases matched within $50 or 5%.
Cases where PolicyEngine itemizes are left out. The rest are mostly credits for low incomes, such as state earned
income credits, which the app also leaves out federally.
