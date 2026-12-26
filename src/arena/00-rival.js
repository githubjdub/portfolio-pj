// ---- Your rival (a card in the Arena): one member, fund or member of Congress, and who did better each month ----
// The months and the rule for who won are in src/app/17e-month.js. Only the member sees who they picked.
// The number puts this file ahead of arena.js, which draws as soon as it's read.
const rv = { uid: null, picking: false, people: [], near: null, busy: false, said: '', drawn: '', turn: 0 };
const rvEl = (id) => document.getElementById(id === 'card' ? 'ar-rival' : `rv-${id}`);
const rvFace = (x, size) => x.username ? avatarImg(x.username, size) : `<span class="lb-init ${size}" aria-hidden="true">${escapeHtml(initials(x.name))}</span>`;
// r: a row in the Arena.
function isRival(r) { const x = window.folioMonth.rival(); return Boolean(x) && (r.kind === 'members' ? x.username === r.username : x.kind === r.kind && x.key === r.key); }
const showRival = () => rvEl('card').scrollIntoView({ block: 'center', behavior: 'smooth' });

function drawRival() {
  const el = rvEl('card'), M = window.folioMonth, on = M.known(), user = accountPlan.user?.id || null;
  el.classList.toggle('hidden', !on); if (!on) return;
  if (rv.uid !== user) Object.assign(rv, { uid: user, picking: false, people: [], near: null, said: '', drawn: '' });
  M.recheck();
  const r = M.rival(), picking = user && (rv.picking || !r), html = picking ? rvPicker(r) : user ? rvMatch(r, M.duel()) : rvInvite();
  if (rv.drawn === html) return;   // so a name being typed isn't lost
  el.innerHTML = rv.drawn = html; if (picking) rvList();
}
const rvInvite = () => `<div class="flex flex-wrap items-center justify-between gap-3"><div class="min-w-0"><h3 class="sec-title">Pick a rival</h3><p class="fx-muted mt-0.5">One member, fund or member of Congress to beat, with a result every month.</p></div><button type="button" data-rv="join" class="btn btn-main">Create a free account</button></div>`;

// ---- the match: your months on the left, theirs on the right, the score of the last three finished ones in the middle ----
function rvMatch(r, d) {
  const name = escapeHtml(r.name), est = r.kind !== 'member', months = d?.months || [], now = TODAY_STR.slice(0, 7), done = months.filter(e => e.done).length;
  const why = { private: `${name} went private, so there’s nothing to compare right now.`, off: `${name} isn’t sharing returns right now, so there’s nothing to compare.`, pro: `Going up against ${name} is part of Pro.`, soon: 'Folio works out their months overnight. Check back tomorrow.' }[r.why]
    || (!d ? 'Working out your months…' : { none: 'Add what you own and when you bought it, and your months show up here.', noprice: 'Prices aren’t available right now. Your months show up once they load.' }[d.why])
    || (months.length ? '' : `Your trades don’t cover a full month yet. The first result comes when ${fullMonth(now)} ends.`);
  const many = (n) => ['zero', 'one', 'two', 'three'][n], over = done > 1 ? `the last ${many(done)} finished months` : done ? fullMonth(months.at(-1).m) : '';
  const verdict = why || (!done ? `The first result comes when ${fullMonth(now)} ends.` : done === 1 ? { win: `You won ${over}.`, loss: `${name} won ${over}.`, even: `${over} was too close to call.` }[d.last.result]
    : d.won > d.lost ? `You’re ahead over ${over}.` : d.won < d.lost ? `${name} is ahead over ${over}.` : `You’re even over ${over}.`);
  const last = months[0]?.to, old = !est && r.series?.length && r.series.at(-1)[0] < shiftDate(TODAY_STR, { days: -35 }) ? ` It covers up to ${fullDate(r.series.at(-1)[0])}.` : '';
  const row = (e) => {
    const tag = e.done ? { win: 'You won', loss: 'They won', even: est ? 'Too close to call' : 'Even' }[e.result] : { win: 'You’re ahead', loss: 'They’re ahead', even: est ? 'Too close to call' : 'Even' }[e.result];
    return `<li class="riv-row is-${e.result}${e.done ? '' : ' is-now'}"><span class="riv-n"><span class="sr-only">You: </span>${signPct(e.you)}</span><span class="riv-when"><b>${fullMonth(e.m)}${e.done ? '' : ' so far'}</b><small>${tag}</small></span><span class="riv-n"><span class="sr-only">${name}: </span>${est ? '≈' : ''}${signPct(e.them)}${est ? `<small>${signPct(e.low)} to ${signPct(e.high)}</small>` : ''}</span></li>`;
  };
  return `<div class="riv"><div class="min-w-0"><h3 class="sec-title">You and ${name}</h3><p class="riv-verdict">${verdict}</p>
      ${months.length ? `<p class="fx-muted">${est ? `≈ is an estimate from ${r.kind === 'fund' ? 'the stocks they report owning' : 'the trades they report'}, with its likely range. Land inside the range and the month is too close to call.` : `Theirs come from the returns on their profile.${old}`} Both sides cover the same days${last ? `, up to ${fullDate(last)}` : ''}.</p>` : ''}
      <div class="flex flex-wrap items-center gap-x-4 gap-y-2 mt-3">${r.why === 'pro' ? '<button type="button" data-rv="pro" class="btn btn-main">See Pro</button>' : d?.why === 'none' ? '<button type="button" data-rv="add" class="btn btn-main">Add a holding</button>' : ''}<button type="button" data-rv="change" class="btn">Change rival</button><button type="button" data-rv="open" class="fx-link">${{ member: 'See their profile', fund: 'See what it owns', congress: 'See their trades' }[r.kind]}</button></div></div>
    <div class="riv-match"><div class="riv-row riv-top"><span class="riv-who">${avatarImg('@me', 'riv-face')}<b>You</b></span>${done ? `<span class="riv-score" role="img" aria-label="You won ${d.won}, they won ${d.lost}${d.even ? `, ${d.even} too close to call` : ''}"><b>${d.won}</b><i>–</i><b>${d.lost}</b></span>` : '<span class="riv-score"><i>vs</i></span>'}<span class="riv-who">${rvFace(r, 'riv-face')}<b>${name}</b></span></div>
      ${months.length ? `<ul>${months.map(row).join('')}</ul>` : ''}</div></div>`;
}

