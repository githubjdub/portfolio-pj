// ---- Founding 2026: the badge, the launch offer (banner, sign-up window) and the welcome ----
// The database decides who gets it (founding_grant). Nothing here shows until it says the offer is open.
const FOUNDING = 'founding_xxvi';
// Layers, back to front: gold rim, spinning foil, dark glass, engraving, moving glint, glare that follows the pointer.
// Small sizes drop the fine engraving so the badge stays readable.
let foundingSeq = 0;
function foundingArt({ size = 56, locked = false, hero = false } = {}) {
  const n = ++foundingSeq, big = hero || size >= 96, TAU = Math.PI * 2;
  const pt = (r, a) => `${(50 + r * Math.cos(a)).toFixed(2)} ${(50 + r * Math.sin(a)).toFixed(2)}`;
  const rim = Array.from({ length: 26 }, (_, i) => { // 26 scallops
    const a = i / 26 * TAU - Math.PI / 2, b = a + TAU / 26, m = (a + b) / 2;
    return `${i ? '' : `M${pt(46.6, a)}`}Q${pt(52, m)} ${pt(46.6, b)}`;
  }).join('') + 'Z';
  const guilloche = big ? Array.from({ length: 13 }, (_, i) => `<ellipse cx="50" cy="50" rx="31" ry="11" transform="rotate(${(i * 180 / 13).toFixed(1)} 50 50)"/>`).join('') : '';
  const spark = (x, y, r, d) => `<path class="f26-spark" style="--d:${d}s;transform-origin:${x}px ${y}px" d="M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z"/>`;
  return `<span class="bdg-art f26${big ? ' is-big' : ''}${hero ? ' is-hero' : ''}${locked ? ' bdg-locked' : ''}" style="--s:${size}px" role="img" aria-label="Founding 2026${locked ? ' (not earned yet)' : ''}"><span class="f26-in" aria-hidden="true">
    <svg viewBox="0 0 100 100"><defs><linearGradient id="fr${n}" x1=".1" y1="0" x2=".9" y2="1"><stop offset="0" stop-color="#fff6d6"/><stop offset=".22" stop-color="#e9b949"/><stop offset=".45" stop-color="#8a5a12"/><stop offset=".6" stop-color="#ffe9a8"/><stop offset=".8" stop-color="#c98a1e"/><stop offset="1" stop-color="#6b430b"/></linearGradient></defs>
      <path d="${rim}" fill="url(#fr${n})" stroke="#5a3808" stroke-width="${big ? .6 : 1.2}"/><circle cx="50" cy="50" r="43.6" fill="none" stroke="#fff3c4" stroke-opacity=".75" stroke-width=".8"/></svg>
    <i class="f26-foil"></i><i class="f26-core"></i>
    <svg viewBox="0 0 100 100"><defs><linearGradient id="fg${n}" x1="0" y1="0" x2=".35" y2="1"><stop offset="0" stop-color="#fffbe8"/><stop offset=".45" stop-color="#ffd76a"/><stop offset=".55" stop-color="#d9962a"/><stop offset="1" stop-color="#ffeeb5"/></linearGradient><path id="ft${n}" d="M50 50m-37.2 0a37.2 37.2 0 1 1 74.4 0a37.2 37.2 0 1 1 -74.4 0"/></defs>
      ${big ? `<g fill="none" stroke="#ffe3a0" stroke-opacity=".2" stroke-width=".35">${guilloche}</g>
      <text font-family="Inter,system-ui,sans-serif" font-size="5.1" font-weight="800" fill="#1c1406"><textPath href="#ft${n}" textLength="230">FOUNDING MEMBER ✦ FOLIO ✦ FOUNDING MEMBER ✦ MMXXVI ✦ </textPath></text>
      <circle cx="50" cy="50" r="33.6" fill="none" stroke="url(#fg${n})" stroke-width=".9"/>` : ''}
      <g font-family="Inter,system-ui,sans-serif" font-weight="900" text-anchor="middle" fill="url(#fg${n})">${big
        ? `<text x="50" y="35.5" font-size="5" letter-spacing="1.6">EST.</text><text x="49.4" y="58.5" font-size="22.5" letter-spacing="-1.2">2026</text><path d="M34 65h11M55 65h11" stroke="url(#fg${n})" stroke-width=".9" fill="none"/><path d="M50 62.2l.9 1.9 2 .3-1.5 1.4.4 2-1.8-1-1.8 1 .4-2-1.5-1.4 2-.3z"/><text x="50" y="74" font-size="4.4" letter-spacing="1.5">MEMBER</text>`
        : '<text x="48.8" y="63.6" font-size="39" letter-spacing="-2.6">26</text>'}</g>
      <g fill="#fff">${big ? spark(24, 25, 5, 0) + spark(78, 31, 3.4, 1.1) + spark(71, 78, 4.4, 2.1) + spark(27, 73, 2.8, 2.9) : spark(77, 24, 9, 0) + spark(22, 74, 6, 1.7)}</g></svg>
    <i class="f26-glint"></i>${hero ? '<i class="f26-glare"></i>' : ''}</span></span>`;
}

