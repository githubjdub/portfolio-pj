// --- TAXES: a federal and state estimate for one year (Form 1040 logic, simplified). The page is in taxes-page.js. ---
// The year these figures are for. People file it in the months after it ends, so it stays put on January 1. For the next
// year, change this, TAX_DATES, TAX2026, STATE_TAX_2026 and the years in index.html together.
const TAX_YEAR = 2026;
const TAX_DATES = { quarterly: '2027-01-15', file: '2027-04-15', extended: '2027-10-15' };
// 2026 figures from IRS Rev. Proc. 2025-32 and the 2025 tax law (One, Big, Beautiful Bill Act).
const TAX2026 = {
  rates: [0.10, 0.12, 0.22, 0.24, 0.32, 0.35, 0.37],
  brackets: { single: [12400, 50400, 105700, 201775, 256225, 640600], mfj: [24800, 100800, 211400, 403550, 512450, 768700], mfs: [12400, 50400, 105700, 201775, 256225, 384350], hoh: [17700, 67450, 105700, 201750, 256200, 640600] },
  standard: { single: 16100, mfj: 32200, mfs: 16100, hoh: 24150 },
  extraAgedBlind: { single: 2050, hoh: 2050, mfj: 1650, mfs: 1650 },
  cg0: { single: 49450, mfj: 98900, mfs: 49450, hoh: 66200 },
  cg15: { single: 545500, mfj: 613700, mfs: 306850, hoh: 579600 },
  surtaxFloor: { single: 200000, hoh: 200000, mfj: 250000, mfs: 125000 }, // NIIT and Additional Medicare Tax
  salt: { cap: 40400, phaseStart: 505000, floor: 10000 },                 // halved for married filing separately
  ssWageBase: 184500,
  senior: { amount: 6000, phaseStart: { single: 75000, hoh: 75000, mfj: 150000 } },
  ctc: { perChild: 2200, refundable: 1700, other: 500, phaseStart: { mfj: 400000, other: 200000 } },
  tips: { cap: 25000 }, overtime: { cap: { mfj: 25000, other: 12500 } }, workPhaseStart: { mfj: 300000, other: 150000 },
  carLoan: { cap: 10000, phaseStart: { mfj: 200000, other: 100000 } },
  charityNoItemize: { mfj: 2000, other: 1000 },
  capLossLimit: { mfs: 1500, other: 3000 },
  studentLoanCap: 2500
};
// --- STATE INCOME TAX, 2026 ---
// Each state's 2026 rules as PolicyEngine US models them (open source; every value cites the state's own tax forms
// and statutes, inflation-adjusted where the state indexes). Brackets are [rate %, start of bracket]; tables are
// [from, amount]. Local income taxes (cities, counties, school districts) are not included.
const STATE_TAX_2026 = {
  AK: {"none":true},
  AL: {"b":{"s":[[2,0],[4,500],[5,3000]],"m":[[2,0],[4,1000],[5,6000]],"h":[[2,0],[4,500],[5,3000]]},"sd":{"s":3000,"m":8500,"h":5200},"sdMin":{"s":2500,"m":5000,"h":2500},"sdPhase":{"start":{"s":25500,"m":25500,"h":25500},"step":{"s":500,"m":500,"h":500},"cut":{"s":25,"m":175,"h":135}},"pex":{"s":1500,"m":3000,"h":3000},"depTable":[[0,1000],[50000,500],[100000,300]],"fedTaxDed":true},
  AR: {"b":{"s":[[0,0],[2,5800],[3,11500],[3.4,16500],[3.7,27200]]},"sd":{"s":2520,"m":5050,"h":2520},"pcr":29,"split":true,"arHigh":{"thr":97500,"b":[[2,0],[3.7,4800]],"adj":[[97500,290],[97600,280],[97700,270],[97800,260],[98000,250],[98100,240],[98200,230],[98300,220],[98400,210],[98500,200],[98600,190],[98700,180],[98800,170],[98900,160],[99000,150],[99100,140],[99200,130],[99300,120],[99400,110],[99500,100],[99600,90],[99700,80],[99800,70],[99900,60],[100000,50],[100100,40],[100200,30],[100300,20],[100400,10],[100500,0]]},"dcr":29},
  AZ: {"b":{"s":[[2.5,0]],"m":[[2.5,0]],"h":[[2.5,0]]},"sd":{"s":16100,"m":32200,"h":24150},"depCreditByAge":[[0,125],[17,25]],"depCreditPhase":{"start":{"s":200000,"m":400000,"h":200000},"inc":1000,"pct":0.05}},
  CA: {"b":{"s":[[1,0],[2,11456],[4,27157],[6,42861],[8,59498],[9.3,75197],[10.3,384109],[11.3,460927],[12.3,768213]],"m":[[1,0],[2,22912],[4,54314],[6,85722],[8,118996],[9.3,150394],[10.3,768218],[11.3,921854],[12.3,1536426]],"h":[[1,0],[2,22927],[4,54316],[6,70018],[8,86654],[9.3,102356],[10.3,522385],[11.3,626864],[12.3,1044771]]},"sd":{"s":5900,"m":11800,"h":11800},"pcr":158,"dcr":491,"sur":[1,1000000],"note":"Includes the 1% surcharge on income over $1 million.","crPhase":{"start":{"s":260721.827044,"m":521448.822977,"h":391088.426343},"inc":{"s":2500,"m":2500,"h":2500},"amt":6}},
  CO: {"base":"fti","b":{"s":[[4.4,0]]},"fedDedAddback":{"agi":300000,"keep":{"s":1000,"m":2000,"h":1000}}},
  CT: {"b":{"s":[[2,0],[4.5,10000],[5.5,50000],[6,100000],[6.5,200000],[6.9,250000],[6.99,500000]],"m":[[2,0],[4.5,20000],[5.5,100000],[6,200000],[6.5,400000],[6.9,500000],[6.99,1000000]],"h":[[2,0],[4.5,16000],[5.5,80000],[6,160000],[6.5,320000],[6.9,400000],[6.99,800000]]},"pex":{"s":15000,"m":24000,"h":19000},"pexPhase":{"start":{"s":30000,"m":48000,"h":38000},"step":1000,"cut":1000},"steps":[{"start":{"s":56500,"m":100500,"h":78500},"inc":{"s":5000,"m":5000,"h":4000},"amt":{"s":25,"m":50,"h":40},"max":{"s":250,"m":500,"h":400}},{"start":{"s":105000,"m":210000,"h":168000},"inc":{"s":5000,"m":10000,"h":8000},"amt":{"s":25,"m":50,"h":40},"max":{"s":250,"m":500,"h":400}},{"start":{"s":200000,"m":400000,"h":320000},"inc":{"s":5000,"m":10000,"h":8000},"amt":{"s":90,"m":180,"h":140},"max":{"s":2700,"m":5400,"h":4200}},{"start":{"s":500000,"m":1000000,"h":800000},"inc":{"s":5000,"m":10000,"h":8000},"amt":{"s":50,"m":100,"h":80},"max":{"s":450,"m":900,"h":720}}],"pcrRate":{"s":[[15000,0.75],[18800,0.7],[19300,0.65],[19800,0.6],[20300,0.55],[20800,0.5],[21300,0.45],[21800,0.4],[22300,0.35],[25000,0.3],[25500,0.25],[26000,0.2],[26500,0.15],[31300,0.14],[31800,0.13],[32300,0.12],[32800,0.11],[33300,0.1],[60000,0.09],[60500,0.08],[61000,0.07],[61500,0.06],[62000,0.05],[62500,0.04],[63000,0.03],[63500,0.02],[64000,0.01],[64500,0]],"m":[[24000,0.75],[30000,0.7],[30500,0.65],[31000,0.6],[31500,0.55],[32000,0.5],[32500,0.45],[33000,0.4],[33500,0.35],[40000,0.3],[40500,0.25],[41000,0.2],[41500,0.15],[50000,0.14],[50500,0.13],[51000,0.12],[51500,0.11],[52000,0.1],[96000,0.09],[96500,0.08],[97000,0.07],[97500,0.06],[98000,0.05],[98500,0.04],[99000,0.03],[99500,0.02],[100000,0.01],[100500,0]],"h":[[19000,0.75],[24000,0.7],[24500,0.65],[25000,0.6],[25500,0.55],[26000,0.5],[26500,0.45],[27000,0.4],[27500,0.35],[34000,0.3],[34500,0.25],[35000,0.2],[35500,0.15],[44000,0.14],[44500,0.13],[45000,0.12],[45500,0.11],[46000,0.1],[74000,0.09],[74500,0.08],[75000,0.07],[75500,0.06],[76000,0.05],[76500,0.04],[77000,0.03],[77500,0.02],[78000,0.01],[78500,0]]}},
  DC: {"b":{"s":[[4,0],[6,10000],[6.5,40000],[8.5,60000],[9.25,250000],[9.75,500000],[10.75,1000000]]},"sd":{"s":15300,"m":30650,"h":23000},"split":true},
  DE: {"b":{"s":[[0,0],[2.2,2000],[3.9,5000],[4.8,10000],[5.2,20000],[5.55,25000],[6.6,60000]]},"sd":{"s":3250,"m":6500,"h":3250},"pcr":110,"dcr":110,"split":true},
  FL: {"none":true},
  GA: {"b":{"s":[[4.99,0]]},"sd":{"s":15000,"m":30000,"h":15000},"dex":5000},
  HI: {"b":{"s":[[1.4,0],[3.2,9600],[5.5,14400],[6.4,19200],[6.8,24000],[7.2,36000],[7.6,48000],[7.9,125000],[8.25,175000],[9,225000],[10,275000],[11,325000]],"m":[[1.4,0],[3.2,19200],[5.5,28800],[6.4,38400],[6.8,48000],[7.2,72000],[7.6,96000],[7.9,250000],[8.25,350000],[9,450000],[10,550000],[11,650000]],"h":[[1.4,0],[3.2,14400],[5.5,21600],[6.4,28800],[6.8,36000],[7.2,54000],[7.6,72000],[7.9,187500],[8.25,262500],[9,337500],[10,412500],[11,487500]]},"sd":{"s":8000,"m":16000,"h":12000},"pex1":1144,"dex":1144},
  IA: {"base":"fti","b":{"s":[[3.8,0]],"m":[[3.8,0]]},"pcr":40,"dcr":40,"split":true},
  ID: {"b":{"s":[[0,0],[5.3,4922.74211]],"m":[[0,0],[5.3,9845.484221]],"h":[[0,0],[5.3,9845.484221]]},"sd":"fed"},
  IL: {"b":{"s":[[4.95,0]]},"pex1":2925,"dex":2925,"exLimit":{"s":250000,"m":500000,"h":250000}},
  IN: {"b":{"s":[[2.95,0]]},"pex1":1000,"dex":2500,"note":"Indiana counties add their own income tax (about 1–3%), which isn’t included here."},
  KS: {"b":{"s":[[5.2,0],[5.58,23000]],"m":[[5.2,0],[5.58,46000]]},"sd":{"s":3605,"m":8240,"h":6180},"pexStatus":{"s":9160,"m":18320,"h":9160},"dex":2320,"hohExtra":2320},
  KY: {"b":{"s":[[3.5,0]]},"sd":{"s":3360,"m":3360,"h":3360},"note":"Kentucky cities and counties add occupational taxes, which aren’t included here.","split":true},
  LA: {"b":{"s":[[3,0]]},"sd":{"s":12838,"m":25676,"h":25676}},
  MA: {"b":{"s":[[5,0],[9,1107750]]},"pexStatus":{"s":4400,"m":8800,"h":6800},"dex":1000,"ficaDed":2000},
  MD: {"b":{"s":[[2,0],[3,1000],[4,2000],[4.75,3000],[5,100000],[5.25,125000],[5.5,150000],[5.75,250000],[6.25,500000],[6.5,1000000]],"m":[[2,0],[3,1000],[4,2000],[4.75,3000],[5,150000],[5.25,175000],[5.5,225000],[5.75,300000],[6.25,600000],[6.5,1200000]],"h":[[2,0],[3,1000],[4,2000],[4.75,3000],[5,150000],[5.25,175000],[5.5,225000],[5.75,300000],[6.25,600000],[6.5,1200000]]},"sd":{"s":3400,"m":6850,"h":6850},"pexTable":{"s":[[0,3200],[100000,1600],[125000,800],[150000,0]],"m":[[0,3200],[150000,1600],[175000,800],[200000,0]],"h":[[0,3200],[150000,1600],[175000,800],[200000,0]]},"note":"Maryland counties add their own income tax (about 2.25–3.3%), which isn’t included here.","twoIncome":1200,"dexFromTable":true},
  ME: {"b":{"s":[[5.8,0],[6.75,27400],[7.15,64850]],"m":[[5.8,0],[6.75,54850],[7.15,129750]],"h":[[5.8,0],[6.75,41100],[7.15,97300]]},"sd":{"s":15700,"m":31400,"h":23550},"pex1":5250,"dcr":310,"sdPhaseLinear":{"start":{"s":102250,"m":204550,"h":153400},"width":{"s":75000,"m":150000,"h":112500}},"pexPhaseLinear":{"start":{"s":341000,"m":409150,"h":375050},"width":{"s":125000,"m":125000,"h":125000}},"dcrPhase":{"start":{"s":102322.63792,"m":153483.956881,"h":127903.297401},"inc":500,"amt":20},"sur":[2,{"s":1000000,"m":1500000,"h":1500000}]},
  MI: {"b":{"s":[[4.25,0]]},"pex1":5900,"dex":5900,"note":"Some Michigan cities (such as Detroit) add a city income tax, which isn’t included here."},
  MN: {"b":{"s":[[5.35,0],[6.8,33310],[7.85,109430],[9.85,203150]],"m":[[5.35,0],[6.8,48700],[7.85,193480],[9.85,337930]],"h":[[5.35,0],[6.8,41010],[7.85,164800],[9.85,270060]]},"sd":{"s":15300,"m":30600,"h":23000},"dex":5300,"mnSd":{"low":{"s":244400,"m":244400,"h":244400},"high":{"s":337800,"m":337800,"h":337800},"lowRate":0.03,"highRate":0.1,"alt":1107750,"altRate":0.8},"exPhase":{"start":{"s":244500,"m":366700,"h":305600},"step":{"s":2500,"m":2500,"h":2500},"frac":0.02},"mpc":{"base":15300,"max":1894}},
  MO: {"b":{"s":[[0,0],[2,1348],[2.5,2696],[3,4044],[3.5,5392],[4,6740],[4.5,8088],[4.7,9436]]},"sd":"fed","fedTaxDed":{"rate":[[0,0.35],[25001,0.25],[50001,0.15],[100001,0.05],[125001,0]],"cap":{"s":5000,"m":10000,"h":5000}},"columns":true},
  MS: {"b":{"s":[[0,0],[4,10000]],"m":[[0,0],[4,20000]]},"sd":{"s":2300,"m":4600,"h":3400},"pexStatus":{"s":6000,"m":12000,"h":8000},"dex":1500},
  MT: {"base":"fti","b":{"s":[[4.7,0],[5.65,47500]],"m":[[4.7,0],[5.65,95000]],"h":[[4.7,0],[5.65,71250]]},"split":true},
  NC: {"b":{"s":[[3.99,0]]},"sd":{"s":12750,"m":25500,"h":19125},"childDed":{"s":[[-1000000000000000.0,3000],[20000,2500],[30000,2000],[40000,1500],[50000,1000],[60000,500],[70000,0]],"m":[[-1000000000000000.0,3000],[40000,2500],[60000,2000],[80000,1500],[100000,1000],[120000,500],[140000,0]],"h":[[-1000000000000000.0,3000],[30000,2500],[45000,2000],[60000,1500],[75000,1000],[90000,500],[105000,0]]}},
  ND: {"base":"fti","b":{"s":[[0,0],[1.95,49575],[2.5,250400]],"m":[[0,0],[1.95,82800],[2.5,304850]],"h":[[0,0],[1.95,66400],[2.5,277600]]},"mpc":{"base":16100,"max":319}},
  NE: {"b":{"s":[[2.46,0],[3.51,4130],[4.55,24760]],"m":[[2.46,0],[3.51,8250],[4.55,49530]],"h":[[2.46,0],[3.51,7700],[4.55,39620]]},"sd":{"s":8850,"m":17700,"h":12950},"pcr":176,"dcr":176},
  NH: {"none":true},
  NJ: {"b":{"s":[[1.4,0],[1.75,20000],[3.5,35000],[5.525,40000],[6.37,75000],[8.97,500000],[10.75,1000000]],"m":[[1.4,0],[1.75,20000],[2.45,50000],[3.5,70000],[5.525,80000],[6.37,150000],[8.97,500000],[10.75,1000000]],"h":[[1.4,0],[1.75,20000],[2.45,50000],[3.5,70000],[5.525,80000],[6.37,150000],[8.97,500000],[10.75,1000000]]},"pexStatus":{"s":1000,"m":2000,"h":1000},"dex":1500},
  NM: {"b":{"s":[[1.5,0],[3.2,5500],[4.3,16500],[4.7,33500],[4.9,66500],[5.9,210000]],"m":[[1.5,0],[3.2,8000],[4.3,25000],[4.7,50000],[4.9,100000],[5.9,315000]],"h":[[1.5,0],[3.2,8000],[4.3,25000],[4.7,50000],[4.9,100000],[5.9,315000]]},"sd":"fed","certDeps":{"s":0,"m":4000,"h":4000},"lmiEx":{"max":2500,"limit":{"s":36667,"m":55000,"h":55000},"start":{"s":20000,"m":30000,"h":30000},"rate":{"s":0.15,"m":0.1,"h":0.1}}},
  NV: {"none":true},
  NY: {"b":{"s":[[3.9,0],[4.4,8500],[5.15,11700],[5.4,13900],[5.9,80650],[6.85,215400],[9.65,1077550],[10.3,5000000],[10.9,25000000]],"m":[[3.9,0],[4.4,17150],[5.15,23600],[5.4,27900],[5.9,161550],[6.85,323200],[9.65,2155350],[10.3,5000000],[10.9,25000000]],"h":[[3.9,0],[4.4,12800],[5.15,17650],[5.4,20900],[5.9,107650],[6.85,269300],[9.65,1616450],[10.3,5000000],[10.9,25000000]]},"sd":{"s":8000,"m":16050,"h":11200},"dex":1000,"note":"New York City and Yonkers add their own income tax, which isn’t included here.","nySup":{"base":{"s":[[0,0],[215400,567],[1077550,2614],[5000000,32786]],"m":[[0,0],[161550,333],[323200,1140],[2155350,4211],[5000000,64561]],"h":[[0,0],[269300,787],[1616450,3346],[5000000,48606]]},"inc":{"s":[[0,567],[215400,2047],[1077550,30172],[5000000,32500]],"m":[[0,333],[161550,807],[323200,3071],[2155350,60350],[5000000,32500]],"h":[[0,787],[269300,2559],[1616450,45260],[5000000,32500]]},"minAgi":107650,"len":50000}},
  OH: {"b":{"s":[[1.2745,0],[2.75,26050]]},"zeroBelow":26050,"pexTableAll":[[0,2400],[40001,2150],[80001,1900],[500000,0]],"crPerExTable":[[0,20],[30000,0]],"note":"Many Ohio cities and school districts add their own income tax, which isn’t included here.","ohJoint":{"rate":[[0,0.2],[25000,0.15],[50000,0.1],[75000,0.05],[500000,0]],"cap":650,"min":500}},
  OK: {"b":{"s":[[0,0],[2.5,3750],[3.5,4900],[4.5,7200]],"m":[[0,0],[2.5,7500],[3.5,9800],[4.5,14400]],"h":[[0,0],[2.5,7500],[3.5,9800],[4.5,14400]]},"sd":{"s":6350,"m":12700,"h":9350},"pex1":1000,"dex":1000,"okCtc":{"frac":0.05,"agi":100000}},
  OR: {"b":{"s":[[4.75,0],[6.75,4550],[8.75,11400],[9.9,125000]],"m":[[4.75,0],[6.75,9100],[8.75,22800],[9.9,250000]],"h":[[4.75,0],[6.75,9100],[8.75,22800],[9.9,250000]]},"sd":{"s":2910,"m":5820,"h":4665},"pcr":263,"dcr":263,"crLimit":{"s":100000,"m":200000,"h":200000},"fedTaxSub":{"s":[[0,8750],[125000,7000],[130000,5250],[135000,3500],[140000,1750],[145000,0]],"m":[[0,8750],[250000,7000],[260000,5250],[270000,3500],[280000,1750],[290000,0]],"h":[[0,8750],[250000,7000],[260000,5250],[270000,3500],[280000,1750],[290000,0]]}},
  PA: {"b":{"s":[[3.07,0]]},"note":"Most Pennsylvania towns and school districts add an earned income tax, which isn’t included here.","paForgive":{"base":6500,"dep":9500,"inc":250,"back":0.1}},
  RI: {"b":{"s":[[3.75,0],[4.75,82050],[5.99,186450]]},"sd":{"s":11200,"m":22400,"h":16800},"pex1":5250,"dex":5250,"phaseAll":{"start":261000,"inc":7450,"pct":0.2}},
  SC: {"b":{"s":[[1.99,0],[5.21,30000]]},"sd":{"s":15000,"m":30000,"h":22500},"sdPhaseLinear":{"start":{"s":40000,"m":80000,"h":60000},"width":{"s":55000,"m":110000,"h":82500}},"dex":5040,"twoEarner":{"rate":0.007,"cap":50000}},
  SD: {"none":true},
  TN: {"none":true},
  TX: {"none":true},
  UT: {"b":{"s":[[4.45,0]]},"utCredit":{"rate":0.06,"ex":2167,"start":{"s":18696,"m":37392,"h":28045},"cut":0.013}},
  VA: {"b":{"s":[[2,0],[3,3000],[5,5000],[5.75,17000]]},"sd":{"s":8750,"m":17500,"h":8750},"pex1":930,"dex":930,"split":true},
  VT: {"b":{"s":[[3.35,0],[6.6,50750],[7.6,122850],[8.75,256300]],"m":[[3.35,0],[6.6,84700],[7.6,204750],[8.75,312050]],"h":[[3.35,0],[6.6,68000],[7.6,175500],[8.75,284150]]},"sd":{"s":7850,"m":15700,"h":11800},"pex1":5400,"dex":5400},
  WA: {"none":true,"note":"No tax on wages. Washington taxes long-term capital gains above a high threshold, which isn’t included here."},
  WI: {"b":{"s":[[3.5,0],[4.4,15110],[5.3,51950],[7.65,332720]],"m":[[3.5,0],[4.4,20150],[5.3,69260],[7.65,443630]],"h":[[3.5,0],[4.4,15110],[5.3,51950],[7.65,332720]]},"pex1":700,"dex":700,"wiSd":{"max":{"s":13960,"m":25840,"h":18030},"phase":{"s":[[0,0],[20120,0.12]],"m":[[0,0],[29040,0.19778]],"h":[[0,0],[20120,0.22515],[58827,0.12]]}},"mcc":{"rate":0.03,"max":480}},
  WV: {"b":{"s":[[2.11,0],[2.81,10000],[3.16,25000],[4.22,40000],[4.58,60000]],"m":[[2.11,0],[2.81,10000],[3.16,25000],[4.22,40000],[4.58,60000]],"h":[[2.11,0],[2.81,10000],[3.16,25000],[4.22,40000],[4.58,60000]]},"pex1":2000,"dex":2000},
  WY: {"none":true}
};
// State income tax for 2026. x: { status: 'single'|'mfj'|'mfs'|'hoh', agi, fti (federal taxable income), fedTax (federal
// income tax after credits), fedStd (federal standard deduction), fedCtc (federal child tax credit), kids (under 17), otherDeps, earn1/earn2 (each spouse's
// earnings), inc2 (spouse's share of AGI) }. Returns { tax, taxable, top (top bracket %), none } or null for an unknown state.
function stateIncomeTax(code, x) {
  const S = STATE_TAX_2026[code];
  if (!S) return null;
  if (S.none) return { tax: 0, taxable: 0, top: 0, none: true };
  const one = stateTaxOnce(S, x);
  // Some states let a married couple file separately on one return and pay the lower total.
  if (S.split && x.status === 'mfj') {
    const inc2 = Math.max(0, Math.min(x.agi, x.inc2 || 0)), inc1 = Math.max(0, x.agi - inc2);
    const deps = { kids: x.kids, otherDeps: x.otherDeps }, none = { kids: 0, otherDeps: 0 };
    const half = (agi, d, earn) => stateTaxOnce(S, { ...x, ...d, status: 'single', agi, fti: Math.max(0, agi - x.fedStd / 2), fedTax: x.agi ? x.fedTax * agi / x.agi : 0, fedStd: x.fedStd / 2, earn1: earn, earn2: 0 });
    const a = half(inc1, inc1 >= inc2 ? deps : none, x.earn1), b = half(inc2, inc1 >= inc2 ? none : deps, x.earn2);
    if (a.tax + b.tax < one.tax) return { ...one, tax: a.tax + b.tax, taxable: a.taxable + b.taxable, split: true };
  }
  return one;
}

