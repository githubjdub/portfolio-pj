// =========================================================================
// ACTIVITY: one page with two tabs. "Your stocks" (#/alerts) is news about the stocks you own and watch; "People you follow"
// (#/feed) is drawn by 22-feed.js. Notices about you (Foo, Coins, your plan) show in a small "For you" card above both.
// Your stocks works like an email inbox: new alerts are bold, and you can select, mark read or unread, and remove with Undo. The
// trades of the last 60 days that never came as an alert, from before you owned a stock for example, are in the same list as read.
// =========================================================================
const alertInbox = { sel: new Set(), view: 'all', earlier: false, timers: new Map() };   // view: all, unread, or stock (one line per stock)
const ALERT_ICON = {
  read: '<path stroke-linecap="round" stroke-linejoin="round" d="M3 8l7.9 5.3a2 2 0 002.2 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/>',
  unread: '<path stroke-linecap="round" stroke-linejoin="round" d="M3 19V9.5a2 2 0 01.9-1.7l7-4.6a2 2 0 012.2 0l7 4.6a2 2 0 01.9 1.7V19M3 19a2 2 0 002 2h14a2 2 0 002-2M3 19l6.8-4.5M21 19l-6.8-4.5M3 10l6.8 4.5M21 10l-6.8 4.5m0 0l-1.1.7a2 2 0 01-2.2 0l-1.1-.7"/>',
  trash: '<path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.9 12.1A2 2 0 0116.1 21H7.9a2 2 0 01-2-1.9L5 7m5 4v6m4-6v6M4 7h16M9 7V4a1 1 0 011-1h4a1 1 0 011 1v3"/>'
};
const alertIcon = (k) => `<svg aria-hidden="true" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24">${ALERT_ICON[k]}</svg>`;
const alertIconBtn = (act, id, k, label) => `<button type="button" data-alert-act="${act}" data-id="${escapeHtml(id)}" title="${label}" aria-label="${label}" class="w-7 h-7 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700/60">${alertIcon(k)}</button>`;
const alertToolBtn = (act, label, k) => `<button type="button" data-alert-act="${act}" class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800">${k ? alertIcon(k) : ''}${label}</button>`;
const alertRead = (a) => Boolean(a.past) || state.readAlerts.has(a.id);

// Everything under "Your stocks", newest first: alerts, and older trades that never came as one.
function stockRows(all = computeNotifications(computePortfolio())) {
  const mine = all.filter(a => a.kind === 'stocks');
  const past = window.folioCI.history(new Set(mine.map(a => a.id))).filter(a => !state.dismissedAlerts[a.id] && !pendingRemoval.has(a.id));
  return [...mine, ...past].sort((x, y) => alertTime(y) - alertTime(x));
}

// One alert. pick: with a checkbox, as in the list of your stocks. With a mouse, the buttons take the date's place.
function alertRowHtml(a, pick = true) {
  const unread = !alertRead(a), picked = pick && alertInbox.sel.has(a.id), id = escapeHtml(a.id), w = a.at ? alertWhen(a.at, a.ongoing) : null;
  const dot = a.tone === 'emerald' ? 'bg-emerald-500' : a.tone === 'amber' ? 'bg-amber-500' : 'bg-slate-500';
  return `<div role="listitem" data-alert-row="${id}" class="al-row${unread ? ' is-new' : ''}${picked ? ' is-picked' : ''}${pick ? '' : ' is-you'}">
      ${pick ? `<label class="al-pick"><input type="checkbox" data-alert-check="${id}" ${picked ? 'checked' : ''} aria-label="Select: ${escapeHtml(a.title)}"></label>` : ''}
      <span class="al-dot ${unread ? dot : ''}" ${unread ? 'role="img" aria-label="Unread"' : ''}></span>
      <button type="button" data-alert-open="${id}" data-tab="${escapeHtml(a.actionTab || '')}" class="al-text"><b>${escapeHtml(a.title)}</b><span>${escapeHtml(keepDates(a.desc))}</span></button>
      ${w ? `<time datetime="${escapeHtml(a.at)}" title="${escapeHtml(w.full)}">${escapeHtml(w.short)}</time>` : ''}
      <span class="al-acts">${!pick || a.past ? '' : unread ? alertIconBtn('read-one', a.id, 'read', 'Mark read') : alertIconBtn('unread-one', a.id, 'unread', 'Mark unread')}${alertIconBtn('remove-one', a.id, 'trash', 'Remove')}</span>
    </div>`;
}

