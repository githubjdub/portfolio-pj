// --- RETIREMENT: 5,000 possible futures. The questions it starts with are in questions.js. ---
function renderRetirement() {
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
  document.getElementById('ret-paths-note').textContent = `5,000 possible futures, with ${(sigma * 100).toFixed(sigma * 100 % 1 ? 1 : 0)}% yearly swings`;
  const endAge = Math.max(90, age + 10);
  const years = endAge - age;
  const paths = 5000;

  const byYear = Array.from({ length: years + 1 }, () => new Float64Array(paths)), draw = makePrng(7919);   // the same draws every time: the answer only changes with the plan
  let survived = 0;

  for (let p = 0; p < paths; p++) {
    let w = startVal;
    byYear[0][p] = w;
    for (let y = 1; y <= years; y++) {
      const r = mu - 0.5 * sigma * sigma + sigma * draw();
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

  const series = byYear.map((ends, i) => ({ age: age + i, ...spreadOf(ends) }));

  // Already retired: show what's likely left 20 years out instead of "at retirement" (which is today).
  const checkAge = retired ? Math.min(endAge, age + 20) : retAge;
  const retIdx = Math.min(series.length - 1, Math.max(0, checkAge - age));
  document.getElementById('mc-success-label').textContent = `Chance your money lasts to age ${endAge}`;
  document.getElementById('mc-ret-median-label').textContent = retired ? `Middle outcome at age ${checkAge}` : `Middle outcome at retirement (${retAge})`;
  document.getElementById('mc-ret-p10-label').textContent = retired ? `If markets go badly, at age ${checkAge}` : 'If markets go badly (1 in 10 end lower)';
  document.getElementById('mc-success').textContent = chanceText(survived, paths);
  document.getElementById('mc-ret-median').textContent = fmtUSD0(series[retIdx].p50);
  document.getElementById('mc-ret-p10').textContent = fmtUSD0(series[retIdx].p10);
  // An amount they'd like to have by then. Its name is from the page this question used to be on, so what people typed there is still in it.
  const goal = Math.max(0, inputNumber('mcl-goal') ?? 0);
  document.getElementById('mc-goal-label').textContent = !goal ? 'Reaching a goal' : retired ? `Chance you still have ${fmtUSD0(goal)} at age ${checkAge}` : `Chance of having ${fmtUSD0(goal)} by ${retAge}`;
  document.getElementById('mc-goal').textContent = goal ? chanceText(byYear[retIdx].reduce((n, end) => n + (end >= goal), 0), paths) : '—';
  document.getElementById('btn-ret-goal').classList.toggle('hidden', goal > 0);

  const container = document.getElementById('chart-mc-fan');
  container.innerHTML = '';
  const width = container.clientWidth || 860, height = 300, m = { top: 16, right: 20, bottom: 28, left: 68 };
  const innerW = width - m.left - m.right, innerH = height - m.top - m.bottom;
  const isDark = document.documentElement.classList.contains('dark');

  const x = d3.scaleLinear().domain([age, endAge]).range([0, innerW]);
  const y = d3.scaleLinear().domain([0, Math.max(100000, d3.max(series, d => d.p90) * 1.05, goal * 1.1)]).range([innerH, 0]);
  const svg = d3.select(container).append('svg').attr('width', width).attr('height', height);
  const g = svg.append('g').attr('transform', `translate(${m.left},${m.top})`);

  g.append('g').call(d3.axisLeft(y).ticks(5).tickSize(-innerW).tickFormat(''))
    .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').attr('stroke', isDark ? '#1e293b' : '#e2e8f0'));
  g.append('g').call(d3.axisLeft(y).ticks(5).tickFormat(axisUSD))
    .call(s => s.select('.domain').remove()).call(s => s.selectAll('line').remove())
    .call(s => s.selectAll('text').attr('fill', isDark ? '#94a3b8' : '#64748b').attr('font-size', '11px').attr('font-family', 'Inter, system-ui, sans-serif'));
  g.append('g').attr('transform', `translate(0,${innerH})`).call(d3.axisBottom(x).tickValues(yearTicks(age, endAge, innerW, 48)).tickFormat(d => 'Age ' + d))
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
    g.append('text').attr('x', x(retAge) + 6).attr('y', 14).attr('fill', isDark ? '#94a3b8' : '#64748b').attr('font-size', '11px').text(`Retire (${retAge})`);
  }

  if (goal) {
    g.append('line').attr('x1', 0).attr('x2', innerW).attr('y1', y(goal)).attr('y2', y(goal))
      .attr('stroke', '#94a3b8').attr('stroke-width', 1.5).attr('stroke-dasharray', '4,4');
    g.append('text').attr('x', 6).attr('y', y(goal) - 6).attr('fill', isDark ? '#94a3b8' : '#64748b').attr('font-size', '11px').text(`Goal: ${axisUSD(goal)}`);   // on the left, where the futures haven't spread out yet
  }

  attachD3Crosshair({
    container, g, width: innerW, height: innerH, xScale: x, data: series, getX: d => d.age,
    renderTipHtml: (pt) => futuresTip(`Age ${pt.age}`, pt)
  });
}