function stateTaxOnce(S, x) {
  const k = x.status === 'mfj' ? 'm' : x.status === 'hoh' ? 'h' : 's';
  const pick = (o) => o == null ? 0 : typeof o === 'object' ? (o[k] ?? o.s ?? 0) : o;
  // Step tables are [[from, amount], ...]: the last row whose start is below the value applies.
  const table = (rows, v) => { let amt = rows.length ? rows[0][1] : 0; for (const [from, a] of rows) if (v > from || (from <= 0 && v >= from)) amt = a; return amt; };
  const ceilSteps = (over, inc) => over > 0 ? Math.ceil(over / inc) : 0;
  const linear = (p, v) => Math.min(1, Math.max(0, (v - pick(p.start)) / pick(p.width)));
  const kids = Math.max(0, Math.floor(x.kids || 0)), deps = kids + Math.max(0, Math.floor(x.otherDeps || 0));
  const people = k === 'm' ? 2 : 1;
  const agi = Math.max(0, x.agi || 0), fedTax = Math.max(0, x.fedTax || 0);
  const earn1 = Math.max(0, x.earn1 || 0), earn2 = Math.max(0, x.earn2 || 0), lowerEarn = k === 'm' ? Math.min(earn1, earn2) : 0;
  const sched = S.b[k] || S.b.s;

  // Standard deduction
  let sd = S.sd === 'fed' ? (x.fedStd || 0) : pick(S.sd);
  if (S.sdPhase) { // Alabama: steps down as income rises
    const over = agi - pick(S.sdPhase.start);
    if (over > 0) sd = Math.max(pick(S.sdMin), sd - Math.ceil(over / pick(S.sdPhase.step)) * pick(S.sdPhase.cut));
  }
  if (S.sdPhaseLinear) sd *= 1 - linear(S.sdPhaseLinear, agi);
  if (S.mnSd) { // Minnesota
    const m = S.mnSd, low = pick(m.low), high = pick(m.high);
    let cut = m.lowRate * Math.min(Math.max(0, agi - low), high - low) + m.highRate * Math.max(0, agi - high);
    if (agi > m.alt) cut = Math.min(cut, m.altRate * sd);
    sd = Math.max(0, sd - cut);
  }
  if (S.wiSd) { // Wisconsin: a sliding deduction
    const rows = S.wiSd.phase[k] || S.wiSd.phase.s;
    let cut = 0;
    rows.forEach(([from, rate], i) => { const to = i + 1 < rows.length ? rows[i + 1][0] : Infinity; if (agi > from) cut += (Math.min(agi, to) - from) * rate; });
    sd = Math.max(0, pick(S.wiSd.max) - cut);
  }

  // Exemptions
  let pex = 0, dex = 0;
  if (S.pex) pex += pick(S.pex);
  if (S.pexStatus) pex += pick(S.pexStatus);
  if (S.pex1) pex += S.pex1 * people;
  if (S.pexTable) pex += table(S.pexTable[k] || S.pexTable.s, agi) * people;
  if (S.pexTableAll) pex += table(S.pexTableAll, agi) * people;
  if (S.pexPhase) pex = Math.max(0, pex - ceilSteps(agi - pick(S.pexPhase.start), S.pexPhase.step) * S.pexPhase.cut);
  if (S.pexPhaseLinear) pex *= 1 - linear(S.pexPhaseLinear, agi);
  if (S.dex) dex += S.dex * deps;
  if (S.depTable) dex += table(S.depTable, agi) * deps;
  if (S.dexFromTable) dex += table(S.pexTable[k] || S.pexTable.s, agi) * deps;
  if (S.pexTableAll) dex += table(S.pexTableAll, agi) * deps;
  if (S.exPhase) dex *= Math.max(0, 1 - S.exPhase.frac * ceilSteps(agi - pick(S.exPhase.start), pick(S.exPhase.step)));
  if (S.hohExtra && k === 'h') pex += S.hohExtra;
  if (S.lmiEx && agi <= pick(S.lmiEx.limit)) dex += Math.max(0, S.lmiEx.max - pick(S.lmiEx.rate) * Math.max(0, agi - pick(S.lmiEx.start))) * (people + deps);
  let ex = pex + dex;
  if (S.exLimit && agi > pick(S.exLimit)) ex = 0;
  if (S.phaseAll) { // Rhode Island: deduction and exemptions shrink together
    const keep = Math.max(0, 1 - S.phaseAll.pct * ceilSteps(agi - S.phaseAll.start, S.phaseAll.inc));
    sd *= keep; ex *= keep;
  }

  // Other subtractions
  let sub = 0;
  if (S.fedTaxDed === true) sub += fedTax;
  else if (S.fedTaxDed) sub += Math.min(pick(S.fedTaxDed.cap), table(S.fedTaxDed.rate, agi) * fedTax);
  if (S.fedTaxSub) sub += Math.min(fedTax, table(S.fedTaxSub[k] || S.fedTaxSub.s, agi));
  if (S.childDed) sub += table(S.childDed[k] || S.childDed.s, agi) * kids;
  if (S.certDeps && deps > 1) sub += pick(S.certDeps) * (deps - 1);
  if (S.ficaDed) sub += Math.min(S.ficaDed, 0.0765 * earn1) + (k === 'm' ? Math.min(S.ficaDed, 0.0765 * earn2) : 0);
  if (S.twoIncome && k === 'm') sub += Math.min(S.twoIncome, lowerEarn);

  let base = agi;
  if (S.base === 'fti') {
    base = Math.max(0, x.fti || 0);
    if (S.fedDedAddback && agi > S.fedDedAddback.agi) base += Math.max(0, (x.fedStd || 0) - pick(S.fedDedAddback.keep));
  }
  const taxable = Math.max(0, base - sd - ex - sub);

  // Tax through the brackets
  const brackets = (rows, v) => { let t = 0; rows.forEach(([rate, from], i) => { const to = i + 1 < rows.length ? rows[i + 1][1] : Infinity; if (v > from) t += (Math.min(v, to) - from) * rate / 100; }); return t; };
  let tax = brackets(sched, taxable);
  if (S.columns && k === 'm' && agi > 0) { // each spouse's share runs through the full table
    const share = Math.min(1, Math.max(0, (x.inc2 || 0) / agi));
    tax = brackets(sched, taxable * (1 - share)) + brackets(sched, taxable * share);
  }
  if (S.arHigh && taxable > S.arHigh.thr) tax = brackets(S.arHigh.b, taxable) - table(S.arHigh.adj.map(([t, a]) => [t - 0.5, a]), taxable);
  if (S.zeroBelow && taxable <= S.zeroBelow) tax = 0;
  if (S.sur && taxable > pick(S.sur[1])) tax += (taxable - pick(S.sur[1])) * S.sur[0] / 100;
  if (S.nySup) { // New York takes back the lower brackets' benefit at high income
    const n = S.nySup, top = sched[sched.length - 1];
    if (agi > top[1]) tax = taxable * top[0] / 100;
    else if (agi > n.minAgi) {
      const start = sched.reduce((s, [, from]) => taxable > from ? from : s, 0);
      tax += table(n.base[k] || n.base.s, taxable) + Math.min(1, Math.max(0, agi - Math.max(start, n.minAgi)) / n.len) * table(n.inc[k] || n.inc.s, taxable);
    }
  }
  if (S.steps) S.steps.forEach(p => { tax += Math.min(pick(p.max), ceilSteps(agi - pick(p.start), pick(p.inc)) * pick(p.amt)); });
  if (S.pcrRate) tax *= 1 - table(S.pcrRate[k] || S.pcrRate.s, agi);

  // Credits that can't go below zero
  let credits = 0;
  let pcr = (S.pcr || 0) * people, dcr = (S.dcr || 0) * deps;
  if (S.crPhase) { const cut = ceilSteps(agi - pick(S.crPhase.start), pick(S.crPhase.inc)) * S.crPhase.amt; pcr = Math.max(0, pcr - cut * people); dcr = Math.max(0, dcr - cut * deps); }
  if (S.dcrPhase) dcr = Math.max(0, dcr - ceilSteps(agi - pick(S.dcrPhase.start), S.dcrPhase.inc) * S.dcrPhase.amt);
  credits += pcr + dcr;
  if (S.crLimit && agi > pick(S.crLimit)) credits = 0;
  if (S.crPerExTable) credits += table(S.crPerExTable, agi) * (people + deps);
  if (S.depCreditByAge) {
    let c = S.depCreditByAge[0][1] * kids + S.depCreditByAge[1][1] * (deps - kids);
    if (S.depCreditPhase) c *= Math.max(0, 1 - S.depCreditPhase.pct * ceilSteps(agi - pick(S.depCreditPhase.start), S.depCreditPhase.inc));
    credits += c;
  }
  if (S.utCredit) {
    const u = S.utCredit;
    credits += Math.max(0, u.rate * ((x.fedStd || 0) + u.ex * deps) - u.cut * Math.max(0, agi - pick(u.start)));
  }
  if (S.ohJoint && k === 'm' && earn1 >= S.ohJoint.min && earn2 >= S.ohJoint.min) credits += Math.min(S.ohJoint.cap, table(S.ohJoint.rate, agi - ex) * tax);
  if (S.twoEarner && k === 'm') credits += S.twoEarner.rate * Math.min(lowerEarn, S.twoEarner.cap);
  if (S.mcc && k === 'm') credits += Math.min(S.mcc.max, S.mcc.rate * lowerEarn);
  if (S.mpc && k === 'm') { // marriage penalty credit: back to what two single filers would pay
    const t1 = Math.max(0, lowerEarn - S.mpc.base), single = S.b.s;
    credits += Math.min(S.mpc.max, Math.max(0, tax - brackets(single, t1) - brackets(single, Math.max(0, taxable - t1))));
  }
  if (S.okCtc && agi <= S.okCtc.agi) credits += S.okCtc.frac * Math.max(0, x.fedCtc || 0);
  if (S.paForgive) { // Pennsylvania tax forgiveness for low incomes
    const limit = S.paForgive.base * people + S.paForgive.dep * deps;
    const share = agi <= limit ? 1 : Math.max(0, 1 - S.paForgive.back * Math.ceil((agi - limit) / S.paForgive.inc));
    credits += tax * share;
  }
  return { tax: Math.max(0, tax - credits), taxable, top: sched[sched.length - 1][0], none: false };
}