// Notices about you. New ones show by themselves, the rest behind a button at the foot of the page.
function drawForYou(all = computeNotifications(computePortfolio())) {
  const you = all.filter(a => a.kind === 'you'), fresh = you.filter(a => !alertRead(a)), rows = alertInbox.earlier ? you : fresh, old = you.length - fresh.length;
  document.querySelectorAll('[data-for-you]').forEach(el => {
    el.classList.toggle('hidden', !rows.length);
    el.innerHTML = rows.length ? `<section class="al-you text-xs" aria-label="For you"><h2 class="sec-title">For you</h2><div role="list">${rows.map(a => alertRowHtml(a, false)).join('')}</div></section>` : '';
  });
  document.querySelectorAll('[data-for-you-old]').forEach(el => { el.innerHTML = old && !alertInbox.earlier ? ` <button type="button" data-alert-act="earlier" class="fx-link">Show ${old === 1 ? 'an earlier notice' : `${fmtCount(old)} earlier notices`} about you</button>` : ''; });
}

window.renderNotificationsModal = function renderNotificationsModal() {
  const all = computeNotifications(computePortfolio()), CI = window.folioCI, byStock = alertInbox.view === 'stock', isRead = alertRead;
  drawForYou(all);
  const rows = stockRows(all), unreadN = rows.filter(a => !isRead(a)).length, readN = rows.length - unreadN;
  const shown = alertInbox.view === 'unread' ? rows.filter(a => !isRead(a)) : rows;
  // Selection only covers alerts still on screen.
  const ids = new Set(byStock ? [] : shown.map(a => a.id)), sel = alertInbox.sel;
  [...sel].forEach(id => { if (!ids.has(id)) sel.delete(id); });
  const nSel = sel.size, picked = shown.filter(a => sel.has(a.id)), whole = nSel > 0 && nSel === shown.length;
  const tab = (v, label) => `<button type="button" data-alert-view="${v}" aria-pressed="${alertInbox.view === v}">${label}</button>`;
  document.getElementById('notif-bar').innerHTML = `<div class="al-bar${nSel ? ' is-picking' : ''}">
    <div class="flex flex-wrap items-center gap-1 min-h-[32px]">
      ${byStock ? '<span class="fx-muted">Insiders and Congress, last 90 days</span>' : `<label class="al-pick" title="${whole ? 'Select none' : 'Select all'}">
        <input type="checkbox" data-alert-all ${shown.length ? '' : 'disabled'} ${whole ? 'checked' : ''} aria-label="Select all alerts shown"></label>
      ${nSel ? `<span class="px-1 font-semibold text-slate-700 dark:text-slate-200">${nSel} selected</span>
        ${picked.some(a => !isRead(a)) ? alertToolBtn('read-sel', 'Mark read', 'read') : picked.some(a => !a.past) ? alertToolBtn('unread-sel', 'Mark unread', 'unread') : ''}
        ${alertToolBtn('remove-sel', 'Remove', 'trash')}`
      : `${unreadN ? alertToolBtn('read-all', 'Mark all read', 'read') : ''}${readN ? alertToolBtn('remove-read', 'Remove read', 'trash') : ''}`}`}
    </div>
    <div class="fx-seg text-[11px]" role="group" aria-label="Show" data-seg-key="alert-view">${tab('all', 'All')}${tab('unread', unreadN ? `Unread ${unreadN}` : 'Unread')}${tab('stock', 'By stock')}</div>
  </div>`;
  const list = document.getElementById('notif-list'), stocks = CI.newsTickers().length;
  list.classList.toggle('hidden', byStock);
  document.getElementById('ci-holdings').classList.toggle('hidden', !byStock);
  if (byStock) CI.drawHoldings();
  else {
    const empty = alertInbox.view === 'unread' ? { pic: 'quiet', title: 'All caught up', text: 'You’ve seen everything new in your stocks.' }
      : !stocks ? { pic: 'quiet', title: 'See who trades your stocks', text: 'Add a stock you own. Folio tells you when a company insider or a member of Congress buys or sells it.', label: 'Add a stock', act: 'data-alert-act="add"' }
      : { pic: 'quiet', title: 'All quiet', text: 'Nothing new in your stocks lately. We’ll tell you when a company insider or a member of Congress trades one.', label: 'Set a price alert', act: 'data-page="watchlist"' };
    list.innerHTML = shown.length ? `<div role="list">${shown.map(a => alertRowHtml(a)).join('')}</div>${alertInbox.view === 'all' && CI.moreNews() ? '<div class="p-3 text-center border-t border-slate-100 dark:border-slate-800/80"><button type="button" data-alert-act="older" class="fx-chip">Show older trades</button></div>' : ''}`
      : CI.newsLoading() && alertInbox.view === 'all' ? `<div class="p-4">${skeletonHtml('lines', 4)}</div>` : `<div class="blank-note">${blankHtml(empty)}</div>`;
    const master = document.querySelector('#notif-bar [data-alert-all]');
    if (master) master.indeterminate = nSel > 0 && !whole;
  }
  drawAlertNotes(stocks);
};

