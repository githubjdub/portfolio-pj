// ---- The Local board (#/leaderboard, "Local"): the best returns in a region or a state. Members who picked their home state, next to
// the members of Congress from there. local_board() has the members (20270321000000_local_boards.sql) and arena_perf the estimates.
// A region is always there, and a state opens once enough people are ranked in it. Your own place is worked out in this browser.
// One square per state, about where it is on a map.
const LOCAL_MAP = ['AK,,,,,,,,,,ME', ',,,,,,,,,VT,NH', 'WA,ID,MT,ND,MN,IL,WI,MI,NY,RI,MA', 'OR,NV,WY,SD,IA,IN,OH,PA,NJ,CT,', 'CA,UT,CO,NE,MO,KY,WV,VA,MD,DE,', ',AZ,NM,KS,AR,TN,NC,SC,DC,,', ',,,OK,LA,MS,AL,GA,,,', 'HI,,,TX,,,,,FL,,'].flatMap(r => r.split(','));

async function lbLocal(period) {
  const uid = accountPlan.user?.id || null;
  const [est, club] = await Promise.all([lbEstimates(period), supabaseClient.rpc('local_board', { p_period: period }).then(r => r, (error) => ({ error }))]);
  if (lbView.uid !== uid) return null;
  if (club.error?.code === 'PGRST202') lbView.noLocal = true;   // the database is a step behind the site: no tab yet
  if (est.error || club.error) return { status: 'error' };
  // Puerto Rico, Guam and the other territories have a member of Congress too.
  const con = est.con.filter(r => r.meta.state).map(r => ({ ...r, state: US_STATES[r.meta.state] ? r.meta.state : 'ZZ' }));
  lbView.data.set(`local|${period}`, { at: Date.now(), ...club.data, rows: [...con, ...(club.data.rows || [])] });
  return { status: 'ready' };
}
// Everyone by region and by state: the rows, how many are ranked (the database lists the first 50 members of a state, and counts them
// all), and the score: the average of the three best results.
function localAreas(d) {
  const areas = {}, each = (state, run) => new Set([homeArea(state), state === 'ZZ' ? 'else' : state]).forEach(id => run(areas[id] ||= { id, rows: [], con: 0, members: 0 }));
  d.rows.forEach(r => each(r.state, a => { a.rows.push(r); if (r.con) a.con++; }));
  Object.entries(d.counts || {}).forEach(([state, n]) => each(state, a => { a.members += Number(n); }));
  for (const a of Object.values(areas)) {
    const best = a.rows.map(r => r).sort((x, y) => y.value - x.value).slice(0, 3);
    a.n = a.con + a.members; a.open = a.n >= d.open_at;
    a.score = best.length === 3 ? r1(best.reduce((s, r) => s + r.value, 0) / 3) : null; a.est = best.some(r => r.con);
  }
  return areas;
}
const localRace = (areas) => Object.keys(HOME_AREAS).map(k => areas[k]).filter(a => a?.score != null).sort((a, b) => b.score - a.score);
// What to show: the place picked by hand, else your home, else the one you looked at last, else the region in the lead. A state that
// isn't open yet shows its region, and `want` says which one was asked for.
function localAt(d, areas, race) {
  const pick = lbView.area || d.home || state.boardArea, want = pick === 'ZZ' ? 'else' : HOME_AREAS[pick] || US_STATES[pick] ? pick : race[0]?.id || 'northeast';
  return { want, at: HOME_AREAS[want] || areas[want]?.open ? want : homeArea(want) };
}
const localScore = (a) => `${a.est ? '<i>≈</i>' : ''}${signPct(a.score)}${lbPeriod() === '3Y' ? '<i>/yr</i>' : ''}`;
const localMore = (a, d) => { const n = d.open_at - (a?.n || 0); return `${n} more ${n === 1 ? 'person' : 'people'}`; };