function taxReturnState() {
  if (!state.taxReturn || typeof state.taxReturn !== 'object') state.taxReturn = {};
  const r = state.taxReturn;
  if (!TAX2026.standard[r.status]) r.status = 'single';
  if (!Array.isArray(r.more)) r.more = [];
  TX_FOLIO.forEach(k => { if (!(k in r)) r[k] = null; });
  return r;
}
// Blank (null) on these lines means "use what Folio counted".
const TX_FOLIO = ['ordDiv', 'stGain', 'ltGain'];

// What Folio counted for the tax year: taxable accounts only (retirement accounts are left out).
function folioTaxFacts() {
  const p = computePortfolio(null, 'all'), inYear = (d) => String(d).startsWith(`${TAX_YEAR}-`);
  const sales = p.sales.filter(s => inYear(s.sold)), divs = p.dividendEvents.filter(d => d.taxable > 0 && inYear(d.payDate));
  const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
  return {
    sales, divs, ordDiv: sum(divs, d => d.taxable), stGain: sum(sales, s => s.long ? 0 : s.gain), ltGain: sum(sales, s => s.long ? s.gain : 0),
    unsoldLoss: -sum(p.taxLots, l => Math.min(0, l.pnl)), unsoldLong: sum(p.taxLots, l => l.term === 'Long-term' ? Math.max(0, l.pnl) : 0)
  };
}