// Around the list: an offer to get these on this device, a free account for visitors, and what Pro adds.
function drawAlertNotes(stocks = window.folioCI.newsTickers().length) {
  const user = Boolean(accountPlan.user), offer = user && stocks ? window.folioPush.offer() : null;
  const put = (id, html) => { const el = document.getElementById(id); el.classList.toggle('hidden', !html); if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; } };
  const bar = (title, text, btns) => `<div class="al-note"><div><b>${title}</b><p${offer?.msg ? ' role="alert"' : ''}>${text}</p></div><span>${btns}</span></div>`, later = '<button type="button" data-alert-act="no-push" class="btn">Not now</button>';
  put('notif-phone', !user && stocks ? bar('Hear about the next one', 'With a free account, Folio tells you when a company insider or a member of Congress trades a stock you own.', '<button type="button" data-alert-act="join" class="btn btn-main">Create free account</button>')
    : !offer ? '' : offer.on === 'install' ? bar('Get these on your phone', 'Add Folio to your Home Screen first. It takes a few seconds.', `<button type="button" data-page="alert-settings" class="btn btn-main">Show me how</button>${later}`)
    : bar(`Get these on this ${offer.on}`, escapeHtml(offer.msg) || 'A notification when someone trades one of your stocks. It’s free.', `<button type="button" data-push="on" class="btn btn-main" ${offer.busy ? 'disabled' : ''}>${offer.busy ? 'Turning on…' : 'Turn on'}</button>${later}`));
  put('notif-pro', proNoteHtml());
}
// What Pro adds here. Nothing about Congress may be used to sell it (see 30-congress.js).
const proNoteHtml = () => !accountPlan.user || isPro() || planPending() ? '' : '<div class="al-note"><div><b>Know when top investors move <i>Pro</i></b><p>Get an alert when a member you follow trades, or when a hedge fund you follow reports what it bought and sold.</p></div><span><button type="button" data-page="membership" class="btn">See Pro</button></span></div>';

// Read or unread, here and (for trade alerts) on every device. Returns a function that puts things back.
function setAlertsRead(ids, read) {
  const before = ids.map(id => [id, state.readAlerts.has(id), state.alertReadAt[id]]);
  const sync = () => { StorageEngine.save(); redrawAlerts(); };
  ids.forEach(id => { if (read) markAlertRead(id); else { state.readAlerts.delete(id); delete state.alertReadAt[id]; } });
  if (read) window.folioCI?.markRead(ids); else window.folioCI?.markUnread?.(ids);
  sync();
  return () => {
    before.forEach(([id, was, at]) => { if (was) { state.readAlerts.add(id); if (at) state.alertReadAt[id] = at; } else { state.readAlerts.delete(id); delete state.alertReadAt[id]; } });
    const wasRead = before.filter(b => b[1]).map(b => b[0]), wasUnread = before.filter(b => !b[1]).map(b => b[0]);
    if (wasRead.length) window.folioCI?.markRead(wasRead);
    if (wasUnread.length) window.folioCI?.markUnread?.(wasUnread);
    sync();
  };
}
// A notice about the member came or went: something new for Foo, or how the month ended.
function noticesChanged() { renderNotifBadge(); if (state.activeTab === 'alerts') window.renderNotificationsModal(); else if (state.activeTab === 'feed') drawForYou(); }
// Whichever tab is open, and the counts.
function redrawAlerts() {
  if (state.activeTab === 'alerts') window.renderNotificationsModal();
  if (state.activeTab === 'feed') renderFeed();
  renderNotifBadge();
}

