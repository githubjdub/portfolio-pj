// ---- Followers / Following: the counts under a profile picture, and the list they open. Hover with a mouse, tap on
// a phone (it opens as a sheet from the bottom). More people load as you scroll. Private profiles are counted, not named. ----
const followPop = (() => {
  const PAGE = 30, FRESH = 60e3, OPEN_MS = 140, CLOSE_MS = 260;
  const lists = new Map(); // "username|followers" -> { people, total, hidden, status, at }
  const mouse = window.matchMedia?.('(hover:hover) and (pointer:fine)'), small = window.matchMedia?.('(max-width:639px)');
  let el = null, back = null, now = null, timer = 0, watcher = null; // now: { name, which, pinned }
  const key = (name, which) => `${name}|${which}`;
  const label = (which, n) => which === 'following' ? 'Following' : n === 1 ? 'Follower' : 'Followers';

  // The two counts. Numbers are null while they load.
  function stats(name, followers, followingN) {
    const one = (which, n) => `<button type="button" class="fp-stat" data-follow-pop="${which}" data-name="${escapeHtml(name)}" aria-haspopup="dialog" aria-expanded="${Boolean(now && now.name === name && now.which === which)}"><strong>${n == null ? '–' : fmtCount(n)}</strong> ${label(which, n)}</button>`;
    return `<div class="fp-stats">${one('followers', followers)}${one('following', followingN)}</div>`;
  }

  async function load(name, which, more = false) {
    const k = key(name, which), L = lists.get(k);
    if (L?.status === 'loading' || (more ? !L || L.people.length >= L.total : L?.status === 'ready' && Date.now() - L.at < FRESH)) return;
    const cur = more ? L : { people: [], total: 0, hidden: 0, at: 0, fresh: true };
    cur.status = 'loading'; lists.set(k, cur);
    const skip = cur.people.length;
    const { data, error } = await supabaseClient.rpc('member_follow_list', { name, which, lim: PAGE, skip }).then(r => r, e => ({ error: e }));
    if (lists.get(k) !== cur) return;
    if (error || !data) cur.status = 'error';
    else {
      const have = new Set(cur.people.map(p => p.username));
      const got = (data.people || []).filter(p => p.username && !have.has(p.username));
      cur.people.push(...got);
      // Nothing new came back: stop there instead of asking forever.
      Object.assign(cur, { status: 'ready', at: Date.now(), total: got.length ? Number(data.total) || 0 : cur.people.length, hidden: Number(data.hidden) || 0, closed: data.closed === true });
    }
    if (now && key(now.name, now.which) === k) paint(skip);
  }

  const button = (p) => p.is_me ? '<span class="fx-muted text-[11px] px-2">You</span>'
    : p.i_follow ? `<button type="button" class="fp-btn is-on" data-fp-follow="off" data-name="${escapeHtml(p.username)}" aria-label="Unfollow @${escapeHtml(p.username)}"><span>Following</span><span>Unfollow</span></button>`
    : window.folioAsks.asked(p.username) ? `<button type="button" class="fp-btn is-on" data-fp-follow="off" data-name="${escapeHtml(p.username)}" aria-label="Take back your request to follow @${escapeHtml(p.username)}"><span>Requested</span><span>Take back</span></button>`
    : `<button type="button" class="fp-btn" data-fp-follow="on" data-name="${escapeHtml(p.username)}" aria-label="Follow @${escapeHtml(p.username)}">Follow</button>`;
  // Whoever approves their followers can also take one off the list.
  const canRemove = () => now.which === 'followers' && now.name === accountPlan.username && window.folioAsks.on();
  const removeBtn = (p) => p.is_me || !canRemove() ? '' : `<button type="button" class="fp-off" data-fp-remove="${escapeHtml(p.username)}" data-name="${escapeHtml(p.display_name || `@${p.username}`)}" title="Remove" aria-label="Remove @${escapeHtml(p.username)} from your followers">${lineIcon('x')}</button>`;
  const row = (p, i) => `<li class="fp-row" style="--i:${Math.min(i, 8)}">
      <button type="button" class="fp-who" data-follow-open="${escapeHtml(p.username)}">${avatarImg(p.username, 'w-10 h-10 shrink-0')}
        <span class="min-w-0"><span class="flex items-center gap-1.5"><span class="font-semibold text-slate-900 dark:text-white truncate">${escapeHtml(p.display_name || p.username)}</span>${p.is_pro ? '<span class="px-1.5 py-px rounded-full text-[11px] font-semibold bg-slate-900/[.06] dark:bg-white/10 text-slate-700 dark:text-slate-200" data-pill="pro">Pro</span>' : ''}</span>
        <span class="block fx-muted truncate">@${escapeHtml(p.username)}</span></span></button>${button(p)}${removeBtn(p)}</li>`;
  function foot(L) {
    if (L.status === 'error') return '<p class="py-4 text-center fx-muted">Couldn’t load this list. <button type="button" class="font-semibold underline underline-offset-4" data-fp-retry>Try again</button></p>';
    if (L.status === 'loading' || L.people.length < L.total) return skeletonHtml('people', L.people.length ? 1 : 4);
    if (L.closed) return `<p class="py-8 text-center text-[11px] fx-muted">Only people who follow @${escapeHtml(now.name)} can see this list.</p>`;
    const mine = now.name === accountPlan.username;
    const none = L.people.length || L.hidden ? '' : now.which === 'followers' ? 'No followers yet.' : mine ? 'You aren’t following anyone yet. Search for people at the top.' : 'Not following anyone yet.';
    const more = L.hidden ? `${L.people.length ? 'Plus ' : ''}${fmtCount(L.hidden)} ${L.hidden === 1 ? 'person whose profile is' : 'people whose profiles are'} private or not finished.${canRemove() ? ` <button type="button" class="fx-link" data-fp-remove="">Remove ${L.hidden === 1 ? 'them' : 'all of them'}</button>` : ''}` : '';
    return none || more ? `<p class="${L.people.length ? 'py-3' : 'py-8'} text-center text-[11px] fx-muted">${none || more}</p>` : '';
  }
  // from: how many rows are already on screen, so scrolling adds to the list instead of redrawing it.
  function paint(from = 0) {
    if (!el || !now) return;
    const L = lists.get(key(now.name, now.which)); if (!L) return;
    const ul = el.querySelector('ul'), end = el.querySelector('.fp-end');
    if (!from) ul.innerHTML = '';
    ul.insertAdjacentHTML('beforeend', L.people.slice(from).map(row).join(''));
    end.innerHTML = foot(L);
    if (!from) place();
    // Still room below the last row? Ask for the next page now.
    watcher?.disconnect(); if (L.status === 'ready' && L.people.length < L.total) watcher?.observe(end);
  }

  const anchor = () => now && [...document.querySelectorAll('[data-follow-pop]')].find(b => b.dataset.followPop === now.which && b.dataset.name === now.name && b.offsetWidth);
  const marks = () => document.querySelectorAll('[data-follow-pop]').forEach(b => b.setAttribute('aria-expanded', String(Boolean(now && b.dataset.followPop === now.which && b.dataset.name === now.name))));
  function place() {
    if (!el || small?.matches) { if (el) el.style.cssText = ''; return; }
    const a = anchor()?.getBoundingClientRect(); if (!a) return;
    const w = el.offsetWidth, h = el.offsetHeight, above = innerHeight - a.bottom < h + 16 && a.top > h + 80;
    el.style.left = `${Math.max(12, Math.min(a.left - 12, document.documentElement.clientWidth - w - 12)) + scrollX}px`;
    el.style.top = `${(above ? a.top - h - 8 : a.bottom + 8) + scrollY}px`;
    el.classList.toggle('is-above', above);
  }
  function show(which) {
    now.which = which;
    el.querySelectorAll('[data-fp-tab]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.fpTab === which)));
    el.querySelector('.fp-scroll').scrollTop = 0;
    marks(); load(now.name, which); paint();
  }
  function open(b, pinned) {
    clearTimeout(timer);
    const { name, followPop: which } = b.dataset;
    if (!supabaseClient || !name) return;
    if (now?.name === name && el) { now.pinned ||= pinned; if (now.which !== which) { show(which); place(); } if (pinned) el.focus({ preventScroll: true }); return; }
    close();
    now = { name, which, pinned };
    back = document.createElement('div'); back.className = 'fp-back'; back.addEventListener('click', () => close(true));
    el = document.createElement('div'); el.className = 'fp'; el.tabIndex = -1;
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', `Followers and following of @${name}`);
    el.innerHTML = `<div class="fp-head"><div class="fx-seg" role="group" aria-label="Followers or following" data-seg-key="follow-pop-${escapeHtml(name)}"><button type="button" data-fp-tab="followers">Followers</button><button type="button" data-fp-tab="following">Following</button></div>
      <button type="button" class="fp-x" data-fp-close aria-label="Close"><svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      <div class="fp-scroll"><ul></ul><div class="fp-end"></div></div>`;
    document.body.append(back, el);
    watcher = typeof IntersectionObserver === 'function' ? new IntersectionObserver(es => { if (now && es.some(e => e.isIntersecting)) load(now.name, now.which, true); }, { root: el.querySelector('.fp-scroll'), rootMargin: '240px' }) : null;
    el.addEventListener('click', onClick);
    el.addEventListener('pointerenter', () => clearTimeout(timer));
    el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') later(); });
    show(which); place();
    if (pinned) el.focus({ preventScroll: true });
  }
  function close(refocus = false) {
    clearTimeout(timer); if (!el) return;
    const b = refocus ? anchor() : null;
    watcher?.disconnect(); el.remove(); back.remove(); el = back = watcher = now = null; marks();
    b?.focus({ preventScroll: true });
  }
  const later = () => { clearTimeout(timer); if (now && !now.pinned) timer = setTimeout(close, CLOSE_MS); };
  function onClick(e) {
    const t = e.target;
    if (now) now.pinned = true; // using it keeps it open
    const tab = t.closest('[data-fp-tab]')?.dataset.fpTab;
    if (tab) return tab !== now.which && show(tab);
    if (t.closest('[data-fp-close]')) return close(true);
    if (t.closest('[data-fp-retry]')) { const k = key(now.name, now.which), L = lists.get(k), more = Boolean(L?.people.length); if (L) L.status = 'idle'; load(now.name, now.which, more); el.querySelector('.fp-end').innerHTML = foot(lists.get(k)); return; }
    const who = t.closest('[data-follow-open]')?.dataset.followOpen;
    if (who) { close(); return window.openMember(who); }
    const rm = t.closest('[data-fp-remove]'); if (rm) return void remove(rm.dataset.fpRemove, rm.dataset.name || '');
    const f = t.closest('[data-fp-follow]');
    if (f) { if (!accountPlan.user) close(); f.disabled = true; followMember(f.dataset.name, f.dataset.fpFollow === 'on').finally(() => { f.disabled = false; }); }
  }
  // After a follow or unfollow anywhere: update that person's button where they're listed.
  function changed(name, on) {
    lists.forEach(L => L.people.forEach(p => { if (p.username === name) p.i_follow = on; }));
    const me = lists.get(key(accountPlan.username, 'following')), theirs = lists.get(key(name, 'followers'));
    if (me) me.at = 0; if (theirs) theirs.at = 0;
    buttons();
  }
  // Every button again, where someone's state changed: followed, asked, or neither.
  function buttons() {
    const people = now ? lists.get(key(now.name, now.which))?.people || [] : [];
    el?.querySelectorAll('[data-fp-follow]').forEach(b => {
      const p = people.find(x => x.username === b.dataset.name), box = document.createElement('div'); if (!p) return;
      box.innerHTML = button(p); const fresh = box.firstElementChild; if (fresh.outerHTML === b.outerHTML) return;
      const had = document.activeElement === b; b.replaceWith(fresh); if (had) fresh.focus({ preventScroll: true });
    });
  }
  // Taking someone off your followers, or (without a name) everyone whose profile is private or not finished.
  async function remove(u, name) {
    const ok = await window.folioAsk({ title: u ? `Remove ${escapeHtml(name)}?` : 'Remove them?', confirm: 'Remove', tone: 'danger', body: `<p>${u ? 'They stop following you' : 'Everyone whose profile is private or not finished stops following you'}, and ${u ? 'they ' : ''}would have to ask again. Folio doesn’t tell them.</p>` });
    if (!ok) return;
    const { error } = await supabaseClient.rpc('remove_follower', u ? { p_name: u } : {}).then(r => r, () => ({ error: { hint: 'That didn’t go through. Check your connection and try again.' } }));
    if (error) return window.showToast(error.hint || error.message, 'error');
    const L = lists.get(key(accountPlan.username, 'followers'));
    if (L && u) { L.people = L.people.filter(p => p.username !== u); L.total = Math.max(0, L.total - 1); } else if (L) L.hidden = 0;
    if (now) paint(); if (u) window.folioFollowers.gone(u); loadFollowers(true);
    if (memberView.name === u && memberView.follow) memberView.follow = { ...memberView.follow, follows_me: false };
    window.showToast(u ? `${name} doesn’t follow you anymore.` : 'They don’t follow you anymore.', 'info');
  }

  document.addEventListener('pointerover', (e) => {
    const b = e.pointerType === 'mouse' && mouse?.matches ? e.target.closest?.('[data-follow-pop]') : null; if (!b) return;
    clearTimeout(timer); timer = setTimeout(() => { if (b.isConnected) open(b, false); }, now ? 60 : OPEN_MS);
  });
  document.addEventListener('pointerout', (e) => {
    const b = e.pointerType === 'mouse' ? e.target.closest?.('[data-follow-pop]') : null;
    if (b && !b.contains(e.relatedTarget)) { clearTimeout(timer); later(); }
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-follow-pop]');
    if (b) { e.preventDefault(); return now?.pinned && now.name === b.dataset.name && now.which === b.dataset.followPop ? close(true) : open(b, true); }
    if (el && e.target.isConnected && !el.contains(e.target)) close();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && el) { e.stopPropagation(); close(true); } }, true);
  window.addEventListener('hashchange', () => close());
  window.addEventListener('resize', place);
  return { stats, changed, buttons, close, forget: () => { lists.clear(); close(); } };
})();

