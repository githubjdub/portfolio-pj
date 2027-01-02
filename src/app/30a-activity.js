// =========================================================================
// INBOX: what's addressed to the member. Messages, replies, new followers, gifts, their week, their own price alerts and their plan.
// It works like an email inbox: what's new is bold with a dot, and you can select, mark read or unread, and remove with Undo.
// Trades in their stocks and by the people they follow are news, so those are in the feed on Home (22-feed.js).
// =========================================================================
const alertInbox = { sel: new Set(), view: 'all', picking: false, timers: new Map() };   // view: all, unread or messages
const ALERT_ICON = {
  read: '<path stroke-linecap="round" stroke-linejoin="round" d="M3 8l7.9 5.3a2 2 0 002.2 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/>',
  unread: '<path stroke-linecap="round" stroke-linejoin="round" d="M3 19V9.5a2 2 0 01.9-1.7l7-4.6a2 2 0 012.2 0l7 4.6a2 2 0 01.9 1.7V19M3 19a2 2 0 002 2h14a2 2 0 002-2M3 19l6.8-4.5M21 19l-6.8-4.5M3 10l6.8 4.5M21 10l-6.8 4.5m0 0l-1.1.7a2 2 0 01-2.2 0l-1.1-.7"/>',
  pick: '<path stroke-linecap="round" stroke-linejoin="round" d="M5 6.5A1.5 1.5 0 016.5 5h11A1.5 1.5 0 0119 6.5v11a1.5 1.5 0 01-1.5 1.5h-11A1.5 1.5 0 015 17.5zM8.7 12.2l2.3 2.3 4.4-4.8"/>',
  trash: '<path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.9 12.1A2 2 0 0116.1 21H7.9a2 2 0 01-2-1.9L5 7m5 4v6m4-6v6M4 7h16M9 7V4a1 1 0 011-1h4a1 1 0 011 1v3"/>'
};
const alertIcon = (k) => `<svg aria-hidden="true" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24">${ALERT_ICON[k]}</svg>`;
const alertIconBtn = (act, id, k, label) => `<button type="button" data-alert-act="${act}" data-id="${escapeHtml(id)}" title="${label}" aria-label="${label}">${alertIcon(k)}</button>`;
const alertToolBtn = (act, label, k = '') => `<button type="button" data-alert-act="${act}" ${k ? `title="${label}"` : ''}>${k ? `${alertIcon(k)}<span>${label}</span>` : label}</button>`;
const alertRead = (a) => Boolean(a.past) || state.readAlerts.has(a.id);
const inboxRows = () => computeNotifications(computePortfolio()).filter(inInbox);

