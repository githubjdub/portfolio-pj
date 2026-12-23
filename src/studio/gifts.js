// ---- Studio: gifts. Give Coins to members with a note, and look after the Grand Opening and season gifts. ----
// Each member gets a wrapped gift the next time they open Folio, and the Coins are theirs once they accept it (admin_give_coins).
const newGiftKey = () => crypto.randomUUID?.() || [...crypto.getRandomValues(new Uint8Array(16))].map((n, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + (i === 6 ? n & 15 | 64 : i === 8 ? n & 63 | 128 : n).toString(16).padStart(2, '0')).join('');
const studioGifts = { data: null, error: '', loading: false, picked: [], hits: null, ask: 0, key: newGiftKey(), busy: false, all: false };
const giftWho = (u) => u.username ? `@${u.username}` : u.email || u.display_name || 'Member';
const giftPart = (sel) => document.querySelector(`#studio-gifts [data-g="${sel}"]`);
const giftCoins = () => { const n = Number((giftPart('coins')?.value || '').replace(/,/g, '')); return Number.isInteger(n) && n >= 1 && n <= 10000 ? n : 0; };
const giftDay = (mmdd) => new Date(2024, Math.floor(mmdd / 100) - 1, mmdd % 100).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

async function loadStudioGifts() {
  if (studioGifts.loading) return; studioGifts.loading = true;
  const { data, error } = await supabaseClient.rpc('admin_gifts').then(r => r, (e) => ({ error: e }));
  studioGifts.error = !error ? '' : error.code === 'PGRST202' ? 'Run the latest database setup to give Coins.' : 'Couldn’t load gifts. Refresh to try again.';
  if (!error) { studioGifts.data = data; studioGifts.data.steps = (await supabaseClient.rpc('admin_first_steps').then(r => r, () => ({}))).data || []; }
  studioGifts.loading = false; renderStudioGifts();
}
function renderStudioGifts() {
  const el = document.getElementById('studio-gifts'); el.classList.toggle('hidden', !accountPlan.isAdmin);
  if (!accountPlan.isAdmin) return;
  if (!studioGifts.data) {
    if (!studioGifts.error) loadStudioGifts();
    el.innerHTML = `<div class="fx-card p-5 text-xs"><h2 class="sec-title">Give Coins</h2><p class="mt-2 fx-muted">${studioGifts.error || 'Loading…'}</p></div>`; return;
  }
  if (!giftPart('send')) el.innerHTML = `<div class="fx-card p-5 text-xs">
    <div class="sg-grid">
      <form class="min-w-0" novalidate autocomplete="off">
        <h2 class="sec-title inline-flex items-center gap-1.5">${coinIcon('w-4 h-4')}Give Coins</h2>
        <p class="fx-muted mt-0.5">They get a gift to open the next time they visit, with your note inside.</p>
        <label class="sg-label" for="sg-q">To</label>
        <div class="sg-to"><span data-g="picked" class="contents"></span><input id="sg-q" data-g="q" type="text" placeholder="Search by @username, email or name" autocapitalize="none" spellcheck="false" /></div>
        <div data-g="hits" class="sg-hits"></div>
        <label class="sg-label" for="sg-coins">Coins each</label>
        <div class="flex flex-wrap items-center gap-2">${[100, 300, 500, 1000].map(n => `<button type="button" data-g-n="${n}" class="fx-chip sg-n">${fmtCount(n)}</button>`).join('')}<input id="sg-coins" data-g="coins" inputmode="numeric" maxlength="6" value="500" class="fx-input !w-24 font-mono text-right" /></div>
        <label class="sg-label" for="sg-note">Note <span class="font-normal">(optional)</span><span data-g="left" class="float-right font-normal"></span></label>
        <textarea id="sg-note" data-g="note" rows="3" maxlength="200" placeholder="Thanks for trying Folio early! Have a look around and tell me what feels confusing." class="fx-input resize-none"></textarea>
        <div class="mt-3 flex flex-wrap items-center gap-2"><button type="submit" data-g="send" class="btn btn-main"></button><button type="button" data-g-preview="team" class="btn">Preview</button></div>
        <p data-g="msg" role="status" class="mt-2"></p>
      </form>
      <div class="min-w-0"><h3 class="sec-title">Sent</h3><div data-g="sent"></div></div>
    </div>
    <div class="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800"><h3 class="sec-title">Gifts everyone gets</h3><p class="fx-muted mt-0.5">One per member. A change applies to gifts that haven’t been handed out yet.</p><div data-g="auto" class="sg-auto"></div></div>
  </div>`;
  paintGiftForm(); paintGiftSent(); paintGiftAuto();
}
function paintGiftForm() {
  const S = studioGifts, n = giftCoins(), to = S.picked.length, left = giftPart('note').value.length;
  giftPart('picked').innerHTML = S.picked.map(u => `<span class="sg-pill">${escapeHtml(giftWho(u))}<button type="button" data-g-drop="${escapeHtml(u.id)}" aria-label="Remove ${escapeHtml(giftWho(u))}">×</button></span>`).join('');
  giftPart('q').placeholder = to ? 'Add another' : 'Search by @username, email or name';
  giftPart('left').textContent = left ? `${left} of 200` : '';
  document.querySelectorAll('#studio-gifts [data-g-n]').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.gN) === n)));
  const b = giftPart('send'); b.disabled = S.busy || !to || !n;
  b.textContent = S.busy ? 'Sending…' : !n ? 'Pick 1 to 10,000 Coins' : `Send ${fmtCount(n)} Coin${n === 1 ? '' : 's'}${to > 1 ? ` to each of ${to} members` : to ? ` to ${giftWho(S.picked[0])}` : ''}`;
}
function paintGiftHits() {
  const S = studioGifts, el = giftPart('hits'); if (!el) return;
  const list = Array.isArray(S.hits) ? S.hits.filter(u => !S.picked.some(p => p.id === u.id)).slice(0, 6) : [];
  el.innerHTML = S.hits === null ? '' : typeof S.hits === 'string' ? `<p class="fx-muted px-3 py-2">${escapeHtml(S.hits)}</p>`
    : list.map(u => `<button type="button" data-g-add="${escapeHtml(u.id)}"><b>${escapeHtml(giftWho(u))}</b><span class="fx-muted truncate">${escapeHtml([u.display_name, u.username ? u.email : ''].filter(Boolean).join(' · '))}</span></button>`).join('')
      || '<p class="fx-muted px-3 py-2">No other accounts match. Someone new needs to sign up first.</p>';
}
let giftFind = 0;
function findGiftMember(q) {
  clearTimeout(giftFind); const S = studioGifts, ask = ++S.ask; q = q.trim().replace(/^@/, '');
  if (!q) { S.hits = null; return paintGiftHits(); }
  giftFind = setTimeout(async () => {
    let hits; try { hits = (await adminCall('list', { q, page: 0 })).users || []; } catch (err) { hits = err.message; }
    if (ask === S.ask) { S.hits = hits; paintGiftHits(); }
  }, 250);
}
function pickGiftMember(u, jump = false) {
  const S = studioGifts; if (!S.picked.some(p => p.id === u.id)) { S.picked.push({ id: u.id, email: u.email, username: u.username, display_name: u.display_name }); S.key = newGiftKey(); }
  if (jump) document.getElementById('studio-gifts').scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (!giftPart('send')) return;
  S.hits = null; S.ask++; giftPart('q').value = ''; giftPart('msg').textContent = ''; paintGiftHits(); paintGiftForm(); (jump ? giftPart('note') : giftPart('q')).focus({ preventScroll: true });
}
function paintGiftSent() {
  const S = studioGifts, all = S.data.team || [], rows = S.all ? all : all.slice(0, 5);
  giftPart('sent').innerHTML = !all.length ? '<p class="fx-muted mt-2">Nothing yet. Gifts you send show up here, and you can take one back until it’s opened.</p>'
    : `<ul class="mt-1 divide-y divide-slate-100 dark:divide-slate-800">${rows.map(g => `<li class="flex items-start justify-between gap-3 py-2"><span class="min-w-0"><span class="block font-medium text-slate-800 dark:text-slate-100 truncate">${escapeHtml(giftWho(g))} · ${fmtCount(g.coins)} Coins</span>${g.note ? `<span class="block fx-muted">“${escapeHtml(g.note)}”</span>` : ''}</span>
        <span class="shrink-0 text-right">${g.back ? '<span class="fx-muted">Taken back</span>' : g.opened ? `<span class="font-semibold text-emerald-700 dark:text-emerald-400">Opened</span><span class="block fx-muted">${escapeHtml(timeAgo(g.opened))}</span>` : `<span class="fx-muted">Waiting</span><button type="button" data-g-back="${Number(g.id)}" class="block ml-auto fx-link">Take back</button>`}</span></li>`).join('')}</ul>
      ${all.length > rows.length ? '<button type="button" data-g-all class="fx-link mt-2">Show more</button>' : ''}`;
}
function paintGiftAuto() {
  const el = giftPart('auto'); if (el.contains(document.activeElement) && document.activeElement.matches('input')) return;   // don't wipe a half-typed number
  const { launch = {}, seasons = [], steps = [] } = studioGifts.data;
  const opened = (x) => x.made ? `${fmtCount(x.opened)} of ${fmtCount(x.made)} opened` : 'None handed out yet';
  const row = (theme, id, title, when, on, x, toggle) => `<div class="sg-row"><img src="${giftPic(`${theme}-s`)}" alt="" width="40" height="40" loading="lazy" />
    <span class="min-w-0"><b>${escapeHtml(title)}</b>${on ? '<span class="sg-on">On now</span>' : ''}<span class="block fx-muted">${escapeHtml(when)} · ${opened(x)}</span></span>
    <label class="sg-row-n"><input data-g-set="${id}" inputmode="numeric" maxlength="6" value="${Number(x.coins) || 0}" aria-label="Coins in the ${escapeHtml(title)}" class="fx-input !w-20 font-mono text-right" />Coins</label>
    ${toggle ? `<input type="checkbox" role="switch" data-g-on="${id}" ${x.enabled ? 'checked' : ''} aria-label="Hand out the ${escapeHtml(title)}" class="fx-switch" />` : '<i></i>'}
    <button type="button" data-g-preview="${id}" class="fx-chip">Preview</button></div>`;
  const ends = new Date(launch.ends), open = ends > Date.now();
  el.innerHTML = (launch.ends ? row('launch', 'launch', 'Grand Opening gift', `${open ? 'Ends' : 'Ended'} ${new Date(ends - 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles' })}`, open, launch) : '')
    + seasons.map(s => row(giftBox(s.id), s.id, `${seasonName(s.id)} gift`, `${giftDay(s.starts)} to ${giftDay(s.ends)}`, s.open && s.enabled, s, true)).join('')
    + steps.map(s => row('team', `step_${s.id}`, STEP_NAMES[`step_${s.id}`] || 'First step', s.coins ? 'Once per member' : 'Off while it’s 0', false, s)).join('');
}
const giftSay = (msg, bad = false) => { const el = giftPart('msg'); el.textContent = msg; el.className = `mt-2 ${bad ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`; };

