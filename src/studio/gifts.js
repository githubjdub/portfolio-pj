// ---- Studio: gifts. Give Coins to members with a note, and look after the gifts Folio gives by itself. Celebrations have their own page. ----
// Each member gets a wrapped gift the next time they open Folio, and the Coins are theirs once they accept it (admin_give_coins).
const newGiftKey = () => crypto.randomUUID?.() || [...crypto.getRandomValues(new Uint8Array(16))].map((n, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + (i === 6 ? n & 15 | 64 : i === 8 ? n & 63 | 128 : n).toString(16).padStart(2, '0')).join('');
const studioGifts = { data: null, error: '', loading: false, picked: [], other: false, known: new Map(), hits: null, at: 0, moved: false, open: false, wait: false, said: '', ask: 0, key: newGiftKey(), busy: false, all: false };
const giftWho = (u) => u.username ? `@${u.username}` : u.email || u.display_name || 'Member';
const giftPart = (sel) => document.querySelector(`#studio-gifts [data-g="${sel}"]`);
const giftCoins = () => { const n = Number((giftPart('coins')?.value || '').replace(/,/g, '')); return Number.isInteger(n) && n >= 1 && n <= 10000 ? n : 0; };

async function loadStudioGifts() {
  if (studioGifts.loading) return; studioGifts.loading = true;
  const { data, error } = await supabaseClient.rpc('admin_gifts').then(r => r, (e) => ({ error: e }));
  studioGifts.error = !error ? '' : error.code === 'PGRST202' ? STUDIO_LATER : 'Couldn’t load gifts. Refresh to try again.';
  if (!error) {
    const [steps, monthly, friends, checklist] = await Promise.all(['admin_first_steps', 'admin_monthly', 'admin_friends', 'admin_checklist'].map(f => supabaseClient.rpc(f).then(r => r.data, () => null)));
    studioGifts.data = { ...data, steps: steps || [], monthly: monthly || {}, friends, checklist };
  }
  studioGifts.loading = false; renderStudioGifts(); renderStudioCelebrations(); renderStudioNext(); paintMailStarts();   // the ready-made emails quote these amounts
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
        <p class="fx-muted mt-0.5">It’s waiting as a gift the next time they visit.</p>
        <label class="sg-label" for="sg-q">To</label>
        <div class="sg-find"><div class="sg-to"><span data-g="picked" class="contents"></span><span class="sg-type"><span data-g="ghost" class="sg-ghost" aria-hidden="true"></span><input id="sg-q" data-g="q" type="text" role="combobox" aria-autocomplete="both" aria-expanded="false" aria-controls="sg-hits" placeholder="Search by @username, email or name" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" /></span></div>
        <div data-g="hits" id="sg-hits" role="listbox" aria-label="Members" class="sg-hits"></div></div>
        <div class="sg-label" id="sg-amount">Coins</div>
        <div class="flex flex-wrap items-center gap-2" role="group" aria-labelledby="sg-amount">${[100, 300, 500, 1000].map(n => `<button type="button" data-g-n="${n}" class="fx-chip sg-n">${fmtCount(n)}</button>`).join('')}<button type="button" data-g-other class="fx-chip sg-n">Other</button><input id="sg-coins" data-g="coins" inputmode="numeric" maxlength="6" value="500" aria-label="Another amount, 1 to 10,000" class="fx-input !w-24 font-mono text-right hidden" /></div>
        <button type="button" data-g-note class="fx-link mt-3">Add a note</button>
        <div data-g="notebox" class="hidden"><label class="sg-label" for="sg-note">Note<span data-g="left" class="float-right font-normal"></span></label>
        <textarea id="sg-note" data-g="note" rows="2" maxlength="200" placeholder="Thanks for trying Folio early!" class="fx-input resize-none"></textarea></div>
        <div class="mt-4 flex flex-wrap items-center gap-4"><button type="submit" data-g="send" class="btn btn-main"></button><button type="button" data-g-preview="team" class="fx-link">Preview</button></div>
        <p data-g="msg" role="status" class="mt-2"></p>
      </form>
      <div class="min-w-0"><h3 class="sec-title">Sent</h3><div data-g="sent"></div></div>
    </div>
    <details class="sg-more mt-6 pt-4 border-t border-slate-100 dark:border-slate-800"><summary><span class="min-w-0"><b>Automatic gifts</b><span data-g="autosum" class="block fx-muted"></span></span><span class="fx-link shrink-0 sg-shut">Change</span><span class="fx-link shrink-0 sg-open">Done</span></summary><p class="fx-muted mt-2">A change applies to gifts that haven’t been handed out yet.</p><div data-g="auto" class="sg-auto"></div></details>
  </div>`;
  paintGiftForm(); paintGiftSent(); paintGiftAuto();
}
function paintGiftForm() {
  const S = studioGifts, n = giftCoins(), to = S.picked.length, left = giftPart('note').value.length;
  giftPart('picked').innerHTML = S.picked.map(u => `<span class="sg-pill">${escapeHtml(giftWho(u))}<button type="button" data-g-drop="${escapeHtml(u.id)}" aria-label="Remove ${escapeHtml(giftWho(u))}">×</button></span>`).join('');
  giftPart('q').placeholder = to ? 'Add another' : 'Search by @username, email or name';
  giftPart('left').textContent = left ? `${left} of 200` : '';
  document.querySelectorAll('#studio-gifts [data-g-n]').forEach(b => b.setAttribute('aria-pressed', String(!S.other && Number(b.dataset.gN) === n)));
  const other = S.other || ![100, 300, 500, 1000].includes(n); giftPart('coins').classList.toggle('hidden', !other); document.querySelector('#studio-gifts [data-g-other]').setAttribute('aria-pressed', String(other));
  const b = giftPart('send'); b.disabled = S.busy || !to || !n;
  b.textContent = S.busy ? 'Sending…' : !n ? 'Pick 1 to 10,000 Coins' : `Send ${fmtCount(n)} Coin${n === 1 ? '' : 's'}${to > 1 ? ` to each of ${to} members` : to ? ` to ${giftWho(S.picked[0])}` : ''}`;
}
// Autofill for "To". Accounts seen so far are matched as you type, so the list is instant; the server then fills in the rest.
const giftTyped = () => (giftPart('q')?.value || '').trim().replace(/^@/, '').toLowerCase();
function giftRank(u, q) {   // 0 is the best match, -1 is no match
  const [user, name, email] = [u.username, u.display_name, u.email].map(x => (x || '').toLowerCase());
  const at = [user.startsWith(q), name.startsWith(q), email.startsWith(q), name.split(/\s+/).some(w => w.startsWith(q)), [user, name, email].some(x => x.includes(q))].indexOf(true);
  return user && user === q ? 0 : at < 0 ? -1 : at + 1;
}
function matchGiftMembers(keep) {
  const S = studioGifts, q = giftTyped(), free = [...S.known.values()].filter(u => !S.picked.some(p => p.id === u.id));
  S.hits = (q ? free.map(u => [giftRank(u, q), u]).filter(([n]) => n >= 0).sort((a, b) => a[0] - b[0] || giftWho(a[1]).length - giftWho(b[1]).length || giftWho(a[1]).localeCompare(giftWho(b[1]))).map(([, u]) => u)
    : free.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))).slice(0, 6);
  S.at = Math.max(0, S.hits.findIndex(u => u.id === keep));   // late answers never move the highlight to someone else
}
const giftMark = (text, q) => { const i = q ? text.toLowerCase().indexOf(q) : -1; return i < 0 ? escapeHtml(text) : `${escapeHtml(text.slice(0, i))}<mark>${escapeHtml(text.slice(i, i + q.length))}</mark>${escapeHtml(text.slice(i + q.length))}`; };
function paintGiftHits() {
  const S = studioGifts, el = giftPart('hits'), box = giftPart('q'); if (!el) return;
  const q = giftTyped(), list = S.open ? S.hits || [] : [], on = q || S.moved ? list[S.at] : null, note = (t) => `<p class="fx-muted px-3 py-2">${t}</p>`;
  el.innerHTML = !S.open ? '' : list.length ? `${q ? '' : note('Newest members')}${list.map((u, i) => `<button type="button" role="option" tabindex="-1" id="sg-hit-${i}" aria-selected="${u === on}" data-g-add="${escapeHtml(u.id)}">${avatarImg(u.username || '', 'w-8 h-8')}<span class="min-w-0"><b class="block truncate">${giftMark(giftWho(u), q)}</b><span class="block fx-muted truncate">${[u.display_name, u.username ? u.email : ''].filter(Boolean).map(x => giftMark(x, q)).join(' · ')}</span></span></button>`).join('')}`
    : S.wait ? note('Looking…') : S.said ? note(escapeHtml(S.said)) : q ? note('No other accounts match. Someone new needs to sign up first.') : '';
  box.setAttribute('aria-expanded', String(list.length > 0));
  if (on) box.setAttribute('aria-activedescendant', `sg-hit-${S.at}`); else box.removeAttribute('aria-activedescendant');
  // The rest of the highlighted name, in gray after the cursor. The typed part is there too, invisible, to hold the place.
  const raw = box.value, typed = raw.replace(/^@/, '').toLowerCase(), full = on && typed ? (raw[0] === '@' ? [on.username] : [on.username, on.display_name, on.email]).find(x => x?.toLowerCase().startsWith(typed)) : '';
  giftPart('ghost').innerHTML = full ? `<i>${escapeHtml(raw)}</i>${escapeHtml(full.slice(typed.length))}` : '';
}
let giftFind = 0;
function findGiftMember() {
  clearTimeout(giftFind); const S = studioGifts, ask = ++S.ask, q = giftTyped(), was = S.moved ? S.hits?.[S.at]?.id : null;
  Object.assign(S, { open: true, wait: true, said: '' }); matchGiftMembers(was); paintGiftHits();
  giftFind = setTimeout(async () => {
    let said = ''; try { ((await adminCall('list', { q, page: 0 })).users || []).forEach(u => S.known.set(u.id, u)); } catch (err) { said = err.message; }
    if (ask !== S.ask) return;
    const at = S.hits?.[S.at]?.id; Object.assign(S, { wait: false, said }); matchGiftMembers(at); paintGiftHits();
  }, q ? 180 : 0);
}
function closeGiftHits() { const S = studioGifts; clearTimeout(giftFind); S.ask++; Object.assign(S, { open: false, wait: false, moved: false, at: 0 }); paintGiftHits(); }
function pickGiftMember(u, jump = false) {
  const S = studioGifts; if (!S.picked.some(p => p.id === u.id)) { S.picked.push({ id: u.id, email: u.email, username: u.username, display_name: u.display_name }); S.key = newGiftKey(); }
  if (jump) openStudioArea('rewards');
  if (jump) document.getElementById('studio-gifts').scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (!giftPart('send')) return;
  giftPart('q').value = ''; giftPart('msg').textContent = ''; closeGiftHits(); paintGiftForm(); (jump ? document.querySelector('#studio-gifts .sg-n[aria-pressed="true"]') : giftPart('q')).focus({ preventScroll: true });
}
function paintGiftSent() {
  const S = studioGifts, all = S.data.team || [], rows = S.all ? all : all.slice(0, 3);
  giftPart('sent').innerHTML = !all.length ? '<p class="fx-muted mt-2">Nothing yet. You can take a gift back until it’s opened.</p>'
    : `<ul class="mt-1 divide-y divide-slate-100 dark:divide-slate-800">${rows.map(g => `<li class="flex items-start justify-between gap-3 py-2"><span class="min-w-0"><span class="block font-medium text-slate-800 dark:text-slate-100 truncate">${escapeHtml(giftWho(g))} · ${fmtCount(g.coins)} Coins</span>${g.note ? `<span class="block fx-muted">“${escapeHtml(g.note)}”</span>` : ''}</span>
        <span class="shrink-0 text-right">${g.back ? '<span class="fx-muted">Taken back</span>' : g.opened ? `<span class="font-semibold text-emerald-700 dark:text-emerald-400">Opened</span><span class="block fx-muted">${escapeHtml(timeAgo(g.opened))}</span>` : `<span class="fx-muted">Waiting</span><button type="button" data-g-back="${Number(g.id)}" class="block ml-auto fx-link">Take back</button>`}</span></li>`).join('')}</ul>
      ${all.length > rows.length ? '<button type="button" data-g-all class="fx-link mt-2">Show more</button>' : ''}`;
}
function paintGiftAuto() {
  // What members get by themselves right now, in one line.
  const D = studioGifts.data, M = D.monthly, on = [[D.launch && new Date(D.launch.ends) > Date.now(), 'Grand Opening', D.launch?.coins], ...(D.seasons || []).map(s => [s.open && s.enabled, seasonName(s.id), s.coins]), ...(D.steps || []).map(s => [Number(s.coins) > 0, { holding: 'First holding', trade: 'First shared trade' }[s.id] || 'First step', s.coins]), [D.friends?.coins > 0, 'Bring a friend', D.friends?.coins], [D.checklist?.daily.coins > 0, 'Daily Coins', D.checklist?.daily.coins], [M.board?.enabled && M.board.coins > 0, 'Leaderboard', M.board?.coins], [M.checkin?.enabled && M.checkin.coins > 0, 'Check-in', M.checkin?.coins]].filter(([x]) => x);
  giftPart('autosum').textContent = on.length ? `On now: ${on.map(([, t, n]) => `${t} ${fmtCount(Number(n) || 0)}`).join(' · ')}` : 'None on right now';
  const el = giftPart('auto'), at = el.contains(document.activeElement) ? document.activeElement : null; if (at?.matches('input:not([type="checkbox"])')) return;   // don't wipe a half-typed number
  const { launch = {}, steps = [] } = studioGifts.data;
  const opened = (x) => x.made ? `${fmtCount(x.opened)} of ${fmtCount(x.made)} opened` : 'None handed out yet';
  // extra: another box next to the Coins. preview: off when there's no gift to look at.
  const row = (theme, id, title, when, on, x, { toggle = false, state = opened(x), extra = '', preview = true } = {}) => `<div class="sg-row"><img src="${giftPic(`${theme}-s`)}" alt="" width="40" height="40" loading="lazy" />
    <span class="min-w-0"><b>${escapeHtml(title)}</b>${on ? '<span class="sg-on">On now</span>' : ''}<span class="block fx-muted">${[escapeHtml(when), state].filter(Boolean).join(' · ')}</span></span>
    <span class="sg-row-n"><label><input data-g-set="${id}" inputmode="numeric" maxlength="6" value="${Number(x.coins) || 0}" aria-label="Coins: ${escapeHtml(title)}" class="fx-input !w-20 font-mono text-right" />Coins</label>${extra}</span>
    ${toggle ? `<input type="checkbox" role="switch" data-g-on="${id}" ${x.enabled ? 'checked' : ''} aria-label="Hand out: ${escapeHtml(title)}" class="fx-switch" />` : '<i></i>'}
    ${preview ? `<button type="button" data-g-preview="${id}" class="fx-link">Preview</button>` : '<span class="fx-link invisible" aria-hidden="true">Preview</span>'}</div>`;
  const ends = new Date(launch.ends), open = ends > Date.now();
  el.innerHTML = (launch.ends ? row('launch', 'launch', 'Grand Opening gift', `${open ? 'Ends' : 'Ended'} ${new Date(ends - 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles' })}`, open, launch) : '')
    + steps.map(s => row('team', `step_${s.id}`, STEP_NAMES[`step_${s.id}`] || 'First step', s.coins ? 'Once per member' : 'Off while it’s 0', false, s)).join('') + checklist() + friends() + daily() + monthly()
    + '<p class="fx-muted pt-3">Season and holiday gifts are in <button type="button" data-studio-area="celebrations" class="fx-link">Celebrations</button>.</p>';
  if (at?.dataset.gOn) el.querySelector(`[data-g-on="${at.dataset.gOn}"]`)?.focus();   // the switch just pressed was drawn again
  // Foo's checklist and the day's Coins (admin_checklist).
  function checklist() {
    const c = D.checklist, n = (id) => fmtCount(c.steps[id]); if (!c) return '';
    return `<div class="sg-row"><img src="${giftPic('team-s')}" alt="" width="40" height="40" loading="lazy" /><span class="min-w-0"><b>Foo’s checklist</b><span class="block fx-muted">${c.made ? `${fmtCount(c.made)} finished, ${fmtCount(c.opened)} opened` : 'Nobody has finished it yet'} · Added a stock ${n('holding')} · Followed someone ${n('follow')} · Watched a stock ${n('watch')} · Dressed up Foo ${n('look')}</span></span>
      <span class="sg-row-n fx-muted">A headlamp and a badge</span><i></i><button type="button" data-g-preview="step_checklist" class="fx-link">Preview</button></div>`;
  }
  function daily() { const d = D.checklist?.daily; return d ? row('coin', 'daily', 'Daily Coins', d.coins ? `${countOf(d.today, 'member')} today, ${fmtCount(d.week)} in the past 7 days` : 'Off while it’s 0', d.coins > 0, d, { state: d.given ? `${fmtCount(d.given)} Coins given so far` : '', preview: false }) : ''; }
  // Bring a friend (admin_friends). Until the database has the Coins for it, both get a phone for their Foo and there's nothing to set.
  function friends() {
    const f = D.friends; if (!f) return ''; const per = f.per || 'month';
    const some = f.joined ? `${fmtCount(f.joined)} joined with ${f.inviters === 1 ? 'a member’s link' : `the links of ${fmtCount(f.inviters)} members`} · ${fmtCount(f.done)} added a first stock` : 'Nobody has joined with a member’s link yet';
    if (f.most) return row('friend', 'friend', 'Bring a friend', f.coins ? 'Each, for the member and the friend' : 'Only a phone for their Foos while it’s 0', false, f, { state: some,
      extra: `<label>Up to<input data-g-most inputmode="numeric" maxlength="4" value="${Number(f.most)}" aria-label="Friends a ${per} that earn a member Coins" class="fx-input !w-14 font-mono text-right" />a ${per}</label>` });
    return `<div class="sg-row"><img src="${giftPic('friend-s')}" alt="" width="40" height="40" loading="lazy" /><span class="min-w-0"><b>Bring a friend</b><span class="block fx-muted">${some}</span></span><span class="sg-row-n fx-muted">A phone for both Foos</span><i></i><button type="button" data-g-preview="friend" class="fx-link">Preview</button></div>`;
  }
  // What comes around every month (admin_monthly): the leaderboard's top part, the check-in, and the ribbon of the Local board, which has no Coins.
  function monthly() {
    const { board: b, checkin: c, ribbon: r } = D.monthly, last = b?.months?.[0];
    return (b ? row('board', 'board', 'Leaderboard, every month', `Now: ${fmtCount(b.total < 3 ? 0 : Math.ceil(b.total * b.share / 100))} of ${fmtCount(b.total)} listed`, b.enabled && b.coins > 0, b, { toggle: true, state: last ? `${fullMonth(last.month)}: ${fmtCount(last.winners)} got ${fmtCount(last.coins)}` : `From ${fullMonth(b.since)} on`,
        extra: `<label>Top<input data-g-share inputmode="numeric" maxlength="3" value="${Number(b.share)}" aria-label="Percent of the leaderboard that gets Coins" class="fx-input !w-14 font-mono text-right" />%</label>` }) + (b.max_one ? boardRules(b) : '') : '')
      + (c ? row('coin', 'checkin', 'Monthly check-in', `${fmtCount(c.this_month)} this month`, c.enabled && c.coins > 0, c, { toggle: true, state: '', preview: false }) : '')
      + (r ? `<div class="sg-row"><img src="${giftPic('ribbon-s')}" alt="" width="40" height="40" loading="lazy" /><span class="min-w-0"><b>Blue ribbon, every month</b>${r.enabled ? '<span class="sg-on">On now</span>' : ''}<span class="block fx-muted">${fmtCount(r.picked)} picked a home state · ${fmtCount(r.racing)} ${r.racing === 1 ? 'place' : 'places'} racing · ${r.last ? `${fullMonth(r.last.month)}: ${fmtCount(r.last.winners)} won` : `From ${fullMonth(r.since)} on`}</span></span>
        <span class="sg-row-n fx-muted">A ribbon for Foo</span><input type="checkbox" role="switch" data-g-on="ribbon" ${r.enabled ? 'checked' : ''} aria-label="Hand out: Blue ribbon, every month" class="fx-switch" /><button type="button" data-g-preview="ribbon" class="fx-link">Preview</button></div>` : '');
  }
}
// Who the Returns board ranks. The last results show who'd be left with linked brokerages only.
const boardRules = (b) => `<div class="sg-rules"><label>Most in one stock<input data-g-max inputmode="numeric" maxlength="3" value="${Number(b.max_one)}" aria-label="Most of a portfolio that can be in one stock, in percent. 100 is no limit." class="fx-input !w-14 font-mono text-right" />%</label>
    <label><input type="checkbox" role="switch" data-g-broker ${b.broker_only ? 'checked' : ''} class="fx-switch" />Linked brokerage only</label>
    <span class="fx-muted">${b.as_of ? `${fmtCount(b.linked)} ${Number(b.linked) === 1 ? 'member matches' : 'members match'} a linked brokerage right now.` : 'The first results come in after the next market close.'}</span></div>`;
const giftSay = (msg, bad = false) => { const el = giftPart('msg'); el.textContent = msg; el.className = `mt-2 ${bad ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`; };

function showGiftNote(on) { giftPart('notebox').classList.toggle('hidden', !on); document.querySelector('#studio-gifts [data-g-note]').classList.toggle('hidden', on); if (on) giftPart('note').focus(); }
async function sendGift() {
  const S = studioGifts, n = giftCoins(), to = S.picked; if (S.busy || !n || !to.length) return;
  S.busy = true; giftSay(''); paintGiftForm();
  const { data, error } = await supabaseClient.rpc('admin_give_coins', { p_users: to.map(u => u.id), p_coins: n, p_note: giftPart('note').value, p_key: S.key }).then(r => r, (e) => ({ error: e }));
  S.busy = false;
  if (error) { paintGiftForm(); return giftSay(error.hint || 'That didn’t go through. Press Send again. It won’t send twice.', true); }
  giftSay(data?.sent === 0 ? 'Those gifts were already sent.' : `Sent. ${to.length === 1 ? giftWho(to[0]) : 'They’ll each'} ${to.length === 1 ? 'will see' : 'see'} a gift the next time they open Folio.`);
  Object.assign(S, { picked: [], key: newGiftKey() }); giftPart('note').value = giftPart('q').value = ''; closeGiftHits(); showGiftNote(false); paintGiftForm();
  loadStudioGifts(); studioAudit.list = null; renderStudioAudit();
}
async function previewGift(id) {
  const S = studioGifts, coins = (n) => n > 0 ? [{ type: 'coins', amount: n }] : [];
  if (id === 'team') return window.folioGifts.preview({ kind: 'team', theme: 'team', note: giftPart('note').value.trim() || undefined, parts: coins(giftCoins() || 500) });
  if (id === 'launch') return window.folioGifts.preview({ kind: 'launch', theme: 'launch', parts: [...coins(Number(S.data.launch.coins)), { type: 'badge', badge: 'founding_xxvi' }] });
  if (id === 'step_checklist') return window.folioGifts.preview({ kind: 'step', theme: id, parts: [{ type: 'item', slot: 'hat', item: 'headlamp', name: 'Headlamp' }, { type: 'badge', badge: 'explorer' }] });
  if (/^step_/.test(id)) return window.folioGifts.preview({ kind: 'step', theme: id, parts: coins(Number(S.data.steps.find(x => `step_${x.id}` === id)?.coins) || 100) });
  if (id === 'board') return window.folioGifts.preview({ kind: 'board', theme: 'board', month: TODAY_STR.slice(0, 7), place: 3, total: 12, parts: coins(Number(S.data.monthly.board.coins) || 100) });
  if (id === 'ribbon') return window.folioGifts.preview({ kind: 'board', theme: 'ribbon', month: TODAY_STR.slice(0, 7), areas: ['midwest', 'OH'], parts: [{ type: 'item', slot: 'neck', item: 'blue_ribbon', name: 'Blue ribbon' }] });
  if (id === 'friend') return window.folioGifts.preview({ kind: 'friend', theme: 'friend', parts: [...coins(Number(S.data.friends?.coins)), { type: 'item', slot: 'hand', item: 'can_phone', name: 'Tin-can phone' }] });
  const s = S.data.seasons.find(x => x.id === id);
  window.folioGifts.preview({ kind: 'season', theme: id, season: s.name, parts: [...coins(Number(s.coins)), ...(s.items || []).map(i => ({ type: 'item', ...i }))] });
}
// What a number box says. An emptied box isn't a 0: that would turn a gift off by accident.
const boxNumber = (input) => /\d/.test(input.value) ? Number(input.value.replace(/,/g, '')) : NaN;
// A box that couldn't be saved goes back to what it was. The list itself isn't redrawn while someone is in the next box.
const boxSaved = (input, ok) => { if (input.type !== 'checkbox') { if (ok) input.defaultValue = input.value; else input.value = input.defaultValue; } };
async function saveBoardRule(input) {
  const max = 'gMax' in input.dataset ? boxNumber(input) : null, bad = max !== null && !(Number.isInteger(max) && max >= 10 && max <= 100);
  const { error } = bad ? { error: { hint: 'Pick between 10 and 100 percent. 100 is no limit.' } }
    : await supabaseClient.rpc('admin_monthly_set', { p_id: 'board', p_max_one: max, p_broker_only: max === null ? input.checked : null }).then(r => r, (e) => ({ error: e }));
  boxSaved(input, !error); window.showToast(error ? error.hint || 'Couldn’t save that. Try again.' : 'Saved. The board follows it right away.', error ? 'error' : 'success');
  loadStudioGifts();
}
async function saveAutoGift(input) {
  const share = 'gShare' in input.dataset ? boxNumber(input) : null, most = 'gMost' in input.dataset ? boxNumber(input) : null, id = most !== null ? 'friend' : share === null ? input.dataset.gSet || input.dataset.gOn : 'board', coins = input.dataset.gSet ? boxNumber(input) : null;
  const no = (text) => { boxSaved(input, false); window.showToast(text, 'error'); };
  const max = id === 'daily' ? 100 : 10000; if (coins !== null && !(Number.isInteger(coins) && coins >= 0 && coins <= max)) return no(`Pick between 0 and ${fmtCount(max)} Coins.`);
  if (share !== null && !(Number.isInteger(share) && share >= 1 && share <= 100)) return no('Pick between 1 and 100 percent.');
  if (most !== null && !(Number.isInteger(most) && most >= 1 && most <= 1000)) return no('Pick between 1 and 1,000 friends.');
  const { error } = await (id === 'board' || id === 'checkin' || id === 'ribbon' ? supabaseClient.rpc('admin_monthly_set', { p_id: id, p_coins: coins, p_share: share, p_enabled: input.dataset.gOn ? input.checked : null })
    : id === 'daily' ? supabaseClient.rpc('admin_daily_coins', { p_coins: coins })
    : id === 'friend' ? supabaseClient.rpc('admin_friend_set', { p_coins: coins, p_most: most })
    : id === 'launch' ? supabaseClient.rpc('admin_coin_settings', { patch: { promo_coins: coins } })
    : /^step_/.test(id) ? supabaseClient.rpc('admin_first_step', { p_step: id.slice(5), p_coins: coins })
    : supabaseClient.rpc('admin_season_gift', { p_season: id, p_coins: coins, p_enabled: input.dataset.gOn ? input.checked : null })).then(r => r, (e) => ({ error: e }));
  boxSaved(input, !error); window.showToast(error ? error.hint || 'Couldn’t save that. Try again.' : 'Saved.', error ? 'error' : 'success');
  loadStudioGifts();
}
(() => {
  const el = document.getElementById('studio-gifts'), S = studioGifts;
  el.addEventListener('submit', (e) => { e.preventDefault(); sendGift(); });
  el.addEventListener('input', (e) => {
    const k = e.target.dataset.g; if (k === 'q') { S.moved = false; return findGiftMember(); }
    if (k === 'coins' || k === 'note') { S.key = newGiftKey(); giftPart('msg').textContent = ''; paintGiftForm(); }
  });
  el.addEventListener('change', (e) => { if (e.target.matches('[data-g-set], [data-g-on], [data-g-share], [data-g-most]')) saveAutoGift(e.target); else if (e.target.matches('[data-g-max], [data-g-broker]')) saveBoardRule(e.target); });
  el.addEventListener('keydown', (e) => {
    if (e.target.dataset.g !== 'q') { if (e.key === 'Enter' && e.target.matches('[data-g-set], [data-g-share], [data-g-most]')) e.target.blur(); return; }
    const on = S.open && S.hits?.[S.at], end = e.target.selectionStart === e.target.value.length;
    if (e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); if (!S.open) return findGiftMember();
      const n = S.hits?.length; if (!n) return;
      const first = !giftTyped() && !S.moved && e.key === 'ArrowDown'; S.at = first ? 0 : (S.at + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; S.moved = true; paintGiftHits(); giftPart('hits').querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
    }
    else if (e.key === 'Enter') { e.preventDefault(); if (on && (giftTyped() || S.moved)) pickGiftMember(on); }
    else if (on && giftTyped() && ((e.key === 'Tab' && !e.shiftKey) || (e.key === 'ArrowRight' && end && giftPart('ghost').textContent))) { e.preventDefault(); pickGiftMember(on); }
    else if (e.key === 'Backspace' && !e.target.value && S.picked.length) { S.picked.pop(); S.key = newGiftKey(); paintGiftForm(); if (S.open) { matchGiftMembers(); paintGiftHits(); } }
    else if (e.key === 'Escape' && S.open) { e.preventDefault(); e.stopPropagation(); closeGiftHits(); }
  });
  el.addEventListener('focusin', (e) => { if (e.target.dataset.g === 'q' && !S.open) findGiftMember(); });
  el.addEventListener('focusout', (e) => { if (e.target.dataset.g === 'q' && S.open) closeGiftHits(); });
  el.addEventListener('mousedown', (e) => {   // choosing someone keeps the cursor in the box, and so does a click on the space around it
    const box = e.target.closest('.sg-to'); if (e.target.closest('.sg-hits') || (box && !e.target.closest('button, input'))) e.preventDefault(); if (box && !e.target.closest('button')) { giftPart('q').focus(); if (!S.open) findGiftMember(); }
  });
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.gAdd) { const u = S.known.get(d.gAdd); if (u) pickGiftMember(u); }
    else if (d.gDrop) { S.picked = S.picked.filter(u => u.id !== d.gDrop); S.key = newGiftKey(); paintGiftForm(); paintGiftHits(); }
    else if ('gNote' in d) showGiftNote(true);
    else if ('gOther' in d) { S.other = true; paintGiftForm(); giftPart('coins').focus(); giftPart('coins').select(); }
    else if (d.gN) { S.other = false; giftPart('coins').value = d.gN; S.key = newGiftKey(); paintGiftForm(); }
    else if (d.gPreview) previewGift(d.gPreview);
    else if ('gAll' in d) { S.all = true; paintGiftSent(); }
    else if (d.gBack) {
      b.disabled = true; const { error } = await supabaseClient.rpc('admin_take_back_gift', { p_gift: Number(d.gBack) }).then(r => r, (x) => ({ error: x }));
      if (error) window.showToast(error.hint || 'Couldn’t take that back. Try again.', 'error'); else { studioAudit.list = null; renderStudioAudit(); }
      loadStudioGifts();
    }
  });
})();
