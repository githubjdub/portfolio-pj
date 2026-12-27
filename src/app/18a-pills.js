// ---- Pill explanations ------------------------------------------------------------------------------
// Hover, focus or tap a pill (Contributor, Pro, Tracked live, Reported quarterly...) for a small card that says what
// it means. One card floats over the page, so nothing can cut it off. Mark a pill with pillTip(kind) or, for a
// one-off, pillNote(title, text).
const TIER_ORDER = ['contributor', 'trusted', 'top_voice'], TIER_MIN = { contributor: 10, trusted: 40, top_voice: 100 };
// What each tier needs right now, if this member's Cred has loaded. Otherwise the standard numbers.
const tierNeeds = (k) => { const t = (myCred.data?.tiers || []).find(x => x.tier === k); return Number(t?.needs) || Number(t?.min) || TIER_MIN[k]; };
const pillTip = (kind) => `data-pill="${escapeHtml(kind)}"`;
const pillNote = (title, text) => `data-pill="note" data-pill-title="${escapeHtml(title)}" data-pill-text="${escapeHtml(text)}"`;

// The same card for a button: what it does, in its own color. kind: a key of TIP_LOOKS.
const setTip = (b, kind, title, text = '') => { Object.assign(b.dataset, { pill: `act:${kind}`, pillTitle: title, pillText: text }); };
const tipAttrs = (kind, title, text = '') => `data-pill="act:${kind}" data-pill-title="${escapeHtml(title)}" data-pill-text="${escapeHtml(text)}"`;
const TIP_LOOKS = {
  save: ['#0f172a', '<path d="M4 2.5h8v11l-4-2.8-4 2.8z"/>'],
  up: ['#059669', '<path d="M8 13V3.5M3.5 8 8 3.5 12.5 8"/>'],
  award: ['#d97706', '<circle cx="8" cy="8" r="6.2"/><path d="M10 6.2a2.5 2.5 0 1 0 0 3.6"/>'],
  comment: ['#0284c7', '<path d="M2.5 3.5h11v7.6H7.4L4.6 13.6v-2.5H2.5z"/>'],
  share: ['#7c3aed', '<path d="M8 9.8V2.2M5 5l3-3 3 3M3 8.6v5.2h10V8.6"/>'],
  hide: ['#64748b', '<path d="M2 8s2.2-4 6-4 6 4 6 4-2.2 4-6 4-6-4-6-4zM3 13 13 3"/>'],
  show: ['#059669', '<path d="M2 8s2.2-4 6-4 6 4 6 4-2.2 4-6 4-6-4-6-4z"/><circle cx="8" cy="8" r="1.8"/>']
};
const PILL_ICONS = {
  pro: '<path d="M8 1.8 13.2 5 8 14.2 2.8 5z"/><path d="M2.8 5h10.4"/>',
  free: '<circle cx="8" cy="5.6" r="2.6"/><path d="M3 13.6c.6-2.6 2.5-4 5-4s4.4 1.4 5 4"/>',
  note: '<circle cx="8" cy="8" r="6"/><path d="M8 7.4v3.2M8 5.2v.1"/>'
};
// { title, text, icon, tint, steps: [[label, on]], foot }
function pillInfo(el) {
  const [kind, id] = (el.dataset.pill || '').split(':'); // an empty title="" has nothing to explain
  if (kind === 'plain') return { title: '', text: el.dataset.pillText, plain: true };
  if (kind === 'act') { const [tint, d] = TIP_LOOKS[id] || TIP_LOOKS.up; return { title: el.dataset.pillTitle, text: el.dataset.pillText || '', tint, icon: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>` }; }
  const icon = (k) => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PILL_ICONS[k]}</svg>`;
  if (kind === 'tier' && CRED_TIERS[id]) {
    const at = TIER_ORDER.indexOf(id), next = TIER_ORDER[at + 1];
    return { title: CRED_TIERS[id].name, text: `Earned ${fmtCount(tierNeeds(id))} or more Cred in the past 30 days, from upvotes, new followers and reports of their holdings.`,
      icon: credIcon(''), tint: CRED_TIERS[id].color, steps: TIER_ORDER.map((k, i) => [`${fmtCount(tierNeeds(k))}+`, i <= at]), foot: next ? `Next up: ${CRED_TIERS[next].name}` : 'The highest tier on Folio' };
  }
  if (kind === 'trust') {
    const step = Number(el.dataset.step), s = TRUST_STEPS[step - 1];
    return s ? { title: s.name, text: s.what, icon: `<svg viewBox="0 0 16 12" fill="currentColor" aria-hidden="true">${[0, 1, 2, 3].map(i => `<rect x="${i * 4.2}" y="${8.4 - i * 2.8}" width="2.9" height="${3.6 + i * 2.8}" rx="1"${i < step ? '' : ' opacity=".25"'}/>`).join('')}</svg>`,
      tint: step >= 3 ? '#059669' : '#64748b', steps: TRUST_STEPS.map((_, i) => ['', i < step]), foot: `Trust level ${step} of ${TRUST_STEPS.length}` } : null;
  }
  if (kind === 'pro') return { title: 'Pro member', text: 'On Folio’s paid plan. It adds tools and alerts, and never changes Cred, returns or a place on the leaderboard.', icon: icon('pro'), tint: '#0f766e' };
  if (kind === 'free') return { title: 'Free plan', text: 'Track your portfolio, follow people, comment and earn Cred. Pro adds more tools and alerts.', icon: icon('free'), tint: '#64748b' };
  return el.dataset.pillText ? { title: el.dataset.pillTitle, text: el.dataset.pillText, icon: icon('note'), tint: '#64748b' } : null;
}
window.folioPills = (() => {
  let card = null, on = null, touch = false, timer = 0;
  // Every plain title="" on the page gets the card too: the browser's own black and white box never shows. The title is
  // set aside while the pointer or the keyboard is on the element, and put back after.
  let held = null;
  const watch = new MutationObserver(() => { if (held?.hasAttribute('title')) { const el = held; take(el); if (on === el) { on = null; show(el); } } });
  function take(el) {
    const t = el.getAttribute('title').trim(); if (!t) return;
    if (held && held !== el) give();
    held = el; watch.disconnect(); el.removeAttribute('title');
    if (!el.dataset.pill || el.dataset.pill === 'plain') { el.dataset.pill = 'plain'; el.dataset.pillText = t; }
    el.dataset.title = t;
    if (!el.textContent.trim() && !el.hasAttribute('aria-label')) el.setAttribute('aria-label', t);
    watch.observe(el, { attributes: true, attributeFilter: ['title'] });
  }
  function give() {
    if (!held) return; const el = held; held = null; watch.disconnect();
    if (!el.hasAttribute('title')) el.setAttribute('title', el.dataset.title);
    if (el.dataset.pill === 'plain') { delete el.dataset.pill; delete el.dataset.pillText; }
    delete el.dataset.title;
  }
  function place() {
    const r = on.getBoundingClientRect(), w = card.offsetWidth, h = card.offsetHeight, page = document.documentElement.clientWidth, gap = 8, edge = 12;
    const x = Math.max(edge, Math.min(page - w - edge, r.left + r.width / 2 - w / 2)), below = r.top - h - gap < 64; // clear of the top bar
    card.style.left = `${x}px`; card.style.top = `${below ? r.bottom + gap : r.top - h - gap}px`;
    card.style.setProperty('--from', below ? '-4px' : '4px'); card.style.setProperty('--at', `${r.left + r.width / 2 - x}px`);
  }
  function show(el) {
    if (on === el) return true;
    const p = pillInfo(el); if (!p) return false;
    if (!card) { card = document.createElement('div'); card.id = 'pill-card'; card.setAttribute('role', 'tooltip'); document.body.append(card); }
    on?.removeAttribute('aria-describedby'); on = el;
    card.style.setProperty('--tint', p.tint || '#64748b'); card.classList.toggle('is-plain', Boolean(p.plain));
    card.innerHTML = p.plain ? `<span class="pc-text">${escapeHtml(p.text)}</span>` : `<span class="pc-top"><span class="pc-icon">${p.icon}</span><span class="pc-title">${escapeHtml(p.title)}</span></span>${p.text ? `<span class="pc-text">${escapeHtml(p.text)}</span>` : ''}${
      p.steps ? `<span class="pc-steps" aria-hidden="true">${p.steps.map(([l, lit]) => `<span class="${lit ? 'is-lit' : ''}"><i></i>${l}</span>`).join('')}</span>` : ''}${p.foot ? `<span class="pc-foot">${escapeHtml(p.foot)}</span>` : ''}`;
    el.setAttribute('aria-describedby', 'pill-card');
    card.classList.remove('is-on'); place(); void card.offsetWidth; card.classList.add('is-on');
    return true;
  }
  function hide() { clearTimeout(timer); give(); if (!on) return; on.removeAttribute('aria-describedby'); on = null; card.classList.remove('is-on'); }
  // The pill itself, or the one inside a button that has keyboard focus.
  const pillAt = (t) => t.closest?.('[data-pill]');
  const tipAt = (t) => { const el = t.closest?.('[data-pill], [title]'), own = t.closest?.('[title]'); if (own) take(own); return el; };
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    if (held && !held.contains(e.target)) hide();
    const el = tipAt(e.target); if (el && el === on) return;
    clearTimeout(timer); if (!el) return hide();
    timer = setTimeout(() => show(el), on ? 0 : /^(act|plain)/.test(el.dataset.pill) ? 260 : 90);
  });
  document.addEventListener('focusin', (e) => { if (touch) return; const el = (e.target.matches?.(':focus-visible') ? tipAt(e.target) : null) || (e.target.matches?.('button') && e.target.querySelector(':scope > [data-pill]:only-child')); if (el && e.target.matches(':focus-visible')) show(el); else hide(); });
  document.addEventListener('focusout', () => { if (!touch) hide(); });
  document.addEventListener('pointerdown', (e) => { touch = e.pointerType === 'touch'; }, true);
  // Touch: a pill on its own opens the card. One that is also a button opens it first, and does its job on the second
  // tap. Pills inside a bigger button (a row in a list) leave the tap to that button.
  document.addEventListener('click', (e) => {
    if (!touch) return hide();
    const el = pillAt(e.target), b = e.target.closest?.('button, a, label, summary');
    if (!el || (b && b !== el && b.children.length > 1) || el.matches('[data-trust], [data-pill^="act:"]')) return hide();
    if (on === el) { hide(); return; }
    if (show(el)) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  addEventListener('scroll', hide, { passive: true, capture: true }); addEventListener('resize', hide);
  // The page redrew and took the pill with it.
  new MutationObserver(() => { if (on && !on.isConnected) hide(); }).observe(document.body, { childList: true, subtree: true });
  return { hide };
})();
