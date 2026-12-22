// --- TAB 9: RETIREMENT (2,000-PATH MONTE CARLO WITH SOCIAL SECURITY & CROSSHAIR) ---
// Start from the real portfolio value until someone types their own figure.
const typedValue = new Set();
function seedStartValue(id, value) {
  const el = document.getElementById(id);
  if (typedValue.has(id) || !(value > 0)) return;
  el.value = Math.round(value);
}

// Motion for question flows: the old question fades out, the next eases in (title, then answers), and Back
// reverses the direction. Redraws on the same question (toggling a chip) don't animate.
const qMotion = {
  reduce: () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  wait: (ms) => new Promise(r => setTimeout(r, ms)),
  async leave(card, dir = 1) {
    if (!card || qMotion.reduce()) return;
    card.classList.toggle('fx-q-rev', dir < 0); card.classList.add('fx-q-leave');
    await qMotion.wait(150);
  },
  enter(card, dir = 1, first = false) {
    if (!card) return;
    card.classList.add('fx-q-enter'); card.classList.toggle('fx-q-rev', dir < 0); if (first) card.classList.add('fx-q-first');
    setTimeout(() => card.classList.remove('fx-q-enter', 'fx-q-rev', 'fx-q-first'), 1100);
  },
  // The progress bar is redrawn with the card; start it at the old width so it glides to the new one.
  bar(card, from, to) {
    const el = card?.querySelector('.fx-q-bar'); if (!el || from === to) return;
    el.style.width = `${from}%`; void el.offsetWidth; requestAnimationFrame(() => { el.style.width = `${to}%`; });
  },
  async pick(btn) { btn?.classList.add('fx-q-picked'); await qMotion.wait(qMotion.reduce() ? 60 : 200); }
};

