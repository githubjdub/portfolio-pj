// =========================================================================
// 1. GLOBAL TOAST & FORMATTING HELPERS
// =========================================================================
// A small yes/no dialog that matches the app. Resolves true on confirm. body is trusted HTML; a button in it with data-fa="word" resolves to that word.
window.folioAsk = function folioAsk({ title, body = '', confirm = 'Continue', cancel = 'Cancel', tone = 'ok' } = {}) {
  return new Promise(resolve => {
    const prev = document.activeElement;
    const wrap = document.createElement('div');
    wrap.className = 'fixed inset-0 z-[300] flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-sm';
    wrap.innerHTML = `<div role="alertdialog" aria-modal="true" aria-labelledby="fa-title" class="w-full max-w-md rounded-2xl bg-white dark:bg-folio-darkCard border border-slate-200 dark:border-slate-700 shadow-2xl p-5 text-xs text-slate-700 dark:text-slate-200">
      <h2 id="fa-title" class="sec-title">${title}</h2>
      <div class="mt-2 leading-relaxed">${body}</div>
      <div class="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" data-fa="no" class="btn">${cancel}</button>
        <button type="button" data-fa="yes" class="btn btn-main${tone === 'danger' ? ' btn-danger' : ''}">${confirm}</button>
      </div></div>`;
    const done = (v) => { wrap.remove(); document.removeEventListener('keydown', onKey, true); try { prev?.focus?.({ preventScroll: true }); } catch (_) {} resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); } };
    wrap.addEventListener('click', (e) => { const b = e.target.closest('[data-fa]')?.dataset.fa; if (b) done(b === 'yes' ? true : b === 'no' ? false : b); else if (e.target === wrap) done(false); });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(wrap);
    wrap.querySelector('[data-fa="no"]').focus();
  });
};

// A bigger window with its own content: the year card, the check-in, a new message. The page stays where it was behind it.
function folioDialog(label, html, cls = '') {
  const d = document.createElement('dialog'); d.className = `mo ${cls}`; d.setAttribute('aria-label', label); d.tabIndex = -1;
  d.innerHTML = `<button type="button" data-mo-close aria-label="Close" class="mo-x"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg></button><div class="mo-in">${html}</div>`;
  const shut = () => d.close(); window.addEventListener('hashchange', shut);
  d.addEventListener('close', () => { window.removeEventListener('hashchange', shut); d.remove(); });
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-mo-close]')) d.close(); });
  document.body.appendChild(d); d.showModal(); d.focus();   // the window itself, so its close button isn't ringed
  return d;
}

// Dates in a sentence stay in one piece: "Dec 22" and "Dec 14–18" never break over two lines.
const keepDates = (text) => String(text ?? '').replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2})\b(–(?=\d))?/g, (all, month, day, dash) => `${month}\u00a0${day}${dash ? '–\u2060' : ''}`);
// Runs something once, when a part of the page is about to scroll into view.
function whenNear(el, run) {
  if (!('IntersectionObserver' in window)) return run();
  const eye = new IntersectionObserver((seen) => { if (!seen.some(s => s.isIntersecting)) return; eye.disconnect(); run(); }, { rootMargin: '300px' });
  eye.observe(el);
}
// Draws part of a page again and puts the keyboard back on the same control. Controls are told apart by their data- attributes.
function keepFocus(draw) {
  const el = document.activeElement, mark = (x) => JSON.stringify({ ...x.dataset }), was = mark(el || document.body);
  draw();
  if (was !== '{}' && el !== document.body && !el.isConnected) [...document.querySelectorAll(el.tagName)].find(x => x.offsetParent && mark(x) === was)?.focus({ preventScroll: true });
}
// Whether someone is in the middle of typing (or picking from a list), so one-letter shortcuts and pop-ups wait.
const isTyping = () => Boolean(document.activeElement?.matches('input:not([type="checkbox"]), textarea, select, [contenteditable="true"]'));

