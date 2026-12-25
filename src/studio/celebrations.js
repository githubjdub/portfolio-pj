// ---- Studio: celebrations. What's on, what's next and the year ahead, each with its dates, what members get and the Coins. ----
// They open and close by themselves (season_window in the database). All of it comes with admin_gifts, which gifts.js loads.
const CEL_ABOUT = {
  newyear: 'The last days of the old year and the first of the new one.', winter: 'The whole season, with the December holidays in it.', lunar: 'The new year in China, Korea, Vietnam and beyond. Members see a “Surprise gift” until it opens.',
  valentine: 'For the ones you love.', spring: 'The whole season, Easter included.', patrick: 'Ireland’s national day.', earth: 'A day for the planet, every April 22.',
  market: 'On May 17, 1792, 24 New York brokers signed the agreement the stock exchange grew out of.', summer: 'The whole season.', july: 'America’s birthday.', fall: 'The whole season.',
  moon: 'The Mid-Autumn Festival. Families share mooncakes under the full moon.', halloween: 'Costumes and candy.', diwali: 'The festival of lights, in India and beyond.', thanks: 'The fourth Thursday in November.'
};
const celDate = (iso, how = { month: 'short', day: 'numeric' }) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', how);
const celDays = (iso) => Math.round((Date.parse(`${iso}T12:00:00Z`) - Date.parse(`${TODAY_STR}T12:00:00Z`)) / 864e5);
const celTheDay = (s) => celDate(s.day, { weekday: 'long', month: 'short', day: 'numeric' });
const celName = (s) => escapeHtml(s.id === 'market' ? 'Wall Street’s birthday' : seasonName(s.id));   // on its own, not "the … gift"
const celMoves = (s) => s.day === null && !['winter', 'spring', 'summer', 'fall'].includes(s.id);   // a holiday that moves, in a year nobody has set yet
const celSpan = (s) => `${celDate(s.from)} to ${celDate(s.to)}`;
const celIn = (s) => { const n = celDays(s.from); return n === 1 ? 'tomorrow' : `in ${n} days`; };
const celLeft = (s) => { const n = celDays(s.to); return n < 1 ? 'last day' : n === 1 ? 'ends tomorrow' : `${n} days left`; };

// First and last day as '2027-02-07'. The database sends them; before its celebrations update there are only month and day.
function seasonDates(s) {
  if (s.from) return s;
  const y = Number(TODAY_STR.slice(0, 4)), over = s.starts > s.ends ? 1 : 0, iso = (Y, md) => `${Y}-${String(Math.floor(md / 100)).padStart(2, '0')}-${String(md % 100).padStart(2, '0')}`;
  const Y = [y - 1, y, y + 1].find(Y => iso(Y + over, s.ends) >= TODAY_STR); return { ...s, from: iso(Y, s.starts), to: iso(Y + over, s.ends) };
}
const studioYear = () => (studioGifts.data?.seasons || []).map(seasonDates).sort((a, b) => a.from.localeCompare(b.from));
const celNext = (list) => list.find(s => !s.open && s.enabled);