function localRaceHtml(race, at, d, sp) {
  const most = Math.max(...race.map(a => a.score), 1), mine = homeArea(d.home), cur = HOME_AREAS[at] ? at : homeArea(at);
  return `<ol class="beat lm-race" style="--n:${race.length}">${race.map((a, i) => { const gap = r1(race[0].score - a.score), name = homeName(a.id);
    return `<li><button type="button" data-lb-area="${a.id}" aria-pressed="${a.id === cur}" class="beat-row${sp == null || a.score > sp ? ' is-ahead' : ''}${a.score < 0 ? ' is-down' : ''}" style="--w:${Math.max(0, a.score / most).toFixed(3)}"><span><b>${name}${a.id === mine ? ' <span class="lb-you">You</span>' : ''}</b><small>${gap ? `${fmtPoints(gap)} behind` : i ? 'Level' : 'In the lead'}</small></span><strong>${localScore(a)}</strong></button></li>`; }).join('')}</ol>`;
}
// Darker squares have better scores, in five steps, and pale ones aren't open yet. The region you're looking at is green. For the mouse
// and touch only: the list of places under it does the same.
function localMapHtml(areas, at, d) {
  const scores = LOCAL_MAP.filter(s => areas[s]?.open).map(s => areas[s].score).sort((a, b) => a - b), cur = HOME_AREAS[at] ? at : homeArea(at);
  const step = (a) => 1 + Math.floor(scores.indexOf(a.score) / scores.length * 5);
  return `<div class="lm-map" aria-hidden="true">${LOCAL_MAP.map(s => !s ? '<i></i>' : `<button type="button" tabindex="-1" data-lb-area="${s}" class="lm-tile ${areas[s]?.open ? `is-${step(areas[s])}` : 'is-shut'}${homeArea(s) === cur ? '' : ' is-out'}${s === at ? ' is-on' : ''}">${s}${s === d.home ? avatarImg('@me', 'lm-me') : ''}</button>`).join('')}
    <div class="lm-key"><span>Lower</span>${[1, 2, 3, 4, 5].map(n => `<b class="is-${n}"></b>`).join('')}<span>Higher</span></div></div>`;
}
// Who to beat for this month's blue ribbon where you're looking (local_ribbon). Members only: it goes by confirmed results.
function localRibbonHtml(d, at) {
  const r = d.ribbon; if (!r) return '';
  const a = r.areas?.[at], where = homeIn(at), who = (w) => escapeHtml(w.display_name || `@${w.username}`), last = r.last?.areas?.[at], n = a?.n || 0, moved = d.home && r.mine && r.mine !== d.home;
  const now = r.starts ? `It starts <b>${monthDay(r.starts).replace(' ', '&nbsp;')}</b>.${accountPlan.user && !d.home ? ' Pick your state by then and you’re in from day one.' : ''}`
    : n < r.open_at ? `It starts once ${r.open_at} members ${where} have a confirmed result${n ? `, and ${n} ${n === 1 ? 'does' : 'do'} so far` : ''}.`
    : `${a.lead ? `<b>${who(a.lead)}</b> is in the lead with ${signPct(Number(a.lead.value))}.` : 'There’s no leader yet.'}${a.place ? ` You’re #${fmtCount(a.place)}.` : ''}`;
  const then = [moved ? `You compete for ${homeName(r.mine)} until this month ends.` : '', last ? `${fullMonth(r.last.month)}: ${last.username ? `won by ${who(last)}, ${signPct(Number(last.value))}` : 'won by a member who isn’t listed'}.` : ''].filter(Boolean).join(' ');
  return `<div class="lm-prize"><img src="${giftPic('item-neck-blue_ribbon')}" alt="" width="56" height="56" decoding="async" /><div class="min-w-0 flex-1"><b>${fullMonth(r.month)}’s blue ribbon</b>
    <p>The best return of the month ${where} wins it, for Foo to wear.${r.starts ? '' : ` <b>${capital(timeLeft(Date.parse(r.ends)))}.</b>`} ${now}</p>${then ? `<small>${then}</small>` : ''}</div></div>`;
}
// Your place here, or picking a home state.
function localYouHtml(d, at, want, rows, you, n) {
  const home = d.home, me = rows.find(r => r.is_me), con = rows.filter(r => r.con), where = homeIn(at), busy = lbView.saving ? ' disabled' : '';
  const total = n + (me?.mine && !me.listed ? 1 : 0), place = me && `${me.listed || !me.mine ? 'You’re' : 'You’d be'} ${rows.length < total && rows.at(-1) === me ? 'past ' : ''}#${fmtCount(me.place)} of ${fmtCount(total)} ${where}`;
  if (!accountPlan.user) return lbLine(place || `Who’s the best investor ${where}?`, `${place ? 'Only you see this. ' : ''}Create a free account, pick your home state and compete in it.`, '<button type="button" data-acct-action="signup" class="btn btn-main">Create a free account</button>');
  if (!home || lbView.homing) return lbLine(place && !home ? place : 'Which state do you play for?', 'Pick your home state to compete there and in its region. It shows next to your name on these boards, and you can change it any time.',
    `<span class="flex flex-wrap items-center gap-2"><select id="lb-home" class="fx-input !w-auto" aria-label="Your home state"${busy}>${homeOptions(home || (US_STATES[want] ? want : ''), 'Choose…')}</select><button type="button" data-lb-home="save" class="btn btn-main"${busy}>Save</button>${home ? `<button type="button" data-lb-home="off" class="fx-link"${busy}>Take it off</button>` : ''}</span>`);
  if (home !== at && homeArea(home) !== at) return lbLine(`You play for ${homeName(home)}`, `This is how it’s going ${where}.`, `<button type="button" data-lb-area="${home}" class="btn btn-main">Back to ${homeName(home)}</button>`);
  if (!me) return lbNoPlace(you);
  const beat = con.filter(r => r.value < me.value).length, all = beat === con.length;
  return lbLine(place, `${!con.length ? '' : all ? `Ahead of ${con.length === 1 ? 'the one member' : `all ${fmtCount(con.length)} members`} of Congress here.` : `Ahead of ${fmtCount(beat)} of ${fmtCount(con.length)} members of Congress here.`} ${me.mine && !me.listed ? 'Only you see this until your profile is public and Folio can confirm your return.' : ''} <button type="button" data-lb-homing class="fx-link">Change my state</button>`, `<span class="lb-num">${lbValue('local', me)}</span>`);
}
function localHtml(d, sp) {
  const areas = localAreas(d), race = localRace(areas), { want, at } = localAt(d, areas, race), a = areas[at] || { rows: [], n: 0, con: 0, members: 0 };
  const mine = !d.home || d.home === at || homeArea(d.home) === at, you = mine ? lbYou(lbPeriod()) : { v: null }, rows = lbField(a, you), open = (s) => areas[s]?.open;
  const option = (id, label) => `<option value="${id}"${id === at ? ' selected' : ''}>${label}</option>`;
  const select = `<select data-lb-pick="area" class="lm-place" aria-label="Region or state">${Object.keys(HOME_AREAS).map(k => k === 'else' ? option(k, HOME_AREAS[k]) : `<optgroup label="${HOME_AREAS[k]}">${option(k, `The ${HOME_AREAS[k]}`)}${AREA_STATES[k].split(',').sort((x, y) => homeName(x).localeCompare(homeName(y))).map(s => option(s, `${homeName(s)}${open(s) ? '' : ' (not open yet)'}`)).join('')}</optgroup>`).join('')}</select>`;
  const who = [a.members ? lbPlural(a.members, 'Folio member') : '', a.con ? `${fmtCount(a.con)} ${a.con === 1 ? 'member' : 'members'} of Congress` : ''].filter(Boolean).join(' and ');
  const shut = want === at ? '' : `<b>${homeName(want)} opens with ${localMore(areas[want], d)}</b>, so this is the whole ${homeName(at)} for now. `;
  const line = rows.some((r, i) => lbIndexLine(rows, i, sp)) || lbIndexLine(rows, rows.length, sp), index = sp == null || line ? '' : ` The S&amp;P&nbsp;500: ${signPct(sp)}${lbPeriod() === '3Y' ? ' a year' : ''}.`;
  return `<div class="lm-top"><div><h2 class="sec-title">Battle of the regions</h2>${race.length ? `${localRaceHtml(race, at, d, sp)}` : '<p class="fx-muted mt-0.5">It starts once a region has three people with a result for this time.</p>'}</div>${localMapHtml(areas, at, d)}</div>
    <div class="!mt-5"><h2 class="sr-only">${homeName(at)}</h2>${select}<p class="fx-muted mt-0.5">${shut}${who ? `${who}.${a.members ? '' : ' Be the first Folio member here.'}` : 'No one is ranked here yet.'}${index}</p></div>
    <div class="lm-box">${localYouHtml(d, at, want, rows, you, a.n)}${localRibbonHtml(d, at)}</div>${rows.length ? lbListHtml(rows, sp) : ''}`;
}
// The dark note over a square: its score, or how many people it still needs.
function localTips(el, d) {
  const box = el.querySelector('.lm-map'); if (!box) return;
  const areas = localAreas(d);
  rowTip(box, '.lm-tile', (t) => { const s = t.dataset.lbArea, a = areas[s]; return `<b>${homeName(s)}</b><br>${a?.open ? `${localScore(a)} · ${fmtCount(a.n)} ranked` : `Opens with ${localMore(a, d)}`}`; });
}
function openLocal(id) {
  Object.assign(lbView, { area: id, all: false, homing: false }); state.boardArea = id; StorageEngine.save();
  keepFocus(drawLeaderboard);
}
async function saveHomeState(code) {
  if (lbView.saving) return; if (code === '') return window.showToast('Pick your state first.', 'error');
  lbView.saving = true; drawLeaderboard();
  const done = await setHomeState(code).then(() => true, (e) => { window.showToast(e.message, 'error'); return false; });
  lbView.saving = false;
  if (done) { Object.assign(lbView, { homing: false, area: null, status: 'idle' }); window.showToast(code ? `You play for ${homeName(code)} now.` : 'Your state is off the boards.', 'success'); await loadLeaderboard(true); }
  drawLeaderboard();
}
document.getElementById('leaderboard-body')?.addEventListener('change', (e) => { if (e.target.dataset.lbPick === 'area') openLocal(e.target.value); });
document.getElementById('leaderboard-body')?.addEventListener('click', (e) => {
  const at = (k) => e.target.closest(`[data-lb-${k}]`), area = at('area'), home = at('home');
  if (area) openLocal(area.dataset.lbArea);
  else if (at('homing')) { lbView.homing = true; drawLeaderboard(); document.getElementById('lb-home')?.focus(); }
  else if (home) saveHomeState(home.dataset.lbHome === 'off' ? null : document.getElementById('lb-home').value);
});