async function sendGift() {
  const S = studioGifts, n = giftCoins(), to = S.picked; if (S.busy || !n || !to.length) return;
  S.busy = true; giftSay(''); paintGiftForm();
  const { data, error } = await supabaseClient.rpc('admin_give_coins', { p_users: to.map(u => u.id), p_coins: n, p_note: giftPart('note').value, p_key: S.key }).then(r => r, (e) => ({ error: e }));
  S.busy = false;
  if (error) { paintGiftForm(); return giftSay(error.hint || 'That didn’t go through. Press Send again. It won’t send twice.', true); }
  giftSay(data?.sent === 0 ? 'Those gifts were already sent.' : `Sent. ${to.length === 1 ? giftWho(to[0]) : 'They’ll each'} ${to.length === 1 ? 'will see' : 'see'} a gift the next time they open Folio.`);
  Object.assign(S, { picked: [], key: newGiftKey() }); giftPart('note').value = ''; paintGiftForm();
  loadStudioGifts(); studioAudit.list = null; renderStudioAudit();
}
async function previewGift(id) {
  const S = studioGifts, coins = (n) => n > 0 ? [{ type: 'coins', amount: n }] : [];
  if (id === 'team') return window.folioGifts.preview({ kind: 'team', theme: 'team', note: giftPart('note').value.trim() || undefined, parts: coins(giftCoins() || 500) });
  if (id === 'launch') return window.folioGifts.preview({ kind: 'launch', theme: 'launch', parts: [...coins(Number(S.data.launch.coins)), { type: 'badge', badge: 'founding_xxvi' }] });
  if (/^step_/.test(id)) return window.folioGifts.preview({ kind: 'step', theme: id, parts: coins(Number(S.data.steps.find(x => `step_${x.id}` === id)?.coins) || 100) });
  const s = S.data.seasons.find(x => x.id === id);
  window.folioGifts.preview({ kind: 'season', theme: id, season: s.name, parts: [...coins(Number(s.coins)), ...(s.items || []).map(i => ({ type: 'item', ...i }))] });
}
async function saveAutoGift(input) {
  const id = input.dataset.gSet || input.dataset.gOn, coins = input.dataset.gSet ? Number(input.value.replace(/,/g, '')) : null;
  if (coins !== null && !(Number.isInteger(coins) && coins >= 0 && coins <= 10000)) { giftSay('Pick between 0 and 10,000 Coins.', true); window.showToast('Pick between 0 and 10,000 Coins.', 'error'); return loadStudioGifts(); }
  const { error } = await (id === 'launch' ? supabaseClient.rpc('admin_coin_settings', { patch: { promo_coins: coins } })
    : /^step_/.test(id) ? supabaseClient.rpc('admin_first_step', { p_step: id.slice(5), p_coins: coins })
    : supabaseClient.rpc('admin_season_gift', { p_season: id, p_coins: coins, p_enabled: input.dataset.gOn ? input.checked : null })).then(r => r, (e) => ({ error: e }));
  window.showToast(error ? error.hint || 'Couldn’t save that. Try again.' : 'Saved.', error ? 'error' : 'success');
  loadStudioGifts();
}
(() => {
  const el = document.getElementById('studio-gifts'), S = studioGifts;
  el.addEventListener('submit', (e) => { e.preventDefault(); sendGift(); });
  el.addEventListener('input', (e) => {
    const k = e.target.dataset.g; if (k === 'q') return findGiftMember(e.target.value);
    if (k === 'coins' || k === 'note') { S.key = newGiftKey(); giftPart('msg').textContent = ''; paintGiftForm(); }
  });
  el.addEventListener('change', (e) => { if (e.target.matches('[data-g-set], [data-g-on]')) saveAutoGift(e.target); });
  el.addEventListener('keydown', (e) => {
    if (e.target.dataset.g !== 'q') { if (e.key === 'Enter' && e.target.matches('[data-g-set]')) e.target.blur(); return; }
    if (e.key === 'Enter') { e.preventDefault(); el.querySelector('[data-g-add]')?.click(); }
    else if (e.key === 'Backspace' && !e.target.value && S.picked.length) { S.picked.pop(); S.key = newGiftKey(); paintGiftForm(); }
    else if (e.key === 'Escape') { S.hits = null; S.ask++; e.target.value = ''; paintGiftHits(); }
  });
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.gAdd) pickGiftMember(S.hits.find(u => u.id === d.gAdd));
    else if (d.gDrop) { S.picked = S.picked.filter(u => u.id !== d.gDrop); S.key = newGiftKey(); paintGiftForm(); paintGiftHits(); }
    else if (d.gN) { giftPart('coins').value = d.gN; S.key = newGiftKey(); paintGiftForm(); }
    else if (d.gPreview) previewGift(d.gPreview);
    else if ('gAll' in d) { S.all = true; paintGiftSent(); }
    else if (d.gBack) {
      b.disabled = true; const { error } = await supabaseClient.rpc('admin_take_back_gift', { p_gift: Number(d.gBack) }).then(r => r, (x) => ({ error: x }));
      if (error) window.showToast(error.hint || 'Couldn’t take that back. Try again.', 'error'); else { studioAudit.list = null; renderStudioAudit(); }
      loadStudioGifts();
    }
  });
})();
