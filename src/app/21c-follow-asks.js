// ---- Approving followers: who waits for an answer, whom this member asked to follow, and who said yes to them. ----
// All of it comes from my_follow_requests(). A database from before that doesn't know it, and then nothing about it shows anywhere.
window.folioAsks = (() => {
  const FRESH = 60e3, SHOWN = 3, busy = new Set();
  let uid = null, at = 0, data = null, missing = false, all = false;   // data: { approve, waiting, asked, yes }, each a list of { u, name, at, … }
  const nameOf = (p) => p.name || `@${p.u}`, idOf = (p) => `ask-${p.u}-${String(p.at).slice(0, 10)}`, find = (k, u) => data?.[k].find(p => p.u === u);
  const fresh = () => (data?.waiting || []).filter(p => !state.readAlerts.has(idOf(p))).map(idOf);

  // What the database says now, wherever it shows.
  function take(next) {
    const same = JSON.stringify(next) === JSON.stringify(data); at = Date.now(); if (same) return;
    data = next; noticesChanged(); renderProfileIdentity(); renderFollowing(); followPop.buttons();
  }
  async function load(force = false) {
    const me = accountPlan.user?.id || null;
    if (uid !== me) { const left = data; uid = me; at = 0; data = null; all = false; if (left) noticesChanged(); }
    if (!me || missing || !supabaseClient || (!force && Date.now() - at < FRESH)) return;
    at = Date.now();
    const { data: got, error } = await supabaseClient.rpc('my_follow_requests').then(r => r, (e) => ({ error: e }));
    if (uid !== me) return;
    if (!got) { missing = error?.code === 'PGRST202'; return; }
    const news = data ? got.yes.filter(p => !find('yes', p.u)) : []; take(got);
    if (!news.length) return;   // someone said yes while Folio was open: they're followed now, and more of their page opens
    loadFollowing(true).catch(() => {});
    if (news.some(p => p.u === memberView.name)) { if (state.activeTab === 'member') window.openMember(memberView.name, { push: false, quiet: true }); else memberView.status = 'stale'; }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && uid) load(Date.now() - at > FRESH); });
  // Something the member changes: what the database answers is the new list.
  async function change(fn, args) {
    const me = uid, { data: got, error } = await supabaseClient.rpc(fn, args).then(r => r, () => ({ error: { hint: 'That didn’t go through. Check your connection and try again.' } }));
    if (error) throw new Error(error.hint || error.message, { cause: error.message });
    if (uid === me) take(got);
  }

  // The same person on their own page, if it's open.
  function onPage(u, patch) {
    const f = memberView.name === u && memberView.follow; if (!f) return;
    memberView.follow = { ...f, ...patch }; if (state.activeTab === 'member') renderMember();
  }
  async function answer(u, what) {
    if (busy.has(u)) return; busy.add(u);
    const p = find('waiting', u) || { u, name: memberView.name === u ? memberView.data?.display_name : '' }, name = nameOf(p);
    try {
      await change('answer_follow', { p_name: u, p_answer: what });
      if (what === 'yes') { markAlertRead(`fol-${u}`); StorageEngine.save(); window.folioFollowers.load(true); loadFollowers(true); }   // they know about this one already
      onPage(u, { asks: what === 'wait', ...(what === 'yes' ? { follows_me: true } : {}) }); window.folioTalk?.refresh(u);
      if (what === 'yes') window.showToast(`${name} follows you now.`, 'success', p.public && !p.back ? { label: 'Follow back', run: () => followMember(u, true) } : undefined);
      else if (what === 'no') window.showToast(`Declined. ${name} isn’t told.`, 'info', { label: 'Undo', run: () => answer(u, 'wait') });
    } catch (err) {
      if (err.cause === 'gone') { load(true); onPage(u, { asks: false }); }
      window.showToast(err.message, err.cause === 'gone' ? 'info' : 'error');
    } finally { busy.delete(u); }
  }
  // After followMember(): d is what the database answered. The list itself follows right after.
  function followed(u, d) {
    if (!data || !(d.requested || d.let_in || find('asked', u))) return;
    take({ ...data, waiting: d.let_in ? data.waiting.filter(p => p.u !== u) : data.waiting,
      asked: [...(d.requested ? [find('asked', u) || { u, name: memberView.name === u ? memberView.data?.display_name || null : null, at: new Date().toISOString() }] : []), ...data.asked.filter(p => p.u !== u)] });
    if (d.let_in) { markAlertRead(`fol-${u}`); StorageEngine.save(); window.folioFollowers.load(true); }
    load(true);
  }

  // ---- In the Inbox, above everything else ----
  const acts = (p) => `<button type="button" data-ask="yes" data-u="${escapeHtml(p.u)}" class="btn btn-main">Approve</button>${p.public && !p.back ? `<button type="button" data-ask="back" data-u="${escapeHtml(p.u)}" class="btn">Follow back</button>` : ''}<button type="button" data-ask="no" data-u="${escapeHtml(p.u)}" class="btn">Decline</button>`;
  function row(p) {
    const own = window.folioDM.bothOwn(p.u), isNew = !state.readAlerts.has(idOf(p));
    return rowHtml({ tag: 'li', cls: isNew ? ' is-new' : '', at: p.at, fresh: isNew, pic: pics.face(p.u, nameOf(p)), title: `<button type="button" data-follow-open="${escapeHtml(p.u)}">${escapeHtml(nameOf(p))}</button> wants to follow you${p.back ? ' back' : ''}`,
      text: [p.name ? `@${p.u}` : '', p.public ? '' : 'Their profile is private.', own.length ? `You both own ${andMore(own)}.` : ''].filter(Boolean).join(' · '), more: `<div class="fd-act">${acts(p)}</div>` });
  }
  function inboxHtml() {
    const list = alertInbox.picking || alertInbox.view === 'messages' ? [] : (data?.waiting || []).filter(p => alertInbox.view !== 'unread' || !state.readAlerts.has(idOf(p)));
    return !list.length ? '' : `<section class="ib-asks" aria-label="People who want to follow you">${list.length > 1 ? `<h2>${fmtCount(list.length)} people want to follow you</h2>` : ''}<ul>${(all ? list : list.slice(0, SHOWN)).map(row).join('')}</ul>${list.length > SHOWN ? `<button type="button" data-ask="all" class="btn">${all ? 'Show fewer' : `See all ${fmtCount(list.length)}`}</button>` : ''}</section>`;
  }
  // On the page of someone who waits for an answer. Follow is at the top of that page already.
  const pageHtml = (who, f) => !f?.asks ? '' : `<section class="al-note" aria-label="Follow request"><div><b>${escapeHtml(who)} wants to follow you${f.i_follow ? ' back' : ''}</b><p>${f.i_follow ? 'You follow them already.' : 'Following back lets them in, too.'}</p></div><span>${acts({ u: memberView.name })}</span></section>`;
  // "… said yes", for whoever asked.
  const notices = () => (data?.yes || []).map(p => ({ id: `yes-${p.u}-${String(p.at).slice(0, 10)}`, tone: 'emerald', at: p.at, title: `${nameOf(p)} said yes`, desc: 'You follow them now, and you see what they keep for followers.', actionTab: 'member', face: p.u, name: nameOf(p) }));

  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-ask]'), what = b?.dataset.ask, u = b?.dataset.u;
    if (what === 'all') { all = !all; return keepFocus(renderInbox); }
    if (what === 'back') { b.disabled = true; return void followMember(u, true).finally(() => { b.disabled = false; }); }
    if (what) { b.parentElement.querySelectorAll('button').forEach(x => { x.disabled = true; }); return void answer(u, what).finally(() => b.parentElement?.querySelectorAll('button').forEach(x => { x.disabled = false; })); }
    // Opening their page counts as having seen it.
    const p = e.target.closest?.('#notif-asks [data-follow-open]') && find('waiting', e.target.closest('[data-follow-open]').dataset.followOpen);
    if (p) setTimeout(() => { markAlertRead(idOf(p)); StorageEngine.save(); noticesChanged(); }, 0);
  }, true);

  // ---- Turning it on and off (Profile). What's public today can move to followers in the same step. ----
  const PART = { perf: 'returns', holdings: 'holdings', trades: 'trades' };
  // What everyone sees today, of the parts that can be for followers.
  function forAll() {
    const set = showcaseSettings(showcase.row); if (!showcase.row?.enabled || showcase.uid !== uid) return [];
    return [set.perf && set.perfFor === 'everyone' ? 'perf' : '', set.holdings !== 'none' && set.holdingsFor === 'everyone' ? 'holdings' : '', set.activity && commentPrefs.audience === 'everyone' ? 'trades' : ''].filter(Boolean);
  }
  const forAllText = () => andMore(forAll().map(k => PART[k]), 3);
  // Both ask first. going() runs once they've said yes, and nothing happens when they change their mind.
  async function approve(going) {
    if (!showcase.row) await refreshShowcase(); if (!commentPrefs.audience) { commentPrefs.uid = null; await loadCommentPrefs(); }   // what's public today decides what the window asks
    const said = { keep: true }, note = (e) => { if (e.target.name === 'fa-keep') said.keep = e.target.checked; }, parts = forAll(), n = following.followers || 0, hidden = !accountPlan.isPublic;
    const loses = (parts.includes('perf') ? ' Your returns leave the Arena and the Returns board.' : '') + (parts.includes('holdings') && reportPace() ? ' Your dated reports are hidden, and no new ones earn Cred.' : '');
    document.addEventListener('input', note);
    const ok = await window.folioAsk({ title: 'Approve who follows you?', confirm: 'Turn it on', body: `<ul class="fa-list"><li>People ask to follow you, and you answer in your Inbox. Following someone back counts as a yes.</li>${n ? `<li>${n === 1 ? 'The person who follows you stays' : `The ${fmtCount(n)} people who follow you stay`}. You can remove anyone from your list of followers.</li>` : ''}<li>${hidden ? 'Your profile is visible again: your name, Foo, bio and badges show to everyone.' : 'Your name, Foo, bio and badges still show to everyone.'}</li></ul>
      ${!parts.length ? '' : `<label class="fa-check"><input type="checkbox" name="fa-keep" checked /><span><b>Keep my ${forAllText()} for followers</b><small>${hidden ? 'Otherwise everyone sees them.' : 'Everyone sees them today.'}${loses}</small></span></label>`}` });
    document.removeEventListener('input', note);
    if (!ok) return;
    going(); await save(true, said.keep && parts.length > 0, hidden);
    window.showToast('You approve your followers now. Requests come to your Inbox.', 'success');
  }
  async function letAnyone(going) {
    const n = data.waiting.length, set = showcaseSettings(showcase.row), kept = (set.perf && set.perfFor === 'followers') || set.holdingsFor === 'followers' || commentPrefs.audience === 'followers';
    const ok = await window.folioAsk({ title: 'Let anyone follow you?', confirm: 'Let anyone follow', body: `<p>People won’t have to ask anymore.${n ? ` The ${n === 1 ? 'person who’s waiting follows' : `${fmtCount(n)} people who are waiting follow`} you right away.` : ''}</p>${kept ? '<p class="mt-2">What you keep for followers stays that way, so anyone who follows you sees it.</p>' : ''}` });
    if (!ok) return;
    going(); await save(false, false, !accountPlan.isPublic);
    window.showToast('Your profile is public. Anyone can follow you.');
  }
  async function save(on, keepParts, goPublic) {
    await change('set_follow_approval', { p_on: on, p_keep: keepParts, p_public: goPublic });
    if (keepParts) {   // the database changed these, so this page has to know before it saves anything else
      await refreshShowcase(); commentPrefs.uid = null; boardPref.changed = Date.now();
      await Promise.all([loadCommentPrefs(), loadBoardPref(true)].map(p => p.catch(() => {})));
    }
    if (goPublic) await loadAccountPlan(accountPlan.user);
    if (memberView.name && memberView.name === accountPlan.username) memberView.status = 'stale';
    loadFollowers(true); window.folioFollowers.load(true); renderProfileIdentity();
  }

  return { load, take, answer, followed, notices, inboxHtml, pageHtml, fresh, approve, letAnyone, forAllText, ready: () => Boolean(data), on: () => Boolean(data?.approve), asked: (u) => Boolean(find('asked', u)), waits: (u) => Boolean(find('waiting', u)), mine: () => data?.asked || [], names: () => (data?.waiting || []).map(p => p.u) };
})();
