// ---- What a new member finds: the Grand Opening gift with its Founding 2026 badge, and the season's gift (banner, first page, sign-up window) ----
// The database decides who gets them (founding_grant, season_grant); they arrive as gifts (17c-gifts.js). Nothing here shows until the database says one is on.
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
  const $ = (id) => document.getElementById(id), and = (l) => l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0];
  let offer = null, asked = null, known = false, tick = null;
  const open = () => Boolean(offer?.open) && Date.now() < offer.ends;   // the Grand Opening
  const seasons = () => (offer?.seasons || []).filter(s => Date.now() < s.ends);   // some overlap, like winter and Lunar New Year: the holiday whose day is closest comes first
  const theme = () => open() ? 'launch' : giftBox(seasons()[0]?.id || '');
  const waiting = () => (open() ? 1 : 0) + seasons().length;
  const coins = () => (open() ? offer.coins : 0) + seasons().reduce((n, s) => n + s.coins, 0), things = () => seasons().reduce((n, s) => n + s.items, 0);
  const wrapped = () => [...(open() ? ['launch'] : []), ...seasons().map(s => giftBox(s.id))];
  const gifts = () => ['', 'A gift is', 'Two gifts are', 'Three gifts are'][waiting()] || 'Gifts are';
  const day = (ends, timeZone) => new Date(ends - 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', timeZone });
  const lastDay = () => day(offer.ends, 'America/Los_Angeles'), seasonEnds = (s) => Number.isFinite(s.ends) ? day(s.ends, 'America/New_York') : '';
  const inside = (s) => and([s.coins ? `${fmtCount(s.coins)} Coins` : '', s.items ? `${s.items} things for your Foo` : ''].filter(Boolean)) || 'it';
  const forFoo = () => things() ? `${things()} ${seasons().length === 1 ? `${seasonCalled(seasons()[0].id)} ` : ''}items for your Foo` : '';
  // Hiding the Grand Opening doesn't hide the next season's gift.
  const hideKey = () => open() ? ['folio_opening_bar', '1'] : ['folio_gift_bar', seasons().map(s => s.id + (Number.isFinite(s.ends) ? new Date(s.ends).getFullYear() : '')).join()];
  const load = () => asked ||= supabaseClient ? ask() : null;
  async function ask() {
    const { data, error } = await supabaseClient.rpc('founding_offer').then(r => r, (e) => ({ error: e }));
    const ends = Date.parse(data?.ends);
    if (error || !Number.isFinite(ends)) return; // the database update hasn't run yet: no offer, no banner
    offer = { open: data.open === true, ends, coins: Number(data.coins) || 0, board: data.board || null, checkin: Number(data.checkin) || 0, friend: data.friend || null,
      seasons: (data.seasons || [data.season]).filter(s => s?.id).map(s => ({ id: String(s.id), coins: Number(s.coins) || 0, items: Number(s.items) || 0, ends: Date.parse(s.ends) || Infinity })) };
    paint();
    if (waiting()) tick = setInterval(paint, 60e3);
    window.folioFriends.paint();   // an invited visitor is told what a friend's invite is worth
  }
  function paint() {
    if (!waiting() && tick) { clearInterval(tick); tick = null; }
    paintBar(); paintFirst(); paintSignup();
  }
  // Draws only when what's on has changed, so the page stays still. kind: which of its versions is showing.
  function draw(el, show, html, kind = '') {
    const now = show ? `${kind}|${wrapped().join()}|${JSON.stringify(offer?.board)}` : '';
    el.classList.toggle('hidden', !show); el.dataset.theme = theme();
    if (el.dataset.now !== now) { el.innerHTML = show ? html() : ''; el.dataset.now = now; }
  }
  function paintBar() {
    const el = $('founding-bar'); if (!el) return;
    let hidden = false; try { const [k, v] = hideKey(); hidden = localStorage.getItem(k) === v; } catch { /* private window */ }
    draw(el, known && !accountPlan.user && waiting() > 0 && !hidden, () => {
      const c = coins() ? `${fmtCount(coins())} Coins` : '', [s, ...more] = seasons(), by = s && seasonEnds(s) ? ` by ${seasonEnds(s)}` : '';
      const text = open() ? `<b>Grand Opening.</b> <span class="md:hidden">${and([c, 'a badge'].filter(Boolean))} until ${lastDay()}.</span><span class="hidden md:inline">Join by ${lastDay()} for ${and([c, 'the Founding 2026 badge', forFoo()].filter(Boolean))}.</span>`
        : `<b>${SEASON_NAMES[s.id]?.[1] || `${seasonName(s.id)} gift`}.</b> <span class="md:hidden">Claim your gift${by}.</span><span class="hidden md:inline">Log in or join free${by} to claim ${inside(s)}.</span>${more.length ? `<span class="hidden xl:inline"> The ${and(more.map(x => seasonCalled(x.id)))} ${more.length === 1 ? 'gift is' : 'gifts are'} here too.</span>` : ''}`;
      return `<div class="f26-bar-in">
      <button type="button" data-f26-join class="f26-bar-go"><span class="f26-boxes">${wrapped().map(t => `<img src="${giftPic(`${t}-s`)}" alt="" width="34" height="34" />`).join('')}</span>
        <span class="min-w-0">${text}</span>${open() ? '<span class="f26-pill hidden sm:inline-flex" data-f26-left></span>' : ''}<span class="f26-cta">${open() ? 'Join free' : 'Claim yours'}</span></button>
      <button type="button" data-f26-hide aria-label="Hide this offer" class="f26-x"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg></button></div>`;
    });
    const clock = el.querySelector('[data-f26-left]'); if (clock) clock.textContent = timeLeft(offer.ends);
  }
  // A wrapped gift next to Foo on the first page.
  function paintFirst() {
    draw($('wl-gift'), known && !accountPlan.user && waiting() > 0, () => `<img src="${giftPic(wrapped()[0])}" alt="" width="640" height="640" /><span>Open your gift</span>`);
    draw($('wl-prize'), Boolean(offer?.board), () => `<img src="${giftPic('board-s')}" alt="" width="44" height="44" /><span><b>${fmtCount(offer.board.coins)} Coins every month</b><small>${capital(boardPart(offer.board.share))} gets them.</small></span>`);
  }
  function paintSignup() {
    const el = $('auth-founding'); if (!el) return;
    if (authModalMode === 'login') {   // a gift is there for everyone who logs in while it's on, so whoever comes back hears about it too
      const list = [...(open() ? [['launch', 'Grand Opening gift', lastDay()]] : []), ...seasons().slice(0, 1).map(s => [giftBox(s.id), `${seasonName(s.id)} gift`, seasonEnds(s)])];
      if (list.length) return draw(el, true, () => `<div class="f26-offer"><ul class="!my-0">${list.map(([pic, name, by]) => `<li><img src="${giftPic(`${pic}-s`)}" alt="" width="44" height="44" /><span><b>${name}</b>Not claimed yet? Log in${by ? ` by ${by}` : ''} and it’s yours to keep.</span></li>`).join('')}</ul></div>`, 'login');
    }
    const friend = window.folioFriends.invited();
    draw(el, (waiting() > 0 || Boolean(offer?.board) || friend) && authModalMode === 'signup', () => {
      const list = seasons(), it = waiting() > 1 ? 'them' : 'it', row = (theme, title, parts) => `<li><img src="${giftPic(`${theme}-s`)}" alt="" width="44" height="44" /><span><b>${title}</b>${and(parts.filter(Boolean))}</span></li>`;
      const ends = open() ? ` The Grand Opening gift ends ${lastDay()}, 11:59 PM PT.` : list.length === 1 && seasonEnds(list[0]) ? ` It’s here until ${seasonEnds(list[0])}.` : '';
      const b = offer?.board, monthly = b ? `${capital(boardPart(b.share))} gets ${fmtCount(b.coins)} Coins every month.` : '';
      const bring = friend ? row('friend', 'Your friend’s invite', [`${capital(window.folioFriends.gets())} for both of you, once you add your first stock.`]) : '';
      if (!waiting()) return `<div class="f26-offer"><ul class="!my-0">${bring}${b ? row('board', 'Play for Coins', [monthly]) : ''}</ul></div>`;
      return `<div class="f26-offer"><p class="text-[13px] font-semibold text-white">${gifts()} waiting for you</p>
      <ul>${open() ? row('launch', 'Grand Opening gift', [offer.coins ? `${fmtCount(offer.coins)} Coins` : '', 'the Founding 2026 badge']) : ''}${list.map(s => row(giftBox(s.id), `${seasonName(s.id)} gift`, [inside(s)])).join('')}${bring}</ul>
      <p class="text-[11px] leading-snug text-slate-300">Open ${it} as soon as you confirm your email.${ends}${monthly && !friend ? ` On top of that, ${monthly[0].toLowerCase()}${monthly.slice(1)}` : ''}</p></div>`;
    }, friend ? `friend ${window.folioFriends.coins()}` : '');
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest?.('[data-f26-join]')) window.openAuthModal(!open() && window.folioGifts.known() ? 'login' : 'signup');
    else if (e.target.closest?.('[data-f26-hide]')) { try { localStorage.setItem(...hideKey()); } catch { /* private window */ } $('founding-bar').classList.add('hidden'); }
  });
  return {
    auth(user) { known = true; paint(); if (!user) load(); },
    mode: () => { load(); paintSignup(); },
    async load() { const had = offer; await load(); if (offer !== had && state.activeTab === 'coins-guide') updateAll(); },
    launchCoins: () => offer?.coins || 0, board: () => offer?.board || null, checkin: () => offer?.checkin || 0, friend: () => offer?.friend || null, open, lastDay, seasons, seasonEnds, coins, gifts,
    signupNote: () => waiting() ? ` ${gifts().replace(/ (is|are)$/, '')} will be waiting for you.` : ''
  };
})();