// Marks which buttons of a group are on. The look comes from [aria-pressed] in styles.css.
const setPressed = (sel, on) => document.querySelectorAll(sel).forEach(b => b.setAttribute('aria-pressed', String(Boolean(on(b)))));

// Small drawn signs: up and down triangles, and the watch star.
const tri = (up, color = '') => `<i class="tri${up ? '' : ' is-down'}"${color ? ` style="color:${color}"` : ''} aria-hidden="true"></i>`;
const starIcon = (on) => `<svg class="star${on ? ' is-on' : ''}" viewBox="0 0 16 16" aria-hidden="true"><path d="m8 1.8 1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z"/></svg>`;

// Sliders fill up to where they are (--at in styles.css).
const paintSlider = (el) => el.style.setProperty('--at', `${(Number(el.value) - Number(el.min)) / ((Number(el.max) - Number(el.min)) || 1) * 100}%`);
document.addEventListener('input', (e) => { if (e.target.type === 'range') paintSlider(e.target); });

window.showToast = function showToast(message, type = 'info', action = null) {
  const container = document.getElementById('toast-container');
  if (!container || [...container.children].some(t => t.dataset.text === message)) return; // already on screen
  const el = document.createElement('div');
  el.dataset.text = message;
  const tone = type === 'error'
    ? 'bg-rose-950/95 border-rose-500/40 text-rose-100'
    : 'bg-folio-nav/95 border-slate-700 text-slate-100';
  el.className = `pointer-events-auto cursor-pointer flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2.5 rounded-xl border text-xs font-medium shadow-2xl backdrop-blur-md transition-all duration-200 opacity-0 translate-y-2 ${tone}`;
  el.textContent = message;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.addEventListener('click', () => el.remove()); // a tap closes it early
  if (action) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'font-bold text-white underline';
    btn.textContent = action.label;
    btn.addEventListener('click', () => { el.remove(); action.run(); });
    el.appendChild(btn);
  }
  container.appendChild(el);
  requestAnimationFrame(() => el.classList.remove('opacity-0', 'translate-y-2'));
  setTimeout(() => {
    el.classList.add('opacity-0', 'translate-y-2');
    setTimeout(() => el.remove(), 220);
  }, action ? 8000 : 3000);
};

const fmtUSD = (n) => privacyOn() ? `$${MASK}` : fmtPx(n);
const fmtUSD0 = (v) => privacyOn() ? `$${MASK}` : (v < 0 ? '-' : '') + '$' + Math.round(Math.abs(v)).toLocaleString('en-US');   // whole dollars
// Hide amounts: dollar amounts of your own money and share counts show as dots, for using Folio
// in public or on a shared screen. Prices and percentages stay visible (fmtPx is for prices).
const MASK = '•••••';
const privacyOn = () => Boolean(document.documentElement?.classList?.contains('folio-private'));
// What rounds to zero is zero: never "-$0.00" or "-0.00%".
const fmtPx = (n) => {
  const val = Number.isFinite(n) ? n : 0;
  const abs = Math.abs(val).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (val < 0 && abs !== '0.00' ? '-$' : '$') + abs;
};
const maskAxis = (f) => (d) => privacyOn() ? '•••' : f(d);
const fmtNum = (n) => privacyOn() ? MASK : (Number.isFinite(n) ? n : 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const fmtPct = (r, signed = false) => {
  const val = (Number.isFinite(r) ? r : 0) * 100, text = val.toFixed(2);
  return Number(text) === 0 ? '0.00%' : `${signed && val > 0 ? '+' : ''}${text}%`;
};
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}[c]));

