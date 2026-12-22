// ---- Grand Opening: the Founding 2026 badge and the launch offer (banner, first page, sign-up window) ----
// The database decides who gets it (founding_grant); it arrives as a gift (17c-gifts.js). Nothing here shows until the database says the offer is open.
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
  const HIDE = 'folio_opening_bar', $ = (id) => document.getElementById(id), and = (l) => l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0];
  let offer = null, asked = false, known = false, tick = null;
  const open = () => Boolean(offer?.open) && Date.now() < offer.ends;
  // Everything a new member finds: the Grand Opening gift, and the season's gift if one is on.
  const coins = () => offer.coins + (offer.season?.coins || 0), things = () => offer.season?.items || 0;
  const wrapped = () => ['launch', ...(offer.season ? [giftBox(offer.season.id)] : [])];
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
    offer = { open: data.open === true, ends, coins: Number(data.coins) || 0, season: data.season?.id ? { id: String(data.season.id), coins: Number(data.season.coins) || 0, items: Number(data.season.items) || 0 } : null };
    paint();
    if (open()) tick = setInterval(paint, 60e3);
  }
  function paint() {
    if (!open() && tick) { clearInterval(tick); tick = null; }
    paintBar(); paintFirst(); paintSignup();
  }
  function paintBar() {
    const el = $('founding-bar'); if (!el) return;
    let hidden = false; try { hidden = localStorage.getItem(HIDE) === '1'; } catch { /* private window */ }
    const show = known && !accountPlan.user && open() && !hidden;
    el.classList.toggle('hidden', !show);
    if (!show) { el.innerHTML = ''; return; }
    if (el.firstChild) { el.querySelector('[data-f26-left]').textContent = left(); return; }
    const c = coins() ? `${fmtCount(coins())} Coins` : '';
    el.innerHTML = `<div class="f26-bar-in">
      <button type="button" data-f26-join class="f26-bar-go"><span class="f26-boxes">${wrapped().map(t => `<img src="${giftPic(`${t}-s`)}" alt="" width="34" height="34" />`).join('')}</span>
        <span class="min-w-0"><b>Grand Opening.</b> <span class="md:hidden">${and([c, 'a badge'].filter(Boolean))} until ${lastDay()}.</span><span class="hidden md:inline">Join by ${lastDay()} for ${and([c, 'the Founding 2026 badge', things() ? `${things()} ${seasonName(offer.season.id).toLowerCase().replace('lunar new year', 'Lunar New Year')} items for your Foo` : ''].filter(Boolean))}.</span></span>
        <span class="f26-pill hidden sm:inline-flex" data-f26-left>${left()}</span><span class="f26-cta">Join free</span></button>
      <button type="button" data-f26-hide aria-label="Hide this offer" class="f26-x"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg></button></div>`;
  }
  // A wrapped gift next to Foo on the first page.
  function paintFirst() {
    const el = $('wl-gift'), show = known && !accountPlan.user && open(); el.classList.toggle('hidden', !show);
    if (show && !el.firstChild) el.innerHTML = `<img src="${giftPic('launch')}" alt="" width="640" height="640" /><span>Open your gift</span>`;
  }
  function paintSignup() {
    const el = $('auth-founding'); if (!el) return;
    const show = open() && authModalMode === 'signup';
    el.classList.toggle('hidden', !show);
    if (!show) { el.innerHTML = ''; return; }
    if (el.firstChild) return;
    const s = offer.season, row = (theme, title, list) => `<li><img src="${giftPic(`${theme}-s`)}" alt="" width="44" height="44" /><span><b>${title}</b>${and(list)}</span></li>`;
    el.innerHTML = `<div class="f26-offer"><p class="text-[13px] font-semibold text-white">${s ? 'Two gifts are' : 'A gift is'} waiting for you</p>
      <ul>${row('launch', 'Grand Opening gift', [offer.coins ? `${fmtCount(offer.coins)} Coins` : '', 'the Founding 2026 badge'].filter(Boolean))}${s ? row(giftBox(s.id), `${seasonName(s.id)} gift`, [s.coins ? `${fmtCount(s.coins)} Coins` : '', s.items ? `${s.items} things for your Foo` : ''].filter(Boolean)) : ''}</ul>
      <p class="text-[11px] leading-snug text-slate-300">Open ${s ? 'them' : 'it'} as soon as you confirm your email. The Grand Opening gift ends ${lastDay()}, 11:59 PM PT.</p></div>`;
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest?.('[data-f26-join]')) window.openAuthModal('signup');
    else if (e.target.closest?.('[data-f26-hide]')) { try { localStorage.setItem(HIDE, '1'); } catch { /* private window */ } $('founding-bar').classList.add('hidden'); }
  });
  return {
    auth(user) { known = true; paint(); if (!user) load(); },
    mode: () => { load(); paintSignup(); },
    async load() { const had = offer; await load(); if (offer !== had && state.activeTab === 'coins-guide') updateAll(); },
    offer: () => offer, lastDay,
    signupNote: () => open() ? ` ${offer.season ? 'Two gifts' : 'A gift'} will be waiting for you.` : '',
    open
  };
})();
