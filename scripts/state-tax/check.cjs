const fs = require('fs');
// Pulls STATE_TAX_2026 and the calculator out of src/tools/tax.js, then scores it against pe_reference.json.
const html = fs.readFileSync(__dirname + '/../../src/tools/tax.js', 'utf8');
const start = html.indexOf('    const STATE_TAX_2026 = '), end = html.indexOf('    const FILING = {');
eval(html.slice(start, end).replace('const STATE_TAX_2026', 'global.STATE_TAX_2026') + ';global.stateIncomeTax=stateIncomeTax;');
const ref = JSON.parse(fs.readFileSync(__dirname + '/pe_reference.json', 'utf8'));
const STD = { s: 16100, m: 32200, h: 24150 };
const BR = { h: [17700, 67450, 105700, 201750, 256200, 640600], s: [12400, 50400, 105700, 201775, 256225, 640600], m: [24800, 100800, 211400, 403550, 512450, 768700] }, R = [.1, .12, .22, .24, .32, .35, .37];
const fed = (ti, k, kids, agi) => { let t = 0, lo = 0; R.forEach((r, i) => { const hi = BR[k][i] ?? Infinity; if (ti > lo) t += (Math.min(ti, hi) - lo) * r; lo = hi; }); const start = k === 'm' ? 400000 : 200000; return Math.max(0, t - Math.max(0, kids * 2200 - (agi > start ? Math.ceil((agi - start) / 1000) * 50 : 0))); };
let n = 0, ok50 = 0, ok5 = 0; const bad = [];
for (const c of ref) {
  const k = c.joint ? 'm' : c.kids ? 'h' : 's';
  // Leave out cases PolicyEngine itemizes on (its taxable income is below AGI minus the standard deduction).
  const itemized = c.fti < c.agi - STD[k] - 1;
  if (itemized) continue;
  const mine = stateIncomeTax(c.st, { status: c.joint ? 'mfj' : c.kids ? 'hoh' : 'single', agi: c.agi, fti: c.fti, fedStd: STD[k], kids: c.kids, fedCtc: c.kids * 2200, fedTax: fed(c.fti, k, c.kids, c.agi), earn1: c.joint ? c.wages * .6 : c.wages, earn2: c.joint ? c.wages * .4 : 0, inc2: c.joint ? c.agi * .4 : 0 }).tax;
  const d = Math.abs(mine - c.before); n++;
  if (d <= 50) ok50++;
  if (d <= 50 || d <= 0.05 * c.before) ok5++; else bad.push(`${c.st} ${c.wages} ${c.joint ? 'J' : 'S'}${c.kids} pe ${c.before.toFixed(0)} mine ${mine.toFixed(0)}`);
}
console.log({ cases: n, within50: ok50, within50or5pct: ok5 });
console.log(bad.join('\n'));