// Tax on ordinary income through the brackets.
function bracketTax(income, status) {
  const tops = TAX2026.brackets[status];
  let tax = 0, low = 0;
  for (let i = 0; i < TAX2026.rates.length; i++) {
    const high = i < tops.length ? tops[i] : Infinity;
    if (income > low) tax += (Math.min(income, high) - low) * TAX2026.rates[i];
    low = high;
  }
  return tax;
}

// Income tax with qualified dividends and long-term gains at 0/15/20% (Qualified Dividends and Capital Gain Tax Worksheet).
function incomeTax(taxable, preferred, status) {
  const pref = Math.max(0, Math.min(preferred, taxable));
  const ordinary = taxable - pref;
  const at0 = Math.min(pref, Math.max(0, Math.min(taxable, TAX2026.cg0[status]) - ordinary));
  const at15 = Math.min(pref - at0, Math.max(0, Math.min(taxable, TAX2026.cg15[status]) - ordinary - at0));
  const at20 = pref - at0 - at15;
  const tax = bracketTax(ordinary, status) + at15 * 0.15 + at20 * 0.20;
  return { tax: Math.min(tax, bracketTax(taxable, status)), ordinary, at0, at15, at20 };
}

function computeReturn(r, facts) {
  const st = r.status, mfj = st === 'mfj', mfs = st === 'mfs';
  const pos = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const folio = (k) => r[k] === null || r[k] === undefined || r[k] === '' ? facts[k] : num(r[k]);
  const phase = (amount, income, start, perDollar) => Math.max(0, amount - Math.max(0, income - start) * perDollar);
  const L = {};

  // Income
  L.wages = pos(r.wages) + (mfj ? pos(r.spouseWages) : 0);
  L.interest = pos(r.interest);
  L.ordDiv = Math.max(0, folio('ordDiv'));
  // Most dividends are "qualified" (taxed at the lower rate), so all of them are until someone says otherwise.
  L.qualDiv = r.qualDiv === null || r.qualDiv === undefined || r.qualDiv === '' ? L.ordDiv : Math.min(L.ordDiv, pos(r.qualDiv));
  L.stGain = folio('stGain'); L.ltGain = folio('ltGain');
  // Losses cancel gains first, then up to $3,000 of other income. The rest waits for next year.
  const capTotal = L.stGain + L.ltGain - pos(r.lossCarry);
  const lossLimit = mfs ? TAX2026.capLossLimit.mfs : TAX2026.capLossLimit.other;
  L.capital = capTotal >= 0 ? capTotal : Math.max(capTotal, -lossLimit);
  L.netCapGain = capTotal > 0 ? Math.max(0, Math.min(L.ltGain, capTotal)) : 0;
  L.seProfit = pos(r.seProfit);
  const seEarnings = L.seProfit >= 400 ? L.seProfit * 0.9235 : 0;
  L.seTax = 0.124 * Math.min(seEarnings, Math.max(0, TAX2026.ssWageBase - pos(r.wages))) + 0.029 * seEarnings;
  L.halfSe = L.seTax / 2;
  L.retirement = pos(r.retirement);
  L.otherIncome = pos(r.otherIncome);
  L.ira = pos(r.ira); L.hsa = pos(r.hsa); L.studentLoan = Math.min(TAX2026.studentLoanCap, pos(r.studentLoan));
  L.adjustments = L.halfSe + L.ira + L.hsa + L.studentLoan;

  // Taxable part of Social Security (IRS worksheet: up to 50%, then up to 85%).
  const ss = pos(r.socialSecurity);
  const beforeSs = L.wages + L.interest + L.ordDiv + L.capital + L.seProfit + L.retirement + L.otherIncome - L.adjustments;
  const provisional = beforeSs + ss / 2;
  const [b1, b2, cap] = mfj ? [32000, 44000, 6000] : [25000, 34000, 4500];
  L.taxableSs = !ss ? 0 : mfs ? Math.min(0.85 * ss, 0.85 * Math.max(0, provisional))
    : provisional <= b1 ? 0
    : provisional <= b2 ? Math.min(0.5 * ss, 0.5 * (provisional - b1))
    : Math.min(0.85 * ss, 0.85 * (provisional - b2) + Math.min(cap, 0.5 * ss));
  L.totalIncome = L.wages + L.interest + L.ordDiv + L.capital + L.seProfit + L.retirement + L.otherIncome + L.taxableSs;
  L.agi = L.totalIncome - L.adjustments;
  const agi = L.agi;

  // Deductions: the larger of standard or itemized
  const conditions = [r.you65, r.youBlind, ...(mfj ? [r.sp65, r.spBlind] : [])].filter(Boolean).length;
  L.standard = TAX2026.standard[st] + conditions * TAX2026.extraAgedBlind[st];
  const saltCap = Math.max(TAX2026.salt.floor * (mfs ? 0.5 : 1), TAX2026.salt.cap * (mfs ? 0.5 : 1) - 0.3 * Math.max(0, agi - TAX2026.salt.phaseStart * (mfs ? 0.5 : 1)));
  L.saltAllowed = Math.min(pos(r.salt), saltCap);
  L.saltCap = saltCap;
  L.charityItemized = Math.max(0, pos(r.charity) - 0.005 * Math.max(0, agi));
  L.medicalAllowed = Math.max(0, pos(r.medical) - 0.075 * Math.max(0, agi));
  L.itemized = pos(r.mortgageInt) + L.saltAllowed + L.charityItemized + L.medicalAllowed;
  L.itemizes = L.itemized > L.standard;
  L.deduction = Math.max(L.standard, L.itemized);

  // Deductions anyone can take on top (Schedule 1-A, 2025–2028), plus 2026's charity deduction for non-itemizers
  const seniors = [r.you65, mfj && r.sp65].filter(Boolean).length;
  const work = mfj ? 'mfj' : 'other';
  L.senior = mfs ? 0 : phase(seniors * TAX2026.senior.amount, agi, TAX2026.senior.phaseStart[st] || 75000, 0.06);
  L.tipsDed = mfs ? 0 : phase(Math.min(pos(r.tips), TAX2026.tips.cap), agi, TAX2026.workPhaseStart[work], 0.1);
  L.overtimeDed = mfs ? 0 : phase(Math.min(pos(r.overtime), TAX2026.overtime.cap[work]), agi, TAX2026.workPhaseStart[work], 0.1);
  L.carDed = phase(Math.min(pos(r.carInterest), TAX2026.carLoan.cap), agi, TAX2026.carLoan.phaseStart[work], 0.2);
  L.charityNoItemize = L.itemizes ? 0 : Math.min(pos(r.charity), TAX2026.charityNoItemize[work]);
  L.extraDeductions = L.senior + L.tipsDed + L.overtimeDed + L.carDed + L.charityNoItemize;
  const beforeFloor = agi - L.deduction - L.extraDeductions;
  L.taxable = Math.max(0, beforeFloor);
  // Where the losses went. Only what really lowered taxed income is used up (IRS Capital Loss Carryover Worksheet).
  const losses = Math.max(0, -L.stGain) + Math.max(0, -L.ltGain) + pos(r.lossCarry);
  const usedOnIncome = capTotal < 0 ? Math.min(-L.capital, Math.max(0, beforeFloor - L.capital)) : 0;
  L.loss = { total: losses, cancels: Math.min(losses, Math.max(0, L.stGain) + Math.max(0, L.ltGain)), income: usedOnIncome, next: Math.max(0, -capTotal - usedOnIncome), limit: lossLimit };

  // Tax
  const it = incomeTax(L.taxable, L.qualDiv + L.netCapGain, st);
  Object.assign(L, { tax: it.tax, ordinaryTaxable: it.ordinary, at0: it.at0, at15: it.at15, at20: it.at20 });

  // Credits
  const kids = Math.max(0, Math.floor(num(r.kids))), others = Math.max(0, Math.floor(num(r.otherDeps)));
  const ctcStart = TAX2026.ctc.phaseStart[mfj ? 'mfj' : 'other'];
  const ctcReduce = agi > ctcStart ? Math.ceil((agi - ctcStart) / 1000) * 50 : 0;
  const ctcFull = kids * TAX2026.ctc.perChild + others * TAX2026.ctc.other;
  L.childCredit = Math.max(0, ctcFull - ctcReduce);
  L.childCreditUsed = Math.min(L.childCredit, L.tax);
  const earned = L.wages + seEarnings - L.halfSe;
  const unusedForKids = Math.min(L.childCredit - L.childCreditUsed, Math.max(0, kids * TAX2026.ctc.perChild - ctcReduce));
  L.actc = Math.max(0, Math.min(unusedForKids, kids * TAX2026.ctc.refundable, 0.15 * Math.max(0, earned - 2500)));
  L.otherCredits = Math.min(pos(r.otherCredits), Math.max(0, L.tax - L.childCreditUsed));
  L.taxAfterCredits = Math.max(0, L.tax - L.childCreditUsed - L.otherCredits);

  // Other taxes
  const floor = TAX2026.surtaxFloor[st];
  const nii = L.interest + L.ordDiv + Math.max(0, L.capital);
  L.niit = 0.038 * Math.max(0, Math.min(nii, agi - floor));
  L.addlMedicare = 0.009 * Math.max(0, L.wages + seEarnings - floor);
  L.totalTax = L.taxAfterCredits + L.seTax + L.niit + L.addlMedicare;

  // Payments and result
  L.withheld = pos(r.withheld); L.estimated = pos(r.estimated);
  L.payments = L.withheld + L.estimated + L.actc;
  L.result = L.payments - L.totalTax; // above zero: refund
  L.effective = L.totalIncome > 0 ? L.totalTax / L.totalIncome : 0;
  // State: the state's own rules when one is picked; returns saved before state picking used a flat rate.
  L.state = STATE_TAX_2026[r.state] ? r.state : '';
  L.statePaid = pos(r.stateWithheld) + pos(r.stateEstimated);
  if (L.state) {
    const earn2 = mfj ? pos(r.spouseWages) : 0;
    const s = stateIncomeTax(L.state, { status: st, agi, fti: L.taxable, fedTax: L.taxAfterCredits, fedStd: L.standard, fedCtc: L.childCredit,
      kids, otherDeps: others, earn1: pos(r.wages) + L.seProfit, earn2, inc2: Math.min(earn2, Math.max(0, agi)) });
    Object.assign(L, { stateTax: s.tax, stateTaxable: s.taxable, stateNone: s.none, stateTop: s.top, stateSplit: !!s.split });
    L.stateResult = L.statePaid - L.stateTax;
  } else {
    const rate = Math.min(20, pos(r.stateRate)) / 100;
    L.stateTax = rate * Math.max(0, agi);
    L.stateResult = rate ? L.statePaid - L.stateTax : null;
  }
  return L;
}

// What the year's losses take off the federal tax.
function lossSaving(r, facts) {
  const L = computeReturn(r, facts);
  return L.loss.total ? computeReturn({ ...r, stGain: Math.max(0, L.stGain), ltGain: Math.max(0, L.ltGain), lossCarry: 0 }, facts).totalTax - L.totalTax : 0;
}

// Marginal rate: how much the next $1,000 of wages would add in federal tax.
function marginalRate(r, facts) {
  const base = computeReturn(r, facts).totalTax;
  return (computeReturn({ ...r, wages: (Number(r.wages) || 0) + 1000 }, facts).totalTax - base) / 1000;
}