// The picture beside a notice: the person, the gift, the stock, the member's own Foo, or an icon for what it's about.
const NOTICE_ICON = [[/^prize-/, 'coin'], [/^(week|high|held)-|^dividend$/, 'week'], [/^promo-/, 'star'], [/^tlh-/, 'paper'], [/^news-/, 'bell'], [/^rival-/, 'flag'], [/^ci-/, 'talk']];
function noticePic(a) {
  if (a.follower || a.face) return pics.face(a.follower || a.face, a.name);
  if (a.gift) return pics.gift(`${giftBox(a.gift)}-s`);
  if (a.ticker) return pics.stock(a.ticker);
  if (a.id.startsWith('foo-')) return `<span class="fd-pic fd-face">${avatarImg('@me', 'w-full h-full')}</span>`;
  return pics.icon(NOTICE_ICON.find(([like]) => like.test(a.id))?.[1] || 'person');
}
function noticeHtml(a) {
  const unread = !alertRead(a), id = escapeHtml(a.id), picked = alertInbox.sel.has(a.id);
  const act = a.follower && !a.back ? window.folioAsks.asked(a.follower) ? '<span class="fx-muted">You asked to follow back.</span>' : `<button type="button" data-feed-follow="${escapeHtml(a.follower)}" class="btn">Follow back</button>` : a.follower && window.folioDM.on() ? `<button type="button" data-talk="${escapeHtml(a.follower)}" class="btn">Message</button>` : a.gift ? '<button type="button" data-gift-open class="btn">Open</button>' : '';
  return rowHtml({ tag: 'li', cls: `${unread ? ' is-new' : ''}${picked ? ' is-picked' : ''}`, attrs: `data-alert-row="${id}"`, at: a.at, when: a.undated ? '' : a.ongoing ? alertWhen(a.at, true).short : null, fresh: unread, text: keepDates(a.desc),
    pic: alertInbox.picking ? `<label class="fd-pic fd-check"><input type="checkbox" data-alert-check="${id}" ${picked ? 'checked' : ''} aria-label="Select: ${escapeHtml(a.title)}"></label>` : noticePic(a),
    title: `<button type="button" data-alert-open="${id}" data-tab="${escapeHtml(a.actionTab || '')}">${escapeHtml(a.title)}</button>`,
    more: act && !alertInbox.picking ? `<div class="fd-act">${act}</div>` : '',
    side: alertInbox.picking ? '' : `<span class="fd-tools">${unread ? alertIconBtn('read-one', a.id, 'read', 'Mark read') : alertIconBtn('unread-one', a.id, 'unread', 'Mark unread')}${alertIconBtn('remove-one', a.id, 'trash', 'Remove')}</span>` });
}
function renderInbox() {
  const DM = window.folioDM, on = DM.on(), { sel } = alertInbox, view = on || alertInbox.view !== 'messages' ? alertInbox.view : 'all', only = view === 'messages';
  const room = alertInbox.picking ? { html: '' } : window.folioSyndicate.inInbox(), asks = window.folioAsks.inboxHtml();   // their syndicate, and above it who wants to follow them
  const all = inboxRows(), unreadN = all.filter(a => !alertRead(a)).length + DM.fresh() + window.folioSyndicate.fresh() + window.folioAsks.fresh().length, shown = only ? [] : view === 'unread' ? all.filter(a => !alertRead(a)) : all;
  if (!shown.length) alertInbox.picking = false;
  // Picking several is for notices. A conversation opened from the unread ones stays in that list.
  const talks = alertInbox.picking ? [] : DM.chats().filter(c => view !== 'unread' || c.new || c.u === talkWith), n0 = shown.length + talks.length + (room.html && !room.offer ? 1 : 0) + (asks ? 1 : 0);
  // Selection only covers notices still on screen.
  const ids = new Set(alertInbox.picking ? shown.map(a => a.id) : []); [...sel].forEach(id => { if (!ids.has(id)) sel.delete(id); });
  const n = sel.size, picked = shown.filter(a => sel.has(a.id)), pill = (v, label) => `<button type="button" data-alert-view="${v}" aria-pressed="${view === v}">${label}</button>`;
  const bar = alertInbox.picking ? `<label class="ib-all"><input type="checkbox" data-alert-all ${n && n === shown.length ? 'checked' : ''} aria-label="Select all"><b>${n ? `${n} selected` : 'Select all'}</b></label>
      <div class="ib-tools">${!n ? '' : `${picked.some(a => !alertRead(a)) ? alertToolBtn('read-sel', 'Mark read', 'read') : alertToolBtn('unread-sel', 'Mark unread', 'unread')}${alertToolBtn('remove-sel', 'Remove', 'trash')}`}${alertToolBtn('pick-end', 'Done')}</div>`
    : `<div class="pills" role="group" aria-label="Show">${pill('all', 'All')}${pill('unread', unreadN ? `Unread ${unreadN > 99 ? '99+' : unreadN}` : 'Unread')}${on ? pill('messages', 'Messages') : ''}</div>
      <div class="ib-tools">${(only ? DM.fresh() + window.folioSyndicate.fresh() : unreadN) ? alertToolBtn('read-all', 'Mark all read', 'read') : ''}${shown.length ? alertToolBtn('pick', 'Select', 'pick') : ''}${only && n0 > 6 ? `<button type="button" data-talk-new title="New message">${lineIcon('pen')}<span>New message</span></button>` : ''}</div>`;
  const empty = only ? { pic: 'friends', title: 'No messages yet', text: 'Talk about your stocks with someone who follows you back.', label: 'New message', act: 'data-talk-new' }
    : view === 'unread' ? { pic: 'quiet', title: 'All caught up', text: 'You’ve seen everything new.' }
    : accountPlan.user ? { pic: 'quiet', title: 'Nothing here yet', text: `${on ? 'Messages, replies' : 'Replies'}, new followers, gifts and your own price alerts come here.`, label: 'Set a price alert', act: 'data-page="watchlist"' }
    : { pic: 'quiet', title: 'Your inbox comes with an account', text: 'Replies, new followers, gifts and your week in the market. It’s free.', label: 'Create a free account', act: 'data-feed-act="join"' };
  // Under the messages: how to start one, or what they need to do first.
  const gate = only ? DM.gateHtml(DM.ready()) : '', foot = !only || (!n0 && !gate) ? '' : `<div class="ib-foot">${gate || '<button type="button" data-talk-new class="btn">New message</button>'}</div>`, rule = only ? `<p class="tk-rule">${TALK_RULE}</p>` : '';
  const rows = [...shown.map(a => [alertTime(a), noticeHtml(a)]), ...talks.map(c => [new Date(c.last.at).getTime(), DM.rowOf(c)])].sort((x, y) => y[0] - x[0]).map(r => r[1]).join('');
  const put = (id, html) => { const el = document.getElementById(id); if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; } };
  put('notif-bar', `<div class="ib-bar">${all.length || on ? bar : ''}</div>`);
  put('notif-asks', asks); put('notif-syndicate', room.html);
  put('notif-list', (n0 ? rows && `<ul class="${alertInbox.picking ? 'is-picking' : ''}">${rows}</ul>` : only && DM.status() === 'loading' ? skeletonHtml('people', 4)
    : only && DM.status() === 'failed' ? '<div class="blank-note"><p>Your messages didn’t load. Check your connection.</p><button type="button" data-dm-again class="btn">Try again</button></div>' : gate ? '' : `<div class="blank-note">${blankHtml(empty)}</div>`) + foot + rule);
  const master = document.querySelector('#notif-bar [data-alert-all]'); if (master) master.indeterminate = n > 0 && n < shown.length;
  DM.askBoth([...window.folioAsks.names(), ...window.folioFollowers.names()]); DM.draw();
}

