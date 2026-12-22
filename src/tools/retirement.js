// First visit: a few plain questions, one at a time, before the full planner appears.
const RET_QUESTIONS = [
  { id: 'status', type: 'choice', q: () => 'Have you retired yet?', hint: () => 'This shapes the questions that follow.',
    opts: [['working', 'Not yet', 'I’m still working or saving'], ['retired', 'Yes, I’m retired', 'I’m living on my savings and income']] },
  { id: 'age', type: 'num', q: () => 'How old are you?', min: 18, max: 100, unit: 'years old' },
  { id: 'target', type: 'num', when: a => a.status !== 'retired', q: () => 'At what age would you like to retire?', hint: () => 'A rough guess is fine. You can change it any time.',
    chips: [55, 60, 62, 65, 67, 70], min: 19, max: 100, unit: 'years old', check: (v, a) => v > a.age ? '' : 'Pick an age older than you are now.' },
  { id: 'savings', type: 'money', folio: true,
    q: a => a.status === 'retired' ? 'About how much do you have in savings and investments?' : 'About how much have you saved for retirement so far?',
    hint: () => 'Count 401(k)s, IRAs, brokerage and savings you’ll live on. A round number is fine.' },
  { id: 'monthly', type: 'money', when: a => a.status !== 'retired', q: () => 'How much do you put away each month?', hint: () => 'Enter 0 if nothing right now.' },
  { id: 'spend', type: 'money', positive: true,
    q: a => a.status === 'retired' ? 'How much do you spend in a typical year?' : 'How much do you expect to spend each year once retired?',
    hint: a => a.status === 'retired' ? 'Everything: housing, food, travel, health care.' : 'Many people plan on 70–80% of what they spend now.' },
  { id: 'ss', type: 'money',
    q: a => a.status === 'retired' ? 'How much do you get each year from Social Security or a pension?' : 'How much do you expect each year from Social Security or a pension?',
    hint: () => 'Your Social Security statement at ssa.gov has an estimate. Enter 0 if you’re not sure; you can add it later.' }
];
const retIntro = { manual: false, step: 0, a: {}, drawn: '' };
const retIntroQuestions = () => RET_QUESTIONS.filter(q => !q.when || q.when(retIntro.a));
function retIntroActive() {
  // Live check, so answers synced from the account later still skip it; "Answer again" forces it.
  return retIntro.manual || (!state.settings.retIntroDone && inputNumber('ret-age') == null);
}
function startRetIntro() {
  const age = inputNumber('ret-age'), target = inputNumber('ret-target-age');
  retIntro.a = {
    ...(age != null && target != null ? { status: target <= age ? 'retired' : 'working' } : {}),
    age, target: target != null && age != null && target > age ? target : null, savings: inputNumber('ret-savings'),
    monthly: inputNumber('ret-monthly'), spend: inputNumber('ret-spend'), ss: inputNumber('ret-ss')
  };
  Object.assign(retIntro, { manual: true, step: 0, drawn: '' });
  renderRetirement();
  document.getElementById('panel-retirement').scrollIntoView({ block: 'start', behavior: 'smooth' });
}
function closeRetIntro(apply) {
  const a = retIntro.a;
  if (apply) {
    const retired = a.status === 'retired';
    rememberInput('ret-age', a.age);
    rememberInput('ret-target-age', retired ? a.age : a.target);
    rememberInput('ret-savings', a.savings ?? 0);
    rememberInput('ret-monthly', retired ? 0 : (a.monthly ?? 0));
    rememberInput('ret-spend', a.spend);
    rememberInput('ret-ss', a.ss ?? 0);
    // Long-run stock/bond mix after inflation, unless the person already set their own.
    if (inputNumber('ret-return') == null) rememberInput('ret-return', '6.5');
    if (inputNumber('ret-vol') == null) rememberInput('ret-vol', '15');
  }
  state.settings = { ...state.settings, retIntroDone: true };
  StorageEngine.save();
  Object.assign(retIntro, { manual: false, drawn: '' });
  document.getElementById('ret-intro').classList.add('hidden');
  document.getElementById('ret-main').classList.remove('hidden');
  renderRetirement();
  if (apply) {
    document.getElementById('mc-success').closest('.inst-card')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    window.showToast('Here’s your plan. Change any number above to see how it moves.');
  }
}
function drawRetIntro(dir = 1) {
  const qs = retIntroQuestions();
  retIntro.step = Math.min(retIntro.step, qs.length - 1);
  const q = qs[retIntro.step], a = retIntro.a, n = qs.length, i = retIntro.step;
  const key = `${q.id}:${i}/${n}`;
  const box = document.getElementById('ret-intro');
  box.classList.remove('hidden');
  document.getElementById('ret-main').classList.add('hidden');
  if (retIntro.drawn === key) return;
  const first = !retIntro.drawn;
  retIntro.drawn = key;
  const val = a[q.id];
  let body = '';
  if (q.type === 'choice') {
    body = `<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">${q.opts.map(([v, t, d], k) => `<button type="button" data-q style="--q-i:${2 + k}" data-ret-choice="${v}" aria-pressed="${val === v}"
      class="text-left p-4 rounded-xl border transition-colors ${val === v ? 'border-slate-900 dark:border-white bg-slate-50 dark:bg-white/5' : 'border-slate-200 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500'}">
      <div class="text-sm font-semibold text-slate-900 dark:text-white">${t}</div><div class="text-xs fx-muted mt-0.5">${d}</div></button>`).join('')}</div>`;
  } else {
    const money = q.type === 'money';
    const folioMV = q.folio ? computePortfolio().totalSelectedMV : 0;
    body = `<div class="flex items-center gap-2 max-w-xs">
        ${money ? '<span class="text-lg fx-muted">$</span>' : ''}
        <input id="ret-q-input" type="number" inputmode="${money ? 'decimal' : 'numeric'}" min="${q.min ?? 0}" ${q.max ? `max="${q.max}"` : ''} step="${money ? 'any' : '1'}" value="${val ?? ''}" aria-label="${escapeHtml(q.q(a))}"
          class="w-full px-4 py-3 rounded-xl text-lg font-mono bg-slate-50 dark:bg-folio-darkSurface border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-slate-400/60" />
        ${q.unit ? `<span class="text-sm fx-muted whitespace-nowrap">${q.unit}</span>` : ''}
      </div>
      ${q.chips ? `<div class="flex flex-wrap gap-2">${q.chips.filter(c => !(a.age >= c)).map(c => `<button type="button" data-ret-chip="${c}" class="fx-chip">${c}</button>`).join('')}</div>` : ''}
      ${folioMV > 0 ? `<button type="button" data-ret-chip="${Math.round(folioMV)}" class="fx-chip">Use my Folio portfolio · ${fmtUSD0(folioMV)}</button>` : ''}`;
  }
  const pct = Math.round((i + 1) / n * 100);
  box.innerHTML = `<div data-ret-card class="fx-card p-6 sm:p-8 max-w-2xl mx-auto space-y-5">
    <div class="space-y-2" data-q style="--q-i:0">
      <div class="flex items-center justify-between text-[11px] fx-muted"><span>${i === 0 && !a.status ? 'A few quick questions' : `Question ${i + 1} of ${n}`}</span><button type="button" data-ret-skip class="hover:underline">Skip, show me the full planner</button></div>
      <div class="h-1 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"><div class="fx-q-bar h-full bg-slate-700 dark:bg-slate-300" style="width:${pct}%"></div></div>
    </div>
    <div data-q style="--q-i:1"><h3 class="text-lg font-bold text-slate-900 dark:text-white">${escapeHtml(q.q(a))}</h3>${q.hint ? `<p class="text-xs fx-muted mt-1">${escapeHtml(q.hint(a))}</p>` : ''}</div>
    <div class="space-y-3" ${q.type === 'choice' ? '' : 'data-q style="--q-i:2"'}>${body}</div>
    <p id="ret-q-error" class="text-xs text-rose-600 dark:text-rose-400 min-h-[1rem]" role="alert"></p>
    <div class="flex items-center justify-between gap-3" data-q style="--q-i:${q.type === 'choice' ? 2 + q.opts.length : 3}">
      ${i > 0 ? '<button type="button" data-ret-back class="fx-chip">Back</button>' : '<span></span>'}
      ${q.type === 'choice' ? '' : `<button type="button" data-ret-next class="px-5 py-2.5 rounded-xl text-sm font-semibold bg-slate-900 hover:bg-slate-700 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900">${i === n - 1 ? 'See my plan' : 'Continue'}</button>`}
    </div>
  </div>`;
  const card = box.querySelector('[data-ret-card]');
  qMotion.enter(card, dir, first); qMotion.bar(card, first ? 0 : retIntro.pct || 0, pct);
  retIntro.pct = pct;
  document.getElementById('ret-q-input')?.focus({ preventScroll: true });
}
// Fades the current question out before moving to the next (dir 1) or previous (dir -1) one.
async function retIntroGo(dir, move) {
  if (retIntro.moving) return;
  retIntro.moving = true;
  try { await qMotion.leave(document.querySelector('[data-ret-card]'), dir); move(); drawRetIntro(dir); } finally { retIntro.moving = false; }
}
function retIntroNext() {
  const qs = retIntroQuestions(), q = qs[retIntro.step], a = retIntro.a;
  const err = (m) => { document.getElementById('ret-q-error').textContent = m; document.getElementById('ret-q-input')?.focus(); };
  if (q.type !== 'choice') {
    const raw = document.getElementById('ret-q-input').value.trim();
    const v = Number(raw);
    if (!raw || !Number.isFinite(v) || v < 0) return err(q.type === 'money' ? 'Enter an amount (0 is fine).' : 'Enter a number.');
    if (q.min != null && v < q.min || q.max != null && v > q.max) return err(`Enter a number from ${q.min} to ${q.max}.`);
    if (q.positive && v <= 0) return err('Enter an amount above 0.');
    const bad = q.check?.(v, a);
    if (bad) return err(bad);
    a[q.id] = q.type === 'num' ? Math.round(v) : v;
  }
  if (retIntro.step >= qs.length - 1) return closeRetIntro(true);
  retIntroGo(1, () => { retIntro.step++; });
}
function bindRetIntro() {
  const box = document.getElementById('ret-intro');
  box.addEventListener('click', (e) => {
    const choice = e.target.closest('[data-ret-choice]')?.dataset.retChoice;
    const chip = e.target.closest('[data-ret-chip]')?.dataset.retChip;
    if (retIntro.moving) return;
    if (choice) { retIntro.a.status = choice; retIntro.moving = true; qMotion.pick(e.target.closest('[data-ret-choice]')).then(() => { retIntro.moving = false; retIntroNext(); }); }
    else if (chip) { document.getElementById('ret-q-input').value = chip; retIntroNext(); }
    else if (e.target.closest('[data-ret-next]')) retIntroNext();
    else if (e.target.closest('[data-ret-back]')) retIntroGo(-1, () => { retIntro.step = Math.max(0, retIntro.step - 1); });
    else if (e.target.closest('[data-ret-skip]')) closeRetIntro(false);
  });
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'ret-q-input') { e.preventDefault(); retIntroNext(); } });
  document.getElementById('btn-ret-intro').addEventListener('click', startRetIntro);
}