// ---- Links in member bios. Same rules as public.bio_link_problem (20270203000000_bio_links.sql), which has
// the final say; this copy only gives instant feedback while typing. Rendered links go through the outbound warning.
const BIO_LINK_RE = /(?:https?:\/\/|www\.)[^\s<>"']+/gi;
const BIO_MAX_LINKS = 3;
const BIO_HELP = 'You can add up to 3 links (https://…). Visitors see a “You’re leaving Folio” notice before they open one. No link shorteners, adult sites or offensive words.';
const LINK_SHORTENERS = new Set(['bit.ly', 'bitly.com', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'v.gd', 'buff.ly', 'rebrand.ly', 'cutt.ly', 'shorturl.at', 'tiny.cc', 'rb.gy', 't.ly', 's.id', 'lnkd.in', 'shorte.st', 'adf.ly', 'bl.ink']);
// Splits a matched link into the URL and any sentence punctuation stuck to its end ("see https://x.com).").
function splitLinkTail(raw) {
  let url = raw, tail = '';
  while (/[.,;:!?'")\]]$/.test(url)) {
    if (url.endsWith(')') && (url.match(/\(/g) || []).length >= (url.match(/\)/g) || []).length) break; // wikipedia_(x)
    tail = url.slice(-1) + tail; url = url.slice(0, -1);
  }
  return [url, tail];
}
function bioLinkProblem(text) {
  const t = String(text || '').toLowerCase();
  if (/(javascript|vbscript|data|file|blob)\s*:/.test(t)) return 'Bios can only link to websites (https://…).';
  const links = t.match(BIO_LINK_RE) || [];
  if (links.length > BIO_MAX_LINKS) return `Bios can have up to ${BIO_MAX_LINKS} links.`;
  for (const raw of links) {
    const authority = raw.replace(/^https?:\/\//, '').split(/[/?#]/)[0];
    if (authority.includes('@')) return 'Links can\'t have a name and @ before the website.';
    const host = authority.split(':')[0].replace(/[.,;:!?)\]]+$/, '');
    if (/^[0-9.]+$/.test(host) || host.startsWith('[')) return 'Links need a website name, not an IP address.';
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(host)) return 'One of the links doesn\'t look like a website address.';
    if ([...LINK_SHORTENERS].some(d => host === d || host.endsWith(`.${d}`))) return 'Link shorteners hide where a link goes. Please use the full address.';
  }
  return '';
}
// Escaped text with http(s) and www. links turned into outbound links. Everything else stays plain text.
function richBio(text) {
  const s = String(text || '');
  let out = '', last = 0;
  for (const m of s.matchAll(BIO_LINK_RE)) {
    const [raw, tail] = splitLinkTail(m[0]);
    let url;
    try { url = new URL(/^www\./i.test(raw) ? `https://${raw}` : raw); } catch { url = null; }
    out += escapeHtml(s.slice(last, m.index));
    if (url && /^https?:$/.test(url.protocol) && !url.username && !url.password) {
      const shown = (url.host + url.pathname.replace(/\/$/, '') + url.search).replace(/^www\./, '');
      out += `<a href="${escapeHtml(url.href)}" data-outbound target="_blank" rel="nofollow noopener noreferrer ugc" class="font-medium text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-2 hover:decoration-current [overflow-wrap:anywhere]">${escapeHtml(shown.length > 48 ? `${shown.slice(0, 46)}…` : shown)}</a>${escapeHtml(tail)}`;
    } else out += escapeHtml(m[0]);
    last = m.index + m[0].length;
  }
  return out + escapeHtml(s.slice(last));
}
// Escaped text with links, $TICKERS and @names. Only text outside a link is touched.
function richText(text) {
  return richBio(text).replace(/(<a [\s\S]*?<\/a>)|(^|[\s(])\$([A-Z]{1,5}(?:\.[A-Z])?)(?![A-Za-z0-9])|(^|[\s(])@([a-z0-9_]{3,20})(?![A-Za-z0-9_])/g, (m, a, p1, tk, p2, name) =>
    a || (tk ? `${p1}<button type="button" data-feed-stock="${tk}" class="font-ticker font-semibold text-slate-900 dark:text-white hover:underline">$${tk}</button>`
      : `${p2}<button type="button" data-follow-open="${name}" class="font-semibold text-slate-900 dark:text-white hover:underline">@${name}</button>`));
}
// A text field that grows with what's typed.
const growBox = (t, most = 320) => { t.style.height = 'auto'; t.style.height = `${Math.min(most, t.scrollHeight + 2)}px`; };
// "You're leaving Folio": every link members wrote asks first, like Reddit does for links off the site. auxclick is the middle button.
// Links are only on profiles so far (bios and social links), so a report names whose profile it was on.
async function leaveFolio(e) {
  const a = e.target.closest?.('a[data-outbound]');
  if (!a || e.defaultPrevented || e.button > 1) return;
  e.preventDefault();
  let url;
  try { url = new URL(a.href); } catch { return; }
  if (!/^https?:$/.test(url.protocol)) return;
  if (url.origin === location.origin) { location.href = url.href; return; }
  const host = url.hostname.replace(/^www\./, ''), whose = state.activeTab === 'member' ? memberView.name : '';
  const ok = await window.folioAsk({
    title: 'You’re leaving Folio',
    body: `<p>This link goes to <strong class="text-slate-900 dark:text-white">${escapeHtml(host)}</strong>, a site Folio doesn’t run or check.${a.dataset.outbound === 'social' ? ' Members add these themselves, so the account may not be theirs.' : ''}</p>
      <p class="mt-2 p-2 rounded-lg bg-slate-50 dark:bg-folio-darkSurface border border-slate-200 dark:border-slate-700 font-mono text-[11px] break-all">${escapeHtml(url.href)}</p>
      <p class="mt-2 fx-muted">Never enter your Folio password, bank or card details on a site you reached from a link. Folio will never ask you to.</p>${whose && whose !== accountPlan.username ? '<p class="mt-3"><button type="button" data-fa="report" class="fx-link">Report this link</button></p>' : ''}`,
    confirm: `Continue to ${escapeHtml(host.length > 28 ? `${host.slice(0, 26)}…` : host)}`, cancel: 'Go back', tone: 'warn'
  });
  if (ok === true) return window.open(url.href, '_blank', 'noopener,noreferrer');
  if (ok !== 'report') return;
  const { error } = await supabaseClient.rpc('send_feedback', { p_body: `Reported link on @${whose}’s profile: ${url.href}`.slice(0, 900), p_page: 'member', p_device: deviceKind() }).then(r => r, (err) => ({ error: err }));
  window.showToast(error ? error.hint || 'Couldn’t send the report. Try again.' : 'Thanks. The Folio team will take a look.', error ? 'error' : 'success');
}
['click', 'auxclick'].forEach(type => document.addEventListener?.(type, leaveFolio)); // ?. : the unit tests load this script with a stub document

// Monthly report state (used by Profile, the Cred guide and the publisher further down).
const monthly = { uid: null, status: 'idle', data: null, missing: false, filing: false, triedAt: 0 };
// "Dec 22, 2026" from a date or YYYY-MM-DD.
const fullDate = (d) => (d instanceof Date ? d : new Date(`${String(d).slice(0, 10)}T12:00:00Z`)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const reportMonth = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

// Current US trading-calendar date (Eastern), YYYY-MM-DD
const TODAY_STR = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const fmtCount = (n) => Number(n || 0).toLocaleString('en-US');
// Two letters for someone without a Foo: "Nancy Pelosi" is NP.
const initials = (name) => { const w = String(name).replace(/,|\b(Jr|Sr|II|III|IV)\b\.?/g, ' ').trim().split(/\s+/); return ((w[0]?.[0] || '') + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase(); };

// Foo in the pictures on the first page and on pages with nothing to show yet (avatar/src/poses.js), each on its own soft color.
const FOO_PICS = { hello: 'mint', garden: 'mint', quiet: 'sky', friends: 'rose', look: 'sand', read: 'sand', trophy: 'gold', crystal: 'lilac' };
const fooPic = (name) => `<span class="foo-pic is-${FOO_PICS[name]}" aria-hidden="true"><img src="avatar/poses/${name}.webp?v=18" alt="" decoding="async"></span>`;
// Gift boxes and the Coin, drawn in 3D once (avatar/src/gifts.js). "-s" is the small size.
// Icons drawn with one line, for the rows of the feed and the Inbox and the cards on You.
const LINE_ICON = {
  plus: 'M12 5v14M5 12h14', up: 'M12 19V5.5M6 11.2l6-6 6 6', back: 'M14.5 6l-6 6 6 6', dots: 'M5.5 12h.01M12 12h.01M18.5 12h.01', pen: 'M5 19l1-4.2L15.8 5a1.9 1.9 0 0 1 2.7 0l.5.5a1.9 1.9 0 0 1 0 2.7L9.2 18zM14 6.8l3.2 3.2',
  dome: 'M12 3v2.2M6.8 11.5a5.2 5.2 0 0 1 10.4 0M4.8 11.5h14.4M6.8 11.5V17M10.3 11.5V17M13.7 11.5V17M17.2 11.5V17M4 19.5h16', fund: 'M5 20V6l7-3v17M12 9h7v11M8 9h1.2M8 13h1.2M15 13h1.2M15 16.5h1.2M3 20h18',
  person: 'M12 12a3.8 3.8 0 1 0 0-7.6 3.8 3.8 0 0 0 0 7.6zM4.8 20a7.2 7.2 0 0 1 14.4 0', talk: 'M5 5.5h14V15h-7l-4 3.5V15H5z', case: 'M4 8.5h16V19H4zM9 8.5V6h6v2.5M4 13h16', x: 'M7 7l10 10M17 7L7 17', go: 'M9.5 6l6 6-6 6',
  grid: 'M4 5h7v7H4zM13 5h7v4h-7zM13 12h7v7h-7zM4 15h7v4H4z', trend: 'M3.5 17l6-6 4 4 7-8M15.5 7h5v5', sun: 'M3.5 17.5h17M7 17.5a5 5 0 0 1 10 0M12 6v3M5.2 10.2l1.9 1.7M18.8 10.2l-1.9 1.7', paper: 'M6.5 4h11v16l-2.7-1.7L12 20l-2.8-1.7L6.5 20zM9.8 8.5h4.4M9.8 12.2h4.4',
  percent: 'M18.5 5.5l-13 13M7.7 10.2a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM16.3 18.8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', tag: 'M4.5 12V4.5H12l7.8 7.8-7.5 7.5zM8.2 8.2h.01', out: 'M8 16L16.5 7.5M9.5 7h7.5v7.5',
  coin: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM14.7 9.4c-.5-.8-1.5-1.2-2.7-1.2-1.5 0-2.7.7-2.7 1.9 0 2.7 5.5 1.3 5.5 4.1 0 1.2-1.2 2-2.8 2-1.3 0-2.4-.5-2.9-1.4M12 6.6v1.6m0 8v1.4', mix: 'M4 7h8M18 7h2M4 17h2M12 17h8M15 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM9 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  week: 'M5 19V11M10 19V6M15 19v-5M20 19V9', star: 'M12 4.5l2.3 4.8 5.2.7-3.8 3.7.9 5.2-4.6-2.5-4.6 2.5.9-5.2L4.5 10l5.2-.7z', bell: 'M6 9.5a6 6 0 0 1 12 0c0 5 2 6 2 7H4c0-1 2-2 2-7zM10 20a2.2 2.2 0 0 0 4 0', flag: 'M6 20V4.5h11.5l-2.3 3.8 2.3 3.7H6',
  friends: 'M9 11.5a3.3 3.3 0 1 0 0-6.6 3.3 3.3 0 0 0 0 6.6zM2.8 19.5a6.2 6.2 0 0 1 12.4 0M15.6 5.2a3.3 3.3 0 0 1 0 6.1M17.3 13.9a6.2 6.2 0 0 1 3.9 5.6', lock: 'M7 11V8.2a5 5 0 0 1 10 0V11M5.5 11h13v8.5h-13zM12 14.5v2', door: 'M6.5 20V4.5h11V20M4 20h16M14 12.4h.01', check: 'M5 12.5l4.5 4.5L19 7.5',
  globe: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM3.8 12h16.4M12 3.5c2.6 2.4 3.8 5.2 3.8 8.5s-1.2 6.1-3.8 8.5c-2.6-2.4-3.8-5.2-3.8-8.5S9.4 5.9 12 3.5z', purse: 'M4 8h16v11H4zM4 8l11-3.5V8M15.5 13.5h.01', nopay: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM6.2 6.2l11.6 11.6',
  medal: 'M12 20.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11zM8.5 10.7L5.5 3.5h4l2.5 6M15.5 10.7l3-7.2h-4L12 9.5', pin: 'M9 4h6l-.7 6.2 3.2 3.3H6.5l3.2-3.3zM12 13.5V20', key: 'M7.8 16.4a4.4 4.4 0 1 0 0-8.8 4.4 4.4 0 0 0 0 8.8zM12.2 12H21M16.6 12v3.4M20.2 12v2.6', link: 'M10 14l4-4M8.5 11.5l-2 2a3.5 3.5 0 0 0 5 5l2-2M15.5 12.5l2-2a3.5 3.5 0 0 0-5-5l-2 2'
};
const lineIcon = (k, cls = '') => `<svg class="ic${cls ? ` ${cls}` : ''}" viewBox="0 0 24 24" aria-hidden="true"><path d="${LINE_ICON[k]}"/></svg>`;
// A headline that opens the official page. Its arrow stays on the line of the last word.
const outTitle = (url, title) => { const at = title.trimEnd().lastIndexOf(' ') + 1; return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">${escapeHtml(title.slice(0, at))}<span class="${title.length - at < 24 ? 'whitespace-nowrap' : ''}">${escapeHtml(title.slice(at).trimEnd())}${lineIcon('out')}</span><span class="sr-only"> (opens the official page)</span></a>`; };
const giftPic = (name) => `avatar/gifts/${name}.webp?v=18`;
// Seasons and celebrations that bring a gift: the name, and for a holiday the greeting on the banner. Dates, Coins and items come
// from the database, the colors from styles.css ([data-theme]) and the boxes from avatar/src/gifts.js.
const SEASON_NAMES = {
  newyear: ['New Year', 'Happy New Year'], winter: ['Winter'], lunar: ['Lunar New Year', 'Celebrate Lunar New Year'], valentine: ['Valentine’s Day', 'Happy Valentine’s Day'],
  spring: ['Spring'], patrick: ['St. Patrick’s Day', 'Happy St. Patrick’s Day'], earth: ['Earth Day', 'Happy Earth Day'], market: ['Wall Street birthday', 'Happy birthday, Wall Street'],
  summer: ['Summer'], july: ['Independence Day', 'Happy Fourth of July'], fall: ['Fall'], moon: ['Moon Festival', 'Happy Moon Festival'],
  halloween: ['Halloween', 'Happy Halloween'], diwali: ['Diwali', 'Happy Diwali'], thanks: ['Thanksgiving', 'Happy Thanksgiving']
};
const seasonName = (id) => SEASON_NAMES[id]?.[0] || id[0].toUpperCase() + id.slice(1);
const seasonCalled = (id) => SEASON_NAMES[id]?.[1] ? seasonName(id) : seasonName(id).toLowerCase();   // inside a sentence: "your winter gift", "your Halloween gift"
const giftBox = (theme) => SEASON_NAMES[theme] || /^(launch|board|ribbon)$/.test(theme) ? theme : /^friend/.test(theme) ? 'friend' : 'team';   // which box a gift comes in
// Months are 'YYYY-MM'. topPart: how much of the leaderboard gets Coins, in words.
const nearDay = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(day.slice(0, 4) === TODAY_STR.slice(0, 4) ? {} : { year: 'numeric' }), timeZone: 'UTC' }).replace(' ', '\u00a0');   // "Dec 9", with the year when it isn't this one
// "Dec 14–18", or "Dec 28–Jan 1".
const weekSpan = (from, to) => `${nearDay(from).replace(/, \d+$/, '')}–${from.slice(5, 7) === to.slice(5, 7) ? Number(to.slice(8)) : nearDay(to).replace(/, \d+$/, '')}`;
const fmtPoints = (n) => `${Math.abs(n).toFixed(1)} point${Math.abs(n).toFixed(1) === '1.0' ? '' : 's'}`;
// A company's name as filings write it ("ALPHABET INC", "NU HLDGS LTD DEL") in normal letters. They stop after 28 letters, so a last word
// can be cut off. Short words without a vowel stay in capitals (KKR, LPL).
const FILING_WORDS = { hldgs: 'Holdings', hldg: 'Holding', grp: 'Group', intl: 'International', corp: 'Corp', inc: 'Inc', co: 'Co', cos: 'Cos', ltd: 'Ltd', fin: 'Financial', finl: 'Financial', svcs: 'Services', sys: 'Systems', res: 'Resources', mfg: 'Manufacturing',
  manufac: 'Manufacturing', mng: 'Mining', pwr: 'Power', pete: 'Petroleum', indl: 'Industrial', matls: 'Materials', rlty: 'Realty', ppty: 'Property', pptys: 'Properties', apt: 'Apartment', cmntys: 'Communities', distr: 'Distribution', tr: 'Trust', pac: 'Pacific', amer: 'America', natl: 'National', nu: 'Nu', of: 'of', and: 'and', for: 'for', the: 'The',
  ...Object.fromEntries('Air Aon Arm Bio Box Eli Fix Gap Gas Gen Hut Lam Mid New One Rad Sea Sun Two ASML CBRE AECOM IQVIA'.split(' ').map(w => [w.toLowerCase(), w])) };
const filingName = (s) => String(s || '').trim().replace(/\b(N V|S A|P L C)\b/g, (x) => x.replace(/ /g, '')).replace(/\s+(NEW|DEL|DE|MD|NY|COM|SHS|IN|COR|CORPORATI?O?|[A-Z]|CL [A-C]|(SPON(SORED)? )?ADR)$/i, '')
  .replace(/[^\s-]+/g, (w) => w !== w.toUpperCase() ? w : FILING_WORDS[w.toLowerCase()] || (w.length < 4 || /[&\d]/.test(w) || !/[AEIOUY]/.test(w) ? w : w[0] + w.slice(1).toLowerCase())).replace(/ com (?=(inc|corp|co)$)/i, '.com ');
// "KO", "KO and PG", "KO, PG and V", and past the limit "KO, PG and 4 more".
function andMore(list, most = 3) {
  const n = list.length > most ? most - 1 : list.length, rest = list.length - n, shown = list.slice(0, n);
  return rest ? `${shown.join(', ')} and ${rest} more` : shown.length < 2 ? shown.join('') : `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`;
}
const fullMonth = (ym) => new Date(`${ym}-15T12:00:00`).toLocaleDateString('en-US', { month: 'long' });
const monthDay = (day) => new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });   // '2027-01-01' to "January 1"
const topPart = (share) => share >= 100 ? 'everyone' : `the top ${{ 50: 'half', 25: 'quarter' }[share] || `${share}%`}`;
const boardPart = (share) => `${topPart(share)} ${share >= 100 ? 'on' : 'of'} the leaderboard`;
const capital = (s) => s[0].toUpperCase() + s.slice(1);
// "8 days left", "5 hours left". ends: a time in milliseconds.
function timeLeft(ends) {
  const ms = ends - Date.now(), h = Math.ceil(ms / 36e5);
  return h > 48 ? `${Math.floor(ms / 864e5)} days left` : h > 1 ? `${h} hours left` : `${Math.max(1, Math.ceil(ms / 6e4))} min left`;
}
// Nothing here yet: Foo, a few words on why, and the one thing to do next. act = attributes for the button.
const blankHtml = ({ pic, title, text, label, act = '' }) => `${pic ? fooPic(pic) : ''}${title ? `<h3>${escapeHtml(title)}</h3>` : ''}<p>${escapeHtml(text)}</p>${label ? `<button type="button" class="btn btn-main" ${act}>${escapeHtml(label)}</button>` : ''}`;
// Shows such a note in place of the given parts of a page; null puts the page back.
function blankNote(area, note) {
  const els = [].concat(area).map(a => typeof a === 'string' ? document.getElementById(a) : a).filter(Boolean);
  if (!els.length) return;
  let box = els[0].previousElementSibling;
  if (!box?.classList.contains('blank-note')) box = null;
  els.forEach(el => el.classList.toggle('is-blank', !!note));
  if (!note) { box?.remove(); return; }
  if (!box) { box = document.createElement('div'); box.className = ['blank-note', ...[...els[0].classList].filter(c => c.includes('col-span'))].join(' '); els[0].before(box); }
  const html = blankHtml(note); if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }   // the same note again: Foo stays, instead of fading in anew
  if (note.label) box.querySelector('button').onclick = note.go;
}