// ---- New followers, for the Inbox. The database lists followers newest first, without a date. So this device remembers who it has
// seen, and whoever comes before them is new. The first look is silent: people who followed long ago aren't news. ----
window.folioFollowers = (() => {
  const bothWords = (u) => { const list = window.folioDM.bothOwn(u); return list.length ? ` You both own ${andMore(list)}.` : ''; };
  const FRESH = 5 * 60e3, KEEP = 28 * 864e5;   // an unread notice stays 4 weeks (alertExpired)
  let uid = null, at = 0, list = [];   // list: { username, name, back: they follow them too, at: when this device first saw them }
  const key = () => `folio_followers_${uid}`;
  async function load(force = false) {
    window.folioAsks.load();
    const me = accountPlan.user?.id || null, name = accountPlan.username;
    if (uid !== me) { uid = me; at = 0; list = []; }
    if (!me || !name || !supabaseClient || (!force && Date.now() - at < FRESH)) return;
    at = Date.now();
    const { data, error } = await supabaseClient.rpc('member_follow_list', { name, which: 'followers', lim: 30, skip: 0 }).then(r => r, (e) => ({ error: e }));
    if (error || !data || uid !== me) return;
    const people = (data.people || []).filter(p => p.username && !p.is_me), now = Date.now();
    let seen = null; try { seen = JSON.parse(localStorage.getItem(key())); } catch { /* starts over */ }
    const known = seen ? people.findIndex(p => p.username in seen) : 0, next = {};
    people.forEach((p, i) => { next[p.username] = seen?.[p.username] ?? (seen && (known < 0 || i < known) ? now : 0); });
    try { localStorage.setItem(key(), JSON.stringify(next)); } catch { /* storage is off: nothing is new here */ return; }
    list = people.filter(p => next[p.username] > now - KEEP).map(p => ({ username: p.username, name: p.display_name || `@${p.username}`, back: p.i_follow, at: next[p.username] }));
    noticesChanged();
  }
  return {
    load,
    changed(name, on) { const p = list.find(x => x.username === name); if (p) { p.back = on; noticesChanged(); } },
    gone(name) { list = list.filter(x => x.username !== name); noticesChanged(); },
    names: () => list.map(p => p.username),
    notices: () => list.map(p => ({ id: `fol-${p.username}`, tone: 'sky', at: new Date(p.at).toISOString(), undated: true, title: `${p.name} follows you now`, desc: `${p.back ? 'You follow each other.' : ''}${bothWords(p.username) || (p.back ? '' : ` @${p.username}`)}`.trim(), actionTab: 'member', follower: p.username, name: p.name, back: p.back }))
  };
})();