const celGift = (s) => [Number(s.coins) ? `${fmtCount(s.coins)} Coins` : '', s.items?.length ? `${Math.min(3, s.items.length)} things for their Foo` : ''].filter(Boolean).join(' and ') || 'Nothing yet';
const celThings = (s, n) => `<span class="cel-things">${(s.items || []).slice(0, n).map(i => `<img src="${giftPic(`item-${i.slot}-${i.item}`)}" alt="${escapeHtml(i.name)}" title="${escapeHtml(i.name)}" class="${i.slot === 'scene' ? 'is-scene' : ''}" width="56" height="56" loading="lazy" />`).join('')}${s.items?.length > n ? `<i>+${s.items.length - n}</i>` : ''}</span>`;
function celCard(s, label) {
  return `<article class="cel-card" data-theme="${giftBox(s.id)}"><img src="${giftPic(giftBox(s.id))}" alt="" width="112" height="112" class="cel-box" />
    <div class="min-w-0"><p class="cel-tag">${label}</p><h3>${celName(s)}</h3><p>${celSpan(s)}${s.day ? ` · ${celTheDay(s)}` : ''}</p><p>${celGift(s)}</p>
      <div class="cel-acts"><button type="button" data-g-preview="${s.id}">Preview</button>${s.open ? `<button type="button" data-cel-mail="${s.id}">Write the email</button>` : ''}</div></div>${celThings({ items: (s.items || []).slice(0, 3) }, 3)}</article>`;
}
function renderStudioCelebrations() {
  const el = document.getElementById('studio-celebrations'), at = el.contains(document.activeElement) ? document.activeElement : null; if (!accountPlan.isAdmin) return;
  if (!studioGifts.data) {
    if (!studioGifts.error) loadStudioGifts();
    el.innerHTML = `<div class="fx-card p-5 text-xs"><h2 class="sec-title">Celebrations</h2><p class="mt-2 fx-muted">${studioGifts.error || 'Loading…'}</p></div>`; return;
  }
  if (at?.matches('input:not([type="checkbox"])')) return;   // don't wipe a half-typed number
  const list = studioYear(), on = list.filter(s => s.open && s.enabled).reverse(), next = celNext(list), months = new Map();
  for (const s of list) { const m = s.from.slice(0, 7); months.set(m, [...(months.get(m) || []), s]); }
  const row = (s) => `<div class="sg-row cel-row"><img src="${giftPic(`${giftBox(s.id)}-s`)}" alt="" width="40" height="40" loading="lazy" />
    <span class="min-w-0"><b>${celName(s)}</b>${s.open && s.enabled ? '<span class="sg-on">On now</span>' : s === next ? `<span class="sg-on is-next">Next, ${celIn(s)}</span>` : ''}
      <span class="block cel-when">${celSpan(s)}${s.day ? ` · the day is ${celTheDay(s)}` : ''}</span><span class="block fx-muted">${CEL_ABOUT[s.id] || ''}${celMoves(s) ? ` The day moves each year. ${s.from.slice(0, 4)} isn’t set yet, so it opens for its usual dates.` : ''}${s.made ? ` ${fmtCount(s.opened)} of ${fmtCount(s.made)} gifts opened.` : ''}</span></span>
    ${celThings(s, 4)}
    <span class="sg-row-n"><label><input data-g-set="${s.id}" inputmode="numeric" maxlength="6" value="${Number(s.coins) || 0}" aria-label="Coins: ${celName(s)}" class="fx-input !w-20 font-mono text-right" />Coins</label></span>
    <input type="checkbox" role="switch" data-g-on="${s.id}" ${s.enabled ? 'checked' : ''} aria-label="Hand out: ${celName(s)}" class="fx-switch" />
    <button type="button" data-g-preview="${s.id}" class="fx-link">Preview</button></div>`;
  el.innerHTML = `<div><h2 class="sec-title">Celebrations</h2><p class="fx-muted text-xs mt-0.5">Each one opens and closes by itself. Members get its gift by logging in at least once while it’s on. It then waits until they open it, and what’s inside is theirs to wear all year.${window.folioMonth.ahead() ? ' Before that, members see a countdown on their Overview.' : ''}</p></div>
    <div class="cel-top">${on.map(s => celCard(s, `On now · ${celLeft(s)}`)).join('')}${next ? celCard(next, `Up next · ${celIn(next)}`) : ''}</div>
    <div class="fx-card p-5 text-xs"><h2 class="sec-title">The next 12 months</h2><p class="fx-muted mt-0.5">Change the Coins, or switch one off. It applies to gifts that haven’t been handed out yet.</p>
      ${[...months].map(([m, some]) => `<section class="cel-month"><h3>${celDate(`${m}-01`, { month: 'long', year: 'numeric' })}</h3><div>${some.map(row).join('')}</div></section>`).join('')}
      ${list.some(s => studioGifts.data.seasons.find(x => x.id === s.id).from) ? '' : `<p class="fx-muted mt-3">The rest of the year is on its way. ${STUDIO_LATER}</p>`}</div>`;
  if (at?.dataset.gOn) el.querySelector(`[data-g-on="${at.dataset.gOn}"]`)?.focus();   // the switch just pressed was drawn again
}
// One line on Studio's front page.
function renderStudioNext() {
  const el = document.getElementById('studio-next'); if (!studioGifts.data && !studioGifts.error) loadStudioGifts();
  const list = studioYear(), on = list.filter(s => s.open && s.enabled).at(-1), next = celNext(list), s = on || next; el.classList.toggle('hidden', !s); if (!s) return;
  const html = `<div class="st-note"><span class="cel-line"><img src="${giftPic(`${giftBox((next || on).id)}-s`)}" alt="" width="32" height="32" /><span>${on ? `<b>On now: ${celName(on)}</b>, until ${celDate(on.to)}. ` : ''}${next ? `<b>Up next: ${celName(next)}</b>, ${celIn(next)}.` : ''}</span></span><button type="button" data-studio-area="celebrations" class="fx-link">See the whole year</button></div>`;
  if (el.innerHTML !== html) el.innerHTML = html;
}
(() => {
  const el = document.getElementById('studio-celebrations');
  el.addEventListener('change', (e) => { if (e.target.matches('[data-g-set], [data-g-on]')) saveAutoGift(e.target); });
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[data-g-set]')) e.target.blur(); });
  el.addEventListener('click', (e) => {
    const d = e.target.closest('button')?.dataset; if (!d) return;
    if (d.gPreview) previewGift(d.gPreview); else if (d.celMail) { openStudioArea('emails'); startMail(d.celMail); window.scrollTo(0, 0); }
  });
})();