// Remove alerts: hidden at once, with a few seconds to undo, then gone for good. Trade alerts are deleted from the
// database; the rest are remembered on this device (a condition that changes comes back as new).
const UNDO_MS = 8000;
async function commitRemoval(ids) {
  const live = ids.filter(id => pendingRemoval.has(id));
  if (!live.length) return;
  live.forEach(id => { clearTimeout(alertInbox.timers.get(id)); alertInbox.timers.delete(id); });
  // The trade behind an alert is remembered too, or it would come back as an older one.
  const keep = live.flatMap(id => String(id).startsWith('ci-') ? window.folioCI.eventsOf(id) : [id]), now = new Date().toISOString();
  keep.forEach(id => { state.dismissedAlerts[id] = now; });
  StorageEngine.save();
  const ok = await (window.folioCI?.removeAlerts?.(live) ?? true);
  live.forEach(id => pendingRemoval.delete(id));
  if (!ok) {
    keep.forEach(id => { delete state.dismissedAlerts[id]; });
    StorageEngine.save();
    window.showToast("Couldn't remove those alerts. Try again.", 'error');
  }
  redrawAlerts();
}
window.removeAlerts = function removeAlerts(ids) {
  ids = ids.filter(id => !pendingRemoval.has(id));
  if (!ids.length) return;
  ids.forEach(id => { pendingRemoval.add(id); alertInbox.sel.delete(id); });
  const timer = setTimeout(() => commitRemoval(ids), UNDO_MS);
  ids.forEach(id => alertInbox.timers.set(id, timer));
  redrawAlerts();
  window.showToast(ids.length === 1 ? 'Alert removed.' : `${ids.length} alerts removed.`, 'info', { label: 'Undo', run: () => {
    clearTimeout(timer);
    ids.forEach(id => { pendingRemoval.delete(id); alertInbox.timers.delete(id); });
    redrawAlerts();
  } });
};
// Leaving the page: finish any removal still waiting on its Undo.
window.addEventListener('pagehide', () => { if (pendingRemoval.size) commitRemoval([...pendingRemoval]); });

function bindAlertsInbox() {
  const shownIds = () => [...document.querySelectorAll('#notif-list [data-alert-row]')].map(r => r.dataset.alertRow);
  document.addEventListener('change', (e) => {
    const c = e.target.closest?.('[data-alert-check]');
    if (c) { if (c.checked) alertInbox.sel.add(c.dataset.alertCheck); else alertInbox.sel.delete(c.dataset.alertCheck); return keepFocus(window.renderNotificationsModal); }
    if (e.target.closest?.('[data-alert-all]')) {
      const ids = shownIds();
      if (alertInbox.sel.size === ids.length) alertInbox.sel.clear(); else ids.forEach(id => alertInbox.sel.add(id));
      keepFocus(window.renderNotificationsModal);
    }
  });
  document.addEventListener('click', (e) => {
    const f = e.target.closest('[data-alert-view]');
    if (f) return showAlertView(f.dataset.alertView);
    const o = e.target.closest('[data-alert-open]');
    if (o) return window.handleNotifAction(o.dataset.alertOpen, o.dataset.tab);
    const b = e.target.closest('[data-alert-act]');
    if (!b) return;
    const sel = [...alertInbox.sel], live = sel.filter(id => !id.startsWith('ev-'));   // older trades are always read
    const undoable = (n, verb, undo) => window.showToast(`${n === 1 ? '1 alert' : `${n} alerts`} ${verb}.`, 'info', { label: 'Undo', run: undo });
    switch (b.dataset.alertAct) {
      case 'add': window.switchTab('top-holdings'); return window.openHoldingModal();
      case 'join': return window.openAuthModal('signup');
      case 'older': b.disabled = true; b.textContent = 'Loading…'; return window.folioCI.loadNews(true);
      case 'earlier': alertInbox.earlier = true; return drawForYou();
      case 'no-push': window.folioPush.noOffer(); return window.renderNotificationsModal();
      case 'read-one': return setAlertsRead([b.dataset.id], true);
      case 'unread-one': return setAlertsRead([b.dataset.id], false);
      case 'remove-one': return window.removeAlerts([b.dataset.id]);
      case 'read-sel': alertInbox.sel.clear(); return undoable(live.length, 'marked read', setAlertsRead(live, true));
      case 'unread-sel': alertInbox.sel.clear(); return undoable(live.length, 'marked unread', setAlertsRead(live, false));
      case 'remove-sel': return window.removeAlerts(sel);
      case 'read-all': { const ids = stockRows().filter(a => !alertRead(a)).map(a => a.id); return undoable(ids.length, 'marked read', setAlertsRead(ids, true)); }
      case 'remove-read': return window.removeAlerts(stockRows().filter(alertRead).map(a => a.id));
    }
  });
}
function showAlertView(view) {
  Object.assign(alertInbox, { view }); alertInbox.sel.clear();
  if (state.activeTab !== 'alerts') return window.switchTab('alerts');
  keepFocus(window.renderNotificationsModal);
  window.folioCI.render('alerts');
}

window.openNotificationsModal = function openNotificationsModal() {
  if (state.activeTab !== 'alerts') window.switchTab('alerts');
};