// On Home, above the feed: an offer to get trades in their stocks on this device, or a free account for visitors. Market news isn't about those.
function drawAlertNotes(stocks = window.folioCI.newsTickers().length) {
  const user = Boolean(accountPlan.user), offer = user && stocks ? window.folioPush.offer() : null, el = document.getElementById('notif-phone');
  const bar = (title, text, btns) => `<div class="al-note"><div><b>${title}</b><p${offer?.msg ? ' role="alert"' : ''}>${text}</p></div><span>${btns}</span></div>`, later = '<button type="button" data-alert-act="no-push" class="btn">Not now</button>';
  // The card for a first stock (renderFit) says the same, so one of them is enough.
  const html = homeView === 'news' || document.getElementById('ov-fit').childElementCount ? '' : !user && stocks ? bar('Hear about the next one', 'With a free account, Folio tells you when a company insider or a member of Congress trades a stock you own.', '<button type="button" data-feed-act="join" class="btn btn-main">Create free account</button>')
    : !offer ? '' : offer.on === 'install' ? bar('Get these on your phone', 'Add Folio to your Home Screen first. It takes a few seconds.', `<button type="button" data-page="alert-settings" class="btn btn-main">Show me how</button>${later}`)
    : bar(`Get these on this ${offer.on}`, escapeHtml(offer.msg) || 'A notification when someone trades one of your stocks. It’s free.', `<button type="button" data-push="on" class="btn btn-main" ${offer.busy ? 'disabled' : ''}>${offer.busy ? 'Turning on…' : 'Turn on'}</button>${later}`);
  el.classList.toggle('hidden', !html); if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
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
// A notice about the member came or went: something new for Foo, a follower, or how the month ended.
function noticesChanged() { renderNotifBadge(); if (state.activeTab === 'inbox') keepFocus(renderInbox); }
// The Inbox and Home, whichever is open, and what's new on both.
function redrawAlerts() { noticesChanged(); drawFeed(); }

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
    window.showToast('Couldn’t remove that. Try again.', 'error');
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
  window.showToast(ids.length === 1 ? 'Removed.' : `${ids.length} removed.`, 'info', { label: 'Undo', run: () => {
    clearTimeout(timer);
    ids.forEach(id => { pendingRemoval.delete(id); alertInbox.timers.delete(id); });
    redrawAlerts();
  } });
};
// Leaving the page: finish any removal still waiting on its Undo.
window.addEventListener('pagehide', () => { if (pendingRemoval.size) commitRemoval([...pendingRemoval]); });