// One question at a time. Used by first visits (net worth, alerts) and setup flows.
// Step: { id, q, hint?, type: 'choice'|'multi'|'money'|'custom', when?(a), opts?, chips?, html?(a), read?(box, a) }
// choice opts: [[value, title, description]]; multi opts: [[value, label]]; money chips: [[value, label]].
window.stepFlow = function stepFlow(host, cfg) {
  const f = { i: 0, a: cfg.answers || {}, shown: null, pct: 0 };
  const qs = () => cfg.steps.filter(st => !st.when || st.when(f.a));
  const txt = (v) => typeof v === 'function' ? v(f.a) : (v || '');
  function draw(dir = 1) {
    const list = qs();
    f.i = Math.min(f.i, list.length - 1);
    const st = list[f.i], n = list.length, i = f.i, val = f.a[st.id];
    let body = '';
    if (st.type === 'choice') {
      body = `<div class="grid grid-cols-1 ${st.opts.length > 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-2'} gap-3">${st.opts.map(([v, t, d], k) => `<button type="button" data-q style="--q-i:${2 + k}" data-sf-choice="${escapeHtml(v)}" aria-pressed="${val === v}"
        class="text-left p-4 rounded-xl border transition-colors ${val === v ? 'border-slate-900 dark:border-white bg-slate-50 dark:bg-white/5' : 'border-slate-200 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500'}">
        <div class="text-sm font-semibold text-slate-900 dark:text-white">${escapeHtml(t)}</div>${d ? `<div class="text-xs fx-muted mt-0.5">${escapeHtml(d)}</div>` : ''}</button>`).join('')}</div>`;
    } else if (st.type === 'multi') {
      const sel = new Set(val || []);
      body = `<div class="flex flex-wrap gap-2" role="group">${st.opts.map(([v, t]) => `<button type="button" data-sf-multi="${escapeHtml(v)}" aria-pressed="${sel.has(v)}" class="fx-chip !text-sm !px-3.5 !py-2 ${sel.has(v) ? '!border-slate-900 dark:!border-white !bg-slate-50 dark:!bg-white/5 !text-slate-900 dark:!text-white' : ''}">${sel.has(v) ? '✓ ' : ''}${escapeHtml(t)}</button>`).join('')}</div>`;
    } else if (st.type === 'money') {
      body = `<div class="flex items-center gap-2 max-w-xs"><span class="text-lg fx-muted">$</span>
        <input data-sf-input type="number" inputmode="decimal" min="0" step="any" value="${val ?? ''}" placeholder="0" aria-label="${escapeHtml(txt(st.q))}"
          class="w-full px-4 py-3 rounded-xl text-lg font-mono bg-slate-50 dark:bg-folio-darkSurface border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-slate-400/60" /></div>
        ${st.chips ? `<div class="flex flex-wrap gap-2">${txt(st.chips).map(([v, t]) => `<button type="button" data-sf-chip="${v}" class="fx-chip">${escapeHtml(t)}</button>`).join('')}</div>` : ''}`;
    } else body = st.html(f.a);
    const last = i === n - 1;
    const pct = Math.round((i + 1) / n * 100), key = `${st.id}:${i}`, fresh = f.shown !== key, first = f.shown === null;
    host.innerHTML = `<div data-sf-card class="${cfg.bare ? '' : 'fx-card p-6 sm:p-8 '}max-w-2xl mx-auto space-y-5">
      <div class="space-y-2" data-q style="--q-i:0">
        <div class="flex items-center justify-between gap-3 text-[11px] fx-muted"><span>${i === 0 && cfg.intro ? escapeHtml(cfg.intro) : `Question ${i + 1} of ${n}`}</span>${cfg.skipLabel ? `<button type="button" data-sf-skip class="hover:underline text-right">${escapeHtml(cfg.skipLabel)}</button>` : ''}</div>
        <div class="h-1 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"><div class="fx-q-bar h-full bg-slate-700 dark:bg-slate-300" style="width:${pct}%"></div></div>
      </div>
      <div data-q style="--q-i:1"><h3 class="text-lg font-bold text-slate-900 dark:text-white">${escapeHtml(txt(st.q))}</h3>${st.hint ? `<p class="text-xs fx-muted mt-1">${escapeHtml(txt(st.hint))}</p>` : ''}</div>
      <div class="space-y-3 text-xs" ${st.type === 'choice' ? '' : 'data-q style="--q-i:2"'}>${body}</div>
      <p data-sf-error class="text-xs text-rose-600 dark:text-rose-400 min-h-[1rem]" role="alert"></p>
      <div class="flex items-center justify-between gap-3" data-q style="--q-i:${st.type === 'choice' ? 2 + st.opts.length : 3}">
        ${i > 0 ? '<button type="button" data-sf-back class="fx-chip">Back</button>' : '<span></span>'}
        ${st.type === 'choice' ? '' : `<button type="button" data-sf-next class="px-5 py-2.5 rounded-xl text-sm font-semibold bg-slate-900 hover:bg-slate-700 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900">${last ? escapeHtml(cfg.doneLabel || 'Done') : 'Continue'}</button>`}
      </div>
    </div>`;
    const card = host.querySelector('[data-sf-card]');
    if (fresh) { qMotion.enter(card, dir, first); qMotion.bar(card, first ? 0 : f.pct, pct); }
    f.shown = key; f.pct = pct;
    host.querySelector('[data-sf-input]')?.focus({ preventScroll: true });
  }
  // Fades the current question out, then draws the next (dir 1) or previous (dir -1) one.
  async function go(dir, move) {
    f.busy = true;
    try { await qMotion.leave(host.querySelector('[data-sf-card]'), dir); move(); draw(dir); } finally { f.busy = false; }
  }
  async function next() {
    if (f.busy) return;
    const list = qs(), st = list[f.i];
    const err = (m) => { host.querySelector('[data-sf-error]').textContent = m; };
    if (st.type === 'money') {
      const raw = host.querySelector('[data-sf-input]').value.trim(), v = raw === '' ? 0 : Number(raw);
      if (!Number.isFinite(v) || v < 0) return err('Enter an amount, or leave it blank for 0.');
      f.a[st.id] = v;
    } else if (st.type === 'multi' && st.min && !(f.a[st.id] || []).length) return err(st.minMsg || 'Pick at least one.');
    else if (st.type === 'custom' && st.read) {
      f.busy = true; host.querySelector('[data-sf-next]')?.setAttribute('disabled', '');
      let bad = '';
      try { bad = await st.read(host, f.a); } finally { f.busy = false; host.querySelector('[data-sf-next]')?.removeAttribute('disabled'); }
      if (bad) return err(bad);
    }
    if (f.i >= qs().length - 1) return cfg.onDone(f.a);
    return go(1, () => { f.i++; });
  }
  host.onclick = (e) => {
    const t = (sel) => e.target.closest(sel);
    if (f.busy) return;
    if (t('[data-sf-choice]')) {
      const b = t('[data-sf-choice]'); f.a[qs()[f.i].id] = b.dataset.sfChoice;
      f.busy = true; qMotion.pick(b).then(() => { f.busy = false; next(); });
    }
    else if (t('[data-sf-multi]')) {
      const id = qs()[f.i].id, v = t('[data-sf-multi]').dataset.sfMulti, cur = new Set(f.a[id] || []);
      cur.has(v) ? cur.delete(v) : cur.add(v); f.a[id] = [...cur]; draw();
    }
    else if (t('[data-sf-chip]')) { host.querySelector('[data-sf-input]').value = t('[data-sf-chip]').dataset.sfChip; next(); }
    else if (t('[data-sf-next]')) next();
    else if (t('[data-sf-back]')) go(-1, () => { f.i = Math.max(0, f.i - 1); });
    else if (t('[data-sf-skip]')) cfg.onSkip?.(f.a);
    else qs()[f.i]?.onClick?.(e, f.a, draw);
  };
  host.onkeydown = (e) => { if (e.key === 'Enter' && e.target.matches('[data-sf-input]')) { e.preventDefault(); next(); } };
  draw();
  return f;
};