window.folioFounding = (() => {
  const HIDE = 'folio_founding_bar', $ = (id) => document.getElementById(id);
  const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let offer = null, asked = false, known = false, welcomed = null, tick = null;
  const open = () => Boolean(offer?.open) && Date.now() < offer.ends;
  const gift = () => offer.coins > 0 ? `${fmtCount(offer.coins)} Coins` : '';
  const lastDay = (o = { month: 'short', day: 'numeric' }) => new Date(offer.ends - 1000).toLocaleString('en-US', { ...o, timeZone: 'America/Los_Angeles' });
  function left() {
    const ms = offer.ends - Date.now(), h = Math.ceil(ms / 36e5);
    return h > 48 ? `${Math.floor(ms / 864e5)} days left` : h > 1 ? `${h} hours left` : `${Math.max(1, Math.ceil(ms / 6e4))} min left`;
  }
  async function load() {
    if (asked || !supabaseClient) return; asked = true;
    const { data, error } = await supabaseClient.rpc('founding_offer');
    const ends = Date.parse(data?.ends);
    if (error || !Number.isFinite(ends)) return; // the database update hasn't run yet: no offer, no banner
    offer = { open: data.open === true, ends, coins: Number(data.coins) || 0 };
    paint();
    if (open()) tick = setInterval(paint, 60e3);
  }
  function paint() {
    if (!open() && tick) { clearInterval(tick); tick = null; }
    paintBar(); paintSignup();
  }
  function paintBar() {
    const el = $('founding-bar'); if (!el) return;
    let hidden = false; try { hidden = localStorage.getItem(HIDE) === '1'; } catch { /* private window */ }
    const show = known && !accountPlan.user && open() && !hidden;
    el.classList.toggle('hidden', !show);
    if (!show) { el.innerHTML = ''; return; }
    if (el.firstChild) { el.querySelector('[data-f26-left]').textContent = left(); return; }
    el.innerHTML = `<div class="f26-bar-in">
      <button type="button" data-f26-join class="f26-bar-go">${foundingArt({ size: 30 })}
        <span class="min-w-0"><b>Founding 2026.</b> Join by ${lastDay()} for ${gift() ? `${gift()} and ` : ''}the founding badge<span class="hidden md:inline">. Only 2026 members will ever have it</span>.</span>
        <span class="f26-pill hidden sm:inline-flex" data-f26-left>${left()}</span><span class="f26-cta">Join free</span></button>
      <button type="button" data-f26-hide aria-label="Hide this offer" class="f26-x"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg></button></div>`;
  }
  function paintSignup() {
    const el = $('auth-founding'); if (!el) return;
    const show = open() && authModalMode === 'signup';
    el.classList.toggle('hidden', !show);
    if (!show) { el.innerHTML = ''; return; }
    if (el.firstChild) return;
    el.innerHTML = `<div class="f26-offer">${foundingArt({ size: 58 })}<div class="min-w-0"><p class="text-[13px] font-semibold text-white">${gift() ? `${gift()} + the ` : 'The '}Founding 2026 badge</p>
      <p class="mt-0.5 text-[11px] leading-snug text-slate-300">Yours once you confirm your email. The badge is only for people who join in 2026.</p>
      <p class="mt-1 text-[11px] font-semibold text-amber-200">Ends ${lastDay()}, 11:59 PM PT</p></div></div>`;
  }
  // The badge leans toward the pointer and catches the light.
  function tilt(el) {
    const b = el.querySelector('.f26'); if (!b || reduce()) return;
    el.addEventListener('pointermove', (e) => {
      const r = b.getBoundingClientRect(), x = Math.max(-1, Math.min(1, (e.clientX - r.left - r.width / 2) / r.width)), y = Math.max(-1, Math.min(1, (e.clientY - r.top - r.height / 2) / r.height));
      b.classList.add('is-held'); b.style.setProperty('--rx', `${(-y * 24).toFixed(1)}deg`); b.style.setProperty('--ry', `${(x * 28).toFixed(1)}deg`); b.style.setProperty('--gx', `${(50 + x * 45).toFixed(0)}%`); b.style.setProperty('--gy', `${(50 + y * 45).toFixed(0)}%`);
    });
    el.addEventListener('pointerleave', () => { b.classList.remove('is-held'); ['--rx', '--ry', '--gx', '--gy'].forEach(k => b.style.removeProperty(k)); });
  }
  function celebrate(coins) {
    const d = document.createElement('dialog'); d.className = 'av-dialog f26-dialog'; d.setAttribute('aria-labelledby', 'f26-title');
    const rays = reduce() ? '' : `<span class="f26-burst" aria-hidden="true">${Array.from({ length: 26 }, (_, i) => `<i style="--a:${(i * 360 / 26).toFixed(1)}deg;--l:${[150, 190, 170][i % 3]}px;--w:${(i % 4) * 40}ms"></i>`).join('')}</span>`;
    d.innerHTML = `<div class="f26-stage">${rays}${foundingArt({ size: 208, hero: true })}</div>
      <div class="px-6 pb-6 text-center"><h2 id="f26-title" class="text-xl font-bold text-white">You’re a founding member</h2>
        <p class="mt-2 text-sm leading-relaxed text-slate-300 max-w-sm mx-auto">You joined Folio in 2026, right at the start. This badge is on your profile for good, and nobody can earn it after ${lastDay({ month: 'long', day: 'numeric' })}.</p>
        ${coins > 0 ? `<p class="f26-coins">${coinIcon('w-4 h-4')}<span><b class="font-mono">+${fmtCount(coins)}</b> Coins, and they never expire</span></p>` : ''}
        <div class="mt-5 flex flex-wrap justify-center gap-2"><button type="button" data-f26-go="badge" class="px-4 py-2.5 rounded-xl text-xs font-semibold bg-white text-slate-900 hover:bg-slate-200">See my badge</button>
          <button type="button" data-f26-go="foo" class="px-4 py-2.5 rounded-xl text-xs font-semibold border border-white/20 text-white hover:bg-white/10">Dress up my Foo</button></div>
        <button type="button" data-f26-go="" class="mt-3 text-[11px] font-medium text-slate-400 hover:text-white">Maybe later</button></div>`;
    d.addEventListener('click', (e) => {
      const go = e.target.closest('[data-f26-go]')?.dataset.f26Go;
      if (go === undefined && e.target !== d) return;
      d.close();
      if (go === 'badge') window.openProfileCard('profile-badges-card'); else if (go === 'foo') window.switchTab('avatar');
    });
    d.addEventListener('close', () => d.remove());
    document.body.append(d); d.showModal(); tilt(d); d.querySelector('[data-f26-go="badge"]').focus({ preventScroll: true });
  }
  const busy = () => document.querySelector('dialog[open]') || [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].some(x => x.getClientRects().length);
  // Once per member, whichever device they sign in on first: the database remembers.
  async function welcome(uid) {
    if (welcomed === uid || !supabaseClient) return; welcomed = uid;
    await load();
    if (!offer) return;
    const { data, error } = await supabaseClient.rpc('founding_welcome');
    if (error || !data || accountPlan.user?.id !== uid) return;
    refreshBadges({ announce: false }); refreshCoins(true);
    const show = () => { if (accountPlan.user?.id !== uid) return; if (busy() || document.hidden) setTimeout(show, 1200); else celebrate(Number(data.coins) || 0); };
    setTimeout(show, 900);
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest?.('[data-f26-join]')) window.openAuthModal('signup');
    else if (e.target.closest?.('[data-f26-hide]')) { try { localStorage.setItem(HIDE, '1'); } catch { /* private window */ } $('founding-bar').classList.add('hidden'); }
  });
  return {
    auth(user) { known = true; paint(); if (user?.id) welcome(user.id); else { welcomed = null; load(); } },
    mode: () => { load(); paintSignup(); },
    signupNote: () => open() ? ` Your Founding 2026 badge${gift() ? ` and ${gift()}` : ''} will be waiting.` : '',
    open, celebrate
  };
})();