// ---- Data health: says so on the page when Congress, insider or hedge fund data is behind ----
// Members are only ranked against each other once this many share their performance, so nobody is "top 10%" of three
// people. The same number is in member_rank_pct (20270213000000_arena_benchmarks.sql).
const MEMBERS_TO_RANK = 20;
const HEALTH_NAMES = { sec: 'Insider trades', house: 'House trades', senate: 'Senate trades', members: 'Members of Congress', arena: 'Hedge fund data', returns: 'Members’ returns', board: 'Leaderboard results', recap: 'Weekly recap', news: 'Market news' };
const HEALTH_TABS = new Set(['home', 'ci-insiders', 'ci-congress', 'hedge-funds', 'studio']);
const dataHealth = { data: null, at: 0, missing: false, studio: null }; // studio: draws the admin card, set once that page's file is loaded
// The check itself runs with every load, about every 20 minutes to a few hours. A day of silence means the job stopped.
const healthStopped = (d) => Boolean(d?.checked_at) && Date.now() - new Date(d.checked_at) > 26 * 3600e3;
async function loadDataHealth(force = false) {
  if (!supabaseClient || dataHealth.missing) return;
  if (!force && Date.now() - dataHealth.at < 5 * 60e3) return drawDataHealth();
  dataHealth.at = Date.now();
  const { data, error } = await supabaseClient.rpc('data_health').then(r => r, (err) => ({ error: err }));
  if (error) { dataHealth.missing = error.code === 'PGRST202'; dataHealth.at = 0; } else dataHealth.data = data;
  drawDataHealth();
}
function drawDataHealth() {
  const d = dataHealth.data, stopped = healthStopped(d);
  document.querySelectorAll('[data-health-note]').forEach(el => {
    const mine = el.dataset.healthNote.split(' '), late = mine.filter(s => stopped || (d?.problems || []).some(p => p.source === s && p.kind !== 'quiet'));
    const last = late.map(s => d.sources?.find(x => x.source === s)?.last_ok).filter(Boolean).sort()[0];
    el.classList.toggle('hidden', !late.length);
    el.textContent = late.length ? `${late.map((s, i) => i ? HEALTH_NAMES[s].replace(/^(Insider|Hedge)/, m => m.toLowerCase()) : HEALTH_NAMES[s]).join(' and ')} may be missing recent filings${last ? `. Last full update ${fmtShortDate(last)}` : ''}. We’re on it.` : '';
  });
  dataHealth.studio?.();
}