function bindAlertsInbox() {
  const again = () => keepFocus(renderInbox), sel = alertInbox.sel, shownIds = () => [...document.querySelectorAll('#notif-list [data-alert-row]')].map(r => r.dataset.alertRow);
  document.addEventListener('change', (e) => {
    const c = e.target.closest?.('[data-alert-check]');
    if (c) { if (c.checked) sel.add(c.dataset.alertCheck); else sel.delete(c.dataset.alertCheck); return again(); }
    if (e.target.closest?.('[data-alert-all]')) { const ids = shownIds(); if (sel.size === ids.length) sel.clear(); else ids.forEach(id => sel.add(id)); again(); }
  });
  document.addEventListener('click', (e) => {
    const f = e.target.closest('[data-alert-view]');
    if (f) {   // the messages have an address of their own
      alertInbox.view = f.dataset.alertView; again(); if (location.hash === routeFor('inbox')) return;
      writeRoute('inbox', false); return trackPageView(visitPath('inbox'));
    }
    const o = e.target.closest('[data-alert-open]'), row = alertInbox.picking && e.target.closest('#notif-list [data-alert-row]');
    // While picking, a row is one big checkbox.
    if (row) { if (e.target.closest('label')) return; const id = row.dataset.alertRow; if (!sel.delete(id)) sel.add(id); return again(); }
    if (o) return window.handleNotifAction(o.dataset.alertOpen, o.dataset.tab);
    const b = e.target.closest('[data-alert-act]');
    if (!b) return;
    const ids = [...sel], undoable = (n, verb, undo) => window.showToast(`${n === 1 ? '1 notice' : `${n} notices`} ${verb}.`, 'info', { label: 'Undo', run: undo }), done = () => { sel.clear(); alertInbox.picking = false; };
    switch (b.dataset.alertAct) {
      case 'pick': alertInbox.picking = true; return again();
      case 'pick-end': done(); return again();
      case 'no-push': window.folioPush.noOffer(); return drawAlertNotes();
      case 'read-one': return setAlertsRead([b.dataset.id], true);
      case 'unread-one': return setAlertsRead([b.dataset.id], false);
      case 'remove-one': return window.removeAlerts([b.dataset.id]);
      case 'read-sel': done(); return undoable(ids.length, 'marked read', setAlertsRead(ids, true));
      case 'unread-sel': done(); return undoable(ids.length, 'marked unread', setAlertsRead(ids, false));
      case 'remove-sel': done(); return window.removeAlerts(ids);
      case 'read-all': {
        const all = alertInbox.view === 'messages' ? [] : [...inboxRows().filter(a => !alertRead(a)).map(a => a.id), ...window.folioAsks.fresh()], back = [window.folioDM.seeAll(), window.folioSyndicate.seeAll()], undo = all.length ? setAlertsRead(all, true) : () => {};
        return window.showToast('All marked read.', 'info', { label: 'Undo', run: () => { undo(); back.forEach(f => f()); } });
      }
    }
  });
  // On Holdings: who has traded the stocks in this portfolio, loaded when it's opened.
  document.getElementById('ov-trading').addEventListener('toggle', (e) => { if (e.target.open) window.folioCI.render('holdings'); });
}
// From a stock's own page or a row in the table: who's trading the stocks in this portfolio.
window.showStockTrades = function showStockTrades() {
  if (state.activeTab !== 'holdings') window.switchTab('holdings');
  const box = document.getElementById('ov-trading'); box.open = true; box.scrollIntoView({ behavior: 'smooth', block: 'start' });
};