// ---- picking one ----
function rvPicker(r) {
  if (!rv.near) rvNear();
  return `<h3 class="sec-title">${r ? 'Pick a new rival' : 'Pick a rival'}</h3><p class="fx-muted mt-0.5">One member, fund or member of Congress to beat. Each month you’ll see who did better, and only you know who it is.</p>
    <input id="rv-q" type="search" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Search any name" aria-label="Search members, funds and Congress" class="fx-input mt-3 w-full max-w-md" />
    <div id="rv-list" class="mt-3"></div><p id="rv-msg" role="alert" class="mt-2 text-rose-600 dark:text-rose-400 empty:hidden">${escapeHtml(rv.said)}</p>
    ${r ? `<div class="flex flex-wrap gap-2 mt-3"><button type="button" data-rv="keep" class="btn">Keep ${escapeHtml(r.name)}</button><button type="button" data-rv="none" class="btn">No rival for now</button></div>` : ''}`;
}
// Members right around you on the leaderboard: the two above you and the one below. Down this month, so not listed: the last
// three above you. No place yet: the first three.
async function rvNear() {
  rv.near = []; const uid = rv.uid, { data } = await supabaseClient.rpc('leaderboard', { p_board: 'returns', p_period: 'M' }).then(x => x, () => ({}));
  if (uid !== rv.uid) return;
  const rows = data?.rows || [], at = rows.findIndex(x => x.is_me), from = Math.max(0, at >= 0 ? Math.min(at - 2, rows.length - 4) : data?.me?.place ? rows.length - 3 : 0);
  rv.ranked = Boolean(data?.me?.place);
  rv.near = rows.slice(from, from + (at < 0 ? 3 : 4)).filter(x => !x.is_me).map(x => ({ kind: 'member', key: x.username, username: x.username, name: x.display_name || `@${x.username}`, under: SHOW_RANKS ? `#${fmtCount(x.place)} on the leaderboard` : `${signPct(Number(x.value))} this month` }));
  if (rvEl('list')) rvList();
}
function rvList() {
  const el = rvEl('list'), q = rvEl('q').value.trim().replace(/^@/, '').toLowerCase(), f = window.folioArena.field() || {};
  const fund = (x) => ({ kind: 'fund', key: x.key, name: x.name, under: x.meta?.manager || 'Hedge fund' }), con = (x) => ({ kind: 'congress', key: x.key, name: x.name, under: [x.meta?.chamber === 'senate' ? 'Senate' : 'House', US_STATES[x.meta?.state] || x.meta?.state].filter(Boolean).join(' · ') });
  const funds = [...new Map([...(f.bench || []), ...(f.fund || [])].map(x => [x.key, x])).values()], has = (x) => `${x.name} ${x.meta?.manager || ''}`.toLowerCase().includes(q);
  const groups = q ? [['', [...rv.people.map(u => ({ kind: 'member', key: u.username, username: u.username, name: u.display_name || `@${u.username}`, under: `@${u.username}` })).slice(0, 4), ...funds.filter(has).map(fund).slice(0, 4), ...(f.congress || []).filter(has).map(con).slice(0, 6)].slice(0, 9)]]
    : [[!SHOW_RANKS ? 'Doing well this month' : rv.ranked ? 'Near you on the leaderboard' : 'Top of the leaderboard', rv.near || []], ['Well-known funds', (f.bench || []).map(fund)]];
  const opt = (x) => `<button type="button" data-rv-pick="${escapeHtml(`${x.kind}|${x.key}`)}" class="riv-opt"${rv.busy ? ' disabled' : ''}>${rvFace(x, 'w-9 h-9')}<span class="min-w-0"><b>${escapeHtml(x.name)}</b><small>${escapeHtml(x.under)}</small></span></button>`;
  const html = groups.filter(([, l]) => l.length).map(([t, l]) => `${t ? `<h4 class="riv-h">${t}</h4>` : ''}<div class="riv-opts">${l.map(opt).join('')}</div>`).join('');
  el.innerHTML = html || (q.length > 1 ? `<p class="fx-muted">${rv.looking ? 'Searching…' : 'No one by that name yet.'}</p>` : '');
}
async function rvSearch() {
  const q = rvEl('q').value.trim(), turn = ++rv.turn; rvEl('msg').textContent = rv.said = '';
  rv.people = []; rv.looking = q.length > 1; rvList(); if (!rv.looking) return;
  await new Promise(r => setTimeout(r, 200)); if (turn !== rv.turn) return;
  const found = await searchPeople(q); if (turn !== rv.turn || !rvEl('q')) return;
  Object.assign(rv, { people: found.filter(u => u.username !== accountPlan.username), looking: false }); rvList();
}
// kind: as in the Arena's lists or in the database. Null for no rival.
async function pickRival(kind, key = null) {
  if (rv.busy) return; rv.busy = true; if (rvEl('list')) rvList();
  let said = ''; try { await window.folioMonth.setRival(kind === 'members' ? 'member' : kind, key); } catch (err) { said = err.message; }
  Object.assign(rv, { busy: false, said: '' });
  if (said) { if (!rvEl('msg')) return window.showToast(said, 'error'); rvEl('msg').textContent = said; return rvList(); }
  Object.assign(rv, { picking: false, people: [] }); window.folioArena.render(); if (kind) showRival();
}
rvEl('card').addEventListener('input', (e) => { if (e.target.id === 'rv-q') rvSearch(); });
rvEl('card').addEventListener('click', (e) => {
  const b = e.target.closest('[data-rv], [data-rv-pick]'); if (!b) return;
  if (b.dataset.rvPick) { const [kind, ...rest] = b.dataset.rvPick.split('|'); return pickRival(kind, rest.join('|')); }
  const r = window.folioMonth.rival(), act = b.dataset.rv;
  if (act === 'join') return window.openAuthModal('signup');
  if (act === 'pro') return window.switchTab('membership');
  if (act === 'add') return window.openHoldingModal();
  if (act === 'none') return pickRival(null);
  if (act === 'change' || act === 'keep') { rv.picking = act === 'change'; drawRival(); if (rv.picking && matchMedia('(pointer:fine)').matches) rvEl('q').focus({ preventScroll: true }); return; }
  if (r.kind === 'member') return r.username ? window.openMember(r.username) : window.showToast('Their profile is private now.');
  if (r.kind === 'fund') { state.selectedHfId = r.key; window.switchTab('hedge-funds'); return document.getElementById('hf-book')?.scrollIntoView({ block: 'center' }); }
  window.folioCI.openMember(r.key.startsWith('name:') ? null : r.key, r.name); window.scrollTo(0, 0);
});