function renderRetirement() {
  if (retIntroActive()) { drawRetIntro(); return false; }
  const v = {};
  const missing = [];
  [['ret-age', 'your age'], ['ret-savings', 'savings'], ['ret-target-age', 'retirement age'], ['ret-spend', 'yearly spending'],
   ['ret-return', 'yearly growth'], ['ret-vol', 'yearly ups and downs']].forEach(([id, label]) => {
    v[id] = inputNumber(id);
    if (v[id] == null) missing.push(label);
  });
  if (missing.length) {
    showRetirementEmpty(missing);
    return false;
  }
  blankNote('ret-results', null);
  const age = Math.min(100, Math.max(18, Math.round(v['ret-age'])));
  const startVal = Math.max(0, v['ret-savings']);
  // A retirement age at or below today's age means already retired: withdrawals start now.
  const retAge = Math.max(age, Math.round(v['ret-target-age']));
  const retired = retAge <= age;
  const monthly = retired ? 0 : Math.max(0, inputNumber('ret-monthly') ?? 0);
  const annualSpend = Math.max(0, v['ret-spend']);
  const ssIncome = Math.max(0, inputNumber('ret-ss') ?? 0);
  const mu = v['ret-return'] / 100;
  const sigma = Math.max(0.02, v['ret-vol'] / 100);
  document.getElementById('ret-paths-note').textContent = `2,000 simulated paths · ${(sigma * 100).toFixed(sigma * 100 % 1 ? 1 : 0)}% yearly swings`;
  const endAge = Math.max(90, age + 10);
  const years = endAge - age;
  const paths = 2000;

  const byYear = Array.from({ length: years + 1 }, () => new Float64Array(paths));
  let survived = 0;

  for (let p = 0; p < paths; p++) {
    let w = startVal;
    byYear[0][p] = w;
    for (let y = 1; y <= years; y++) {
      const u1 = Math.max(1e-7, Math.random());
      const u2 = Math.random();
      const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      const r = mu - 0.5 * sigma * sigma + sigma * z;
      const currAge = age + y;
      if (currAge <= retAge) {
        w = Math.max(0, w * Math.exp(r) + monthly * 12);
      } else {
        const netNeed = Math.max(0, annualSpend - (currAge >= 67 ? ssIncome : ssIncome * 0.6));
        w = Math.max(0, w * Math.exp(r) - netNeed);
      }
      byYear[y][p] = w;
    }
    if (w > 0) survived++;
  }

  const pct = (arr, q) => {
    const s = Array.from(arr).sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor(s.length * q))];
  };

  const series = byYear.map((arr, idx) => ({
    age: age + idx,
    p10: pct(arr, 0.10),
    p25: pct(arr, 0.25),
    p50: pct(arr, 0.50),
    p75: pct(arr, 0.75),
    p90: pct(arr, 0.90)
  }));

  // Already retired: show what's likely left 20 years out instead of "at retirement" (which is today).
  const checkAge = retired ? Math.min(endAge, age + 20) : retAge;
  const retIdx = Math.min(series.length - 1, Math.max(0, checkAge - age));
  document.getElementById('mc-success-label').textContent = `Chance your money lasts to age ${endAge}`;
  document.getElementById('mc-ret-median-label').textContent = retired ? `Typical amount left at age ${checkAge}` : `Median wealth at retirement (${retAge})`;
  document.getElementById('mc-ret-p10-label').textContent = retired ? `Bad-luck case at age ${checkAge} (10th percentile)` : 'Bad-luck case at retirement (10th percentile)';
  document.getElementById('mc-success').textContent = `${((survived / paths) * 100).toFixed(1)}%`;
  document.getElementById('mc-ret-median').textContent = fmtUSD(series[retIdx].p50);
  document.getElementById('mc-ret-p10').textContent = fmtUSD(series[retIdx].p10);

  const container = document.getElementById('chart-mc-fan');
  container.innerHTML = '';
  const width = container.clientWidth || 860, height = 300, m = { top: 16, right: 20, bottom: 28, left: 68 };
  const innerW = width - m.left - m.right, innerH = height - m.top - m.bottom;
  const isDark = document.documentElement.classList.contains('dark');

  const x = d3.scaleLinear().domain([age, endAge]).range([0, innerW]);
  const y = d3.scaleLinear().domain([0, Math.max(100000, d3.max(series, d => d.p90) * 1.05)]).range([innerH, 0]);
  const svg = d3.select(container).append('svg').attr('width', width).attr('height', height);
  const g = svg.append('g').attr('transform', `translate(${m.left},${m.top})`);

  g.append('g').call(d3.axisLeft(y).ticks(5).tickSize(-innerW).tickFormat(''))
    .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').attr('stroke', isDark ? '#1e293b' : '#e2e8f0'));
  g.append('g').call(d3.axisLeft(y).ticks(5).tickFormat(maskAxis(d => d >= 1e6 ? '$' + (d / 1e6).toFixed(1) + 'M' : '$' + Math.round(d / 1e3) + 'k')))
    .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').remove())
    .call(s => s.selectAll('text').attr('fill', isDark ? '#94a3b8' : '#64748b').attr('font-size', '11px').attr('font-family', 'Inter, system-ui, sans-serif'));
  g.append('g').attr('transform', `translate(0,${innerH})`).call(d3.axisBottom(x).ticks(8).tickFormat(d => 'Age ' + d))
    .call(s => s.select('.domain').attr('stroke', isDark ? '#334155' : '#cbd5e1')).call(s => s.selectAll('line').remove())
    .call(s => s.selectAll('text').attr('fill', isDark ? '#94a3b8' : '#64748b').attr('font-size', '11px'));

  const band90 = d3.area().x(d => x(d.age)).y0(d => y(d.p10)).y1(d => y(d.p90)).curve(d3.curveMonotoneX);
  const band50 = d3.area().x(d => x(d.age)).y0(d => y(d.p25)).y1(d => y(d.p75)).curve(d3.curveMonotoneX);
  const medLine = d3.line().x(d => x(d.age)).y(d => y(d.p50)).curve(d3.curveMonotoneX);

  g.append('path').datum(series).attr('fill', 'rgba(16,185,129,0.12)').attr('d', band90);
  g.append('path').datum(series).attr('fill', 'rgba(16,185,129,0.22)').attr('d', band50);
  g.append('path').datum(series).attr('fill', 'none').attr('stroke', isDark ? '#34d399' : '#1e7e4f').attr('stroke-width', 2.4).attr('d', medLine);

  if (!retired) {
    g.append('line').attr('x1', x(retAge)).attr('x2', x(retAge)).attr('y1', 0).attr('y2', innerH)
      .attr('stroke', '#94a3b8').attr('stroke-width', 1.5).attr('stroke-dasharray', '4,4');
    g.append('text').attr('x', x(retAge) + 6).attr('y', 14).attr('fill', '#94a3b8').attr('font-size', '11px').text(`Retire (${retAge})`);
  }

  attachD3Crosshair({
    container, g, width: innerW, height: innerH, xScale: x, data: series, getX: d => d.age,
    renderTipHtml: (pt) =>
      `<div class="text-slate-400 font-mono">Age ${pt.age}</div>` +
      `<div class="font-mono text-sky-400">90th: ${fmtUSD(pt.p90)}</div>` +
      `<div class="font-mono text-emerald-400 font-bold">Median: ${fmtUSD(pt.p50)}</div>` +
      `<div class="font-mono text-amber-400">10th: ${fmtUSD(pt.p10)}</div>`
  });
}
