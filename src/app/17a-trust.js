// ---- Trust label ------------------------------------------------------------------------------------
// How sure Folio is about a member's numbers, in four steps, worded the same everywhere. The database decides the
// step (trust_of); this only shows it. Tags are empty until their labels arrive in one batch, like avatars, and stay
// empty for members who share nothing or before the database update has run.
const TRUST_STEPS = [
  { name: 'Typed in', short: 'Typed in', what: 'The member typed these numbers in. Folio hasn’t recalculated them yet.', next: 'Save your portfolio and turn on sharing. Folio then works out your numbers itself.' },
  { name: 'Calculated by Folio', short: 'Calculated', what: 'Folio worked out the returns from the member’s saved trades and real closing prices. The trades themselves are typed in.', next: 'Keep your portfolio saved for 30 days and leave past trades as they are.' },
  { name: 'Tracked live', short: 'Tracked live', what: 'Folio has also recorded what the portfolio holds each day for 30 days or more, and no past trades changed in the last 90 days. A winning trade added later can’t change that record.', next: 'A linked brokerage that matches your holdings and buy dates.' },
  { name: 'Matches brokerage', short: 'Matches brokerage', what: 'Holdings and buy dates match a linked brokerage, checked in the last 7 days. Linking isn’t open to everyone yet.', next: '' }
];
window.folioTrust = (() => {
  const FRESH = 10 * 60e3, known = new Map(), want = new Set(), asked = new Set(); // username → { t, at }; names waiting; names on their way
  let off = false, timer = 0, pending = 0;
  const key = (name) => String(name || '').toLowerCase();
  const get = (name) => known.get(key(name))?.t || null;
  const bars = (step) => `<svg class="trust-bars" viewBox="0 0 16 12" aria-hidden="true">${[0, 1, 2, 3].map(i => `<rect x="${i * 4.2}" y="${8.4 - i * 2.8}" width="2.9" height="${3.6 + i * 2.8}" rx="1"${i < step ? '' : ' opacity=".25"'}/>`).join('')}</svg>`;
  const month = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  const text = (t, full) => { const s = TRUST_STEPS[t.step - 1]; return full && t.step === 3 && t.since ? `${s.name} since ${month(t.since)}` : full ? s.name : s.short; };
  function fill(el) {
    const t = get(el.dataset.trust), size = el.dataset.trustSize, sig = t ? `${t.step}|${t.since || ''}` : '';
    if ((el.dataset.trustNow || '') === sig) return;
    el.dataset.trustNow = sig; el.hidden = !t; if (!t) { el.innerHTML = ''; return; }
    el.dataset.step = t.step;
    if (size === 'icon') { el.innerHTML = `${bars(t.step)}<span class="sr-only">${escapeHtml(text(t, true))}</span>`; el.title = text(t, true); }
    else el.innerHTML = `${bars(t.step)}${escapeHtml(text(t, size === 'full'))}`;
    if (el.tagName === 'BUTTON') { el.title = 'What this means'; el.setAttribute('aria-label', `${text(t, true)}: what this means`); }
  }
  // size: 'full' (profile), '' (lists) or 'icon' (tight rows). `still` for tags inside something that is already a button.
  const tag = (name, size = '', still = false) => {
    const n = escapeHtml(key(name)), at = `data-trust="${n}" data-trust-size="${size}" hidden class="trust${size === 'icon' ? ' trust-icon' : ''}"`;
    return still || size === 'icon' ? `<span ${at}></span>` : `<button type="button" ${at}></button>`;
  };
  async function load() {
    const names = [...want].slice(0, 200); names.forEach(n => want.delete(n));
    if (!names.length || off || !supabaseClient) return;
    names.forEach(n => asked.add(n));
    const { data, error } = await supabaseClient.rpc('trust_for', { names }).then(r => r, (e) => ({ error: e }));
    names.forEach(n => asked.delete(n));
    if (error) { // not run yet: stop asking. Anything else: try these again in a minute.
      if (error.code === 'PGRST202' || error.code === '42883') off = true;
      else names.forEach(n => known.set(n, { t: known.get(n)?.t || null, at: Date.now() - FRESH + 60e3 }));
      return;
    }
    const ok = (t) => t && t.step >= 1 && t.step <= TRUST_STEPS.length ? { step: Number(t.step), since: /^\d{4}-\d{2}-\d{2}$/.test(t.since) ? t.since : '' } : null;
    names.forEach(n => known.set(n, { t: ok(data?.[n]), at: Date.now() }));
    scan();
  }
  function scan() {
    document.querySelectorAll('[data-trust]').forEach(el => {
      const n = el.dataset.trust, k = known.get(n);
      if (k) fill(el);
      if (n && !off && !asked.has(n) && !(k && Date.now() - k.at < FRESH)) want.add(n);
    });
    if (want.size) { clearTimeout(timer); timer = setTimeout(load, 60); }
  }
  function explain(name) {
    const t = get(name); if (!t) return;
    const own = key(name) === key(accountPlan.username), d = document.createElement('dialog');
    d.className = 'av-dialog'; d.setAttribute('aria-labelledby', 'trust-title');
    d.innerHTML = `<div class="p-5 sm:p-6 text-sm">
      <h2 id="trust-title" class="text-base font-semibold text-slate-900 dark:text-white">How sure is Folio?</h2>
      <p class="fx-muted text-xs mt-1">Every shared portfolio has one of these four labels. Members can’t pick or edit theirs.</p>
      <ol class="mt-4 space-y-1">${TRUST_STEPS.map((s, i) => { const on = i + 1 === t.step; return `<li${on ? ' aria-current="step"' : ''} class="flex gap-3 rounded-xl p-3 ${on ? 'bg-slate-100 dark:bg-white/10' : ''}"><span class="trust trust-icon self-start mt-1" data-step="${i + 1}">${bars(i + 1)}</span><span class="min-w-0"><span class="block font-semibold text-slate-900 dark:text-white">${escapeHtml(on ? text(t, true) : s.name)}${on ? ` <span class="font-normal fx-muted">· ${own ? 'you' : `@${escapeHtml(key(name))}`}</span>` : ''}</span><span class="block text-xs fx-muted mt-0.5 leading-relaxed">${s.what}</span></span></li>`; }).join('')}</ol>
      ${own && TRUST_STEPS[t.step - 1].next ? `<p class="mt-4 text-xs text-slate-700 dark:text-slate-300"><span class="font-semibold">Your next step:</span> ${TRUST_STEPS[t.step - 1].next}</p>` : ''}
      <p class="mt-4 text-xs fx-muted">A label says where the numbers come from. It isn’t a rating of the portfolio.</p>
      <div class="mt-5 flex justify-end"><button type="button" data-trust-close class="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-900 hover:bg-slate-700 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900">Done</button></div></div>`;
    d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-trust-close]')) d.close(); });
    d.addEventListener('close', () => d.remove());
    document.body.append(d); d.showModal(); d.querySelector('[data-trust-close]').focus();
  }
  document.addEventListener?.('click', (e) => { const b = e.target.closest?.('button[data-trust]'); if (b) { e.preventDefault(); explain(b.dataset.trust); } });
  if (typeof MutationObserver === 'function' && document.body) {
    new MutationObserver(() => { if (!pending) pending = requestAnimationFrame(() => { pending = 0; scan(); }); }).observe(document.body, { childList: true, subtree: true });
    scan();
  }
  return { tag, forget: (name) => { known.delete(key(name)); scan(); } };
})();
const trustTag = (name, size, still) => window.folioTrust.tag(name, size, still);
