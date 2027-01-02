// =========================================================================
// INBOX: what's addressed to the member. Messages, replies, new followers, gifts, their week, their own price alerts and their plan.
// It works like a phone's own mail app: what's new is bold with a dot, a swipe to the left deletes a row and one to the right marks it read or
// unread (30b-swipe.js), holding a row picks it and then more of them, and what's deleted has an Undo. On a computer the same are buttons.
// Trades in their stocks and by the people they follow are news, so those are in the feed on Home (22-feed.js).
// =========================================================================
// view: all, unread or messages. picking: choosing several. sel: the ones chosen, by a notice's id or '@username' for a conversation.
const alertInbox = { sel: new Set(), view: 'all', picking: false };
const ALERT_ICON = {
  read: '<path stroke-linecap="round" stroke-linejoin="round" d="M3 8l7.9 5.3a2 2 0 002.2 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/>',
  unread: '<path stroke-linecap="round" stroke-linejoin="round" d="M3 19V9.5a2 2 0 01.9-1.7l7-4.6a2 2 0 012.2 0l7 4.6a2 2 0 01.9 1.7V19M3 19a2 2 0 002 2h14a2 2 0 002-2M3 19l6.8-4.5M21 19l-6.8-4.5M3 10l6.8 4.5M21 10l-6.8 4.5m0 0l-1.1.7a2 2 0 01-2.2 0l-1.1-.7"/>',
  pick: '<path stroke-linecap="round" stroke-linejoin="round" d="M5 6.5A1.5 1.5 0 016.5 5h11A1.5 1.5 0 0119 6.5v11a1.5 1.5 0 01-1.5 1.5h-11A1.5 1.5 0 015 17.5zM8.7 12.2l2.3 2.3 4.4-4.8"/>',
  trash: '<path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.9 12.1A2 2 0 0116.1 21H7.9a2 2 0 01-2-1.9L5 7m5 4v6m4-6v6M4 7h16M9 7V4a1 1 0 011-1h4a1 1 0 011 1v3"/>'
};
const alertIcon = (k) => `<svg aria-hidden="true" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24">${ALERT_ICON[k]}</svg>`;
const alertIconBtn = (act, id, k, label) => `<button type="button" data-alert-act="${act}" data-id="${escapeHtml(id)}" title="${label}" aria-label="${label}">${alertIcon(k)}</button>`;
const alertToolBtn = (act, label, k = '', off = false) => `<button type="button" data-alert-act="${act}" ${k ? `title="${label}"` : ''} ${off ? 'disabled' : ''}>${k ? `${alertIcon(k)}<span>${label}</span>` : label}</button>`;
const alertRead = (a) => Boolean(a.past) || state.readAlerts.has(a.id);
const inboxRows = () => computeNotifications(computePortfolio()).filter(inInbox);
const noticeKeys = (keys) => keys.filter(k => k[0] !== '@'), chatKeys = (keys) => keys.filter(k => k[0] === '@').map(k => k.slice(1));   // the usernames

// The picture beside a notice: the person, the gift, the stock, the member's own Foo, or an icon for what it's about.
const NOTICE_ICON = [[/^prize-/, 'coin'], [/^(week|high|held)-|^dividend$/, 'week'], [/^promo-/, 'star'], [/^tlh-/, 'paper'], [/^news-/, 'bell'], [/^rival-/, 'flag'], [/^ci-/, 'talk']];
function noticePic(a) {
  if (a.follower || a.face) return pics.face(a.follower || a.face, a.name);
  if (a.gift) return pics.gift(`${giftBox(a.gift)}-s`);
  if (a.ticker) return pics.stock(a.ticker);
  if (a.id.startsWith('foo-')) return `<span class="fd-pic fd-face">${avatarImg('@me', 'w-full h-full')}</span>`;
  return pics.icon(NOTICE_ICON.find(([like]) => like.test(a.id))?.[1] || 'person');
}
// A notice or a conversation. While they pick several, its picture is a checkbox, and nothing else on it can be pressed.
// open: it's the conversation beside the list, which can't be unread.
function inboxRowHtml(key, isNew, name, { cls = '', pic, acts = '', open = false, ...row }) {
  const { picking, sel } = alertInbox, id = escapeHtml(key), picked = sel.has(key);
  return rowHtml({ ...row, tag: 'li', cls: `${cls}${isNew ? ' is-new' : ''}${picked ? ' is-picked' : ''}`, attrs: `data-alert-row="${id}"`, fresh: isNew, more: acts && `<div class="fd-act" ${picking ? 'inert' : ''}>${acts}</div>`,
    pic: picking ? `<label class="fd-pic fd-check"><input type="checkbox" data-alert-check="${id}" ${picked ? 'checked' : ''} aria-label="Select: ${escapeHtml(name)}"></label>` : pic,
    side: picking ? '' : `<span class="fd-tools">${isNew ? alertIconBtn('read-one', key, 'read', 'Mark read') : open ? '' : alertIconBtn('unread-one', key, 'unread', 'Mark unread')}${alertIconBtn('remove-one', key, 'trash', 'Delete')}</span>` });
}
function noticeHtml(a) {
  const acts = a.follower && !a.back ? window.folioAsks.asked(a.follower) ? '<span class="fx-muted">You asked to follow back.</span>' : `<button type="button" data-feed-follow="${escapeHtml(a.follower)}" class="btn">Follow back</button>` : a.follower && window.folioDM.on() ? `<button type="button" data-talk="${escapeHtml(a.follower)}" class="btn">Message</button>` : a.gift ? '<button type="button" data-gift-open class="btn">Open</button>' : '';
  return inboxRowHtml(a.id, !alertRead(a), a.title, { at: a.at, when: a.undated ? '' : a.ongoing ? alertWhen(a.at, true).short : null, text: keepDates(a.desc), pic: noticePic(a), acts,
    title: `<button type="button" data-alert-open="${escapeHtml(a.id)}" data-tab="${escapeHtml(a.actionTab || '')}">${escapeHtml(a.title)}</button>` });
}
let inboxSwipe = null, hasSwiped = (() => { try { return Boolean(localStorage.getItem('folio_swiped')); } catch { return false; } })();   // on this device, so the line about it goes
function renderInbox() {
  // Not under someone's finger, and not while a row is on its way out.
  if (inboxSwipe?.holds(() => { if (state.activeTab === 'inbox') renderInbox(); })) return;
  const DM = window.folioDM, on = DM.on(), { sel } = alertInbox, view = on || alertInbox.view !== 'messages' ? alertInbox.view : 'all', only = view === 'messages';
  const all = inboxRows(), freshTalks = DM.fresh() + window.folioSyndicate.fresh(), unreadN = all.filter(a => !alertRead(a)).length + freshTalks + window.folioAsks.fresh().length;
  // A conversation opened from the unread ones stays in that list.
  const rows = [...(only ? [] : all).map(a => ({ key: a.id, at: alertTime(a), isNew: !alertRead(a), html: () => noticeHtml(a) })),
    ...DM.chats().map(c => ({ key: `@${c.u}`, at: new Date(c.last.at).getTime(), isNew: c.new > 0, open: c.u === talkWith, html: () => DM.rowOf(c) }))].filter(r => view !== 'unread' || r.isNew || r.open).sort((x, y) => y.at - x.at);
  if (!rows.length) alertInbox.picking = false;
  // Above them: who wants to follow them, and their syndicate. Those two can't be picked.
  const { picking } = alertInbox, asks = window.folioAsks.inboxHtml(), room = window.folioSyndicate.inInbox(), n0 = rows.length + (room.html && !room.offer ? 1 : 0) + (asks ? 1 : 0);
  const keys = new Set(picking ? rows.map(r => r.key) : []); [...sel].forEach(k => { if (!keys.has(k)) sel.delete(k); });   // only what's still on the screen
  const n = sel.size, read = !n || rows.some(r => r.isNew && sel.has(r.key)), pill = (v, label) => `<button type="button" data-alert-view="${v}" aria-pressed="${view === v}">${label}</button>`;
  const tools = !picking ? '' : `${read ? alertToolBtn('read-sel', 'Mark read', 'read', !n) : alertToolBtn('unread-sel', 'Mark unread', 'unread')}${alertToolBtn('remove-sel', 'Delete', 'trash', !n)}`;
  const bar = picking ? `<label class="ib-all"><input type="checkbox" data-alert-all ${n && n === rows.length ? 'checked' : ''} aria-label="Select all"><b>${n ? `${n} selected` : 'Select all'}</b></label><div class="ib-tools"><span>${tools}</span>${alertToolBtn('pick-end', 'Done')}</div>`
    : `<div class="pills" role="group" aria-label="Show">${pill('all', 'All')}${pill('unread', unreadN ? `Unread ${unreadN > 99 ? '99+' : unreadN}` : 'Unread')}${on ? pill('messages', 'Messages') : ''}</div>
      <div class="ib-tools">${(only ? freshTalks : unreadN) ? alertToolBtn('read-all', 'Mark all read', 'read') : ''}${rows.length ? alertToolBtn('pick', 'Select', 'pick') : ''}</div>`;
  const empty = only ? { pic: 'friends', title: 'No messages yet', text: 'Talk about your stocks with someone who follows you back.', label: 'New message', act: 'data-talk-new' }
    : view === 'unread' ? { pic: 'quiet', title: 'All caught up', text: 'You’ve seen everything new.' }
    : accountPlan.user ? { pic: 'quiet', title: 'Nothing here yet', text: `${on ? 'Messages, replies' : 'Replies'}, new followers, gifts and your own price alerts come here.`, label: 'Set a price alert', act: 'data-page="watchlist"' }
    : { pic: 'quiet', title: 'Your inbox comes with an account', text: 'Replies, new followers, gifts and your week in the market. It’s free.', label: 'Create a free account', act: 'data-feed-act="join"' };
  // Under the messages: how to start one, or what they need to do first.
  const gate = only ? DM.gateHtml(DM.ready()) : '', foot = !only || (!n0 && !gate) ? '' : `<div class="ib-foot" ${picking ? 'inert' : ''}>${gate || '<button type="button" data-talk-new class="btn">New message</button>'}</div>`, rule = only ? `<p class="tk-rule">${TALK_RULE}</p>` : '';
  const hint = hasSwiped || picking || !rows.length ? '' : '<p class="fd-end ib-hint">Swipe a row left to delete it, or right to mark it read. Hold one to pick several.</p>';
  const put = (id, html) => { const el = document.getElementById(id); if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; } return el; };
  put('notif-bar', `<div class="ib-bar">${all.length || on ? bar : ''}</div>`); put('ib-dock', tools); document.getElementById('ib-new').classList.toggle('hidden', !on);
  put('notif-asks', asks).inert = picking; put('notif-syndicate', room.html).inert = picking;
  put('notif-list', (n0 ? rows.length ? `<ul class="${picking ? 'is-picking' : ''}">${rows.map(r => r.html()).join('')}</ul>` : '' : only && DM.status() === 'loading' ? skeletonHtml('people', 4)
    : only && DM.status() === 'failed' ? '<div class="blank-note"><p>Your messages didn’t load. Check your connection.</p><button type="button" data-dm-again class="btn">Try again</button></div>' : gate ? '' : `<div class="blank-note">${blankHtml(empty)}</div>`) + hint + foot + rule);
  inboxSwipe?.again();
  const master = document.querySelector('#notif-bar [data-alert-all]'); if (master) master.indeterminate = n > 0 && n < rows.length;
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

// Read or unread, here and (for trade alerts and conversations) on every device. Returns a function that puts things back.
function setAlertsRead(keys, read) {
  const ids = noticeKeys(keys), before = ids.map(id => [id, state.readAlerts.has(id), state.alertReadAt[id]]), chats = window.folioDM.mark(chatKeys(keys), read);
  const sync = () => { StorageEngine.save(); redrawAlerts(); };
  ids.forEach(id => { if (read) markAlertRead(id); else { state.readAlerts.delete(id); delete state.alertReadAt[id]; } });
  if (read) window.folioCI?.markRead(ids); else window.folioCI?.markUnread?.(ids);
  sync();
  return () => {
    before.forEach(([id, was, at]) => { if (was) { state.readAlerts.add(id); if (at) state.alertReadAt[id] = at; } else { state.readAlerts.delete(id); delete state.alertReadAt[id]; } });
    const wasRead = before.filter(b => b[1]).map(b => b[0]), wasUnread = before.filter(b => !b[1]).map(b => b[0]);
    if (wasRead.length) window.folioCI?.markRead(wasRead);
    if (wasUnread.length) window.folioCI?.markUnread?.(wasUnread);
    chats(); sync();
  };
}
// A notice about the member came or went: something new for Foo, a follower, or how the month ended.
function noticesChanged() { renderNotifBadge(); if (state.activeTab === 'inbox') keepFocus(renderInbox); }
// The Inbox and Home, whichever is open, and what's new on both.
function redrawAlerts() { noticesChanged(); drawFeed(); }

// ---- Deleting: off the list at once, with one Undo for everything deleted in a row, and after a few seconds for good ----
// Remembered on this device right away, so closing Folio in between doesn't bring anything back. (A condition that changes comes back as new.)
// Then trade alerts are deleted from the database, and so are conversations (22d-messages.js).
const UNDO_MS = 8000, bin = { keys: new Set(), timer: 0, undo: null };
// The trade behind an alert is remembered too, or it would come back as an older one.
function noteRemoved(ids, yes) {
  const now = new Date().toISOString();
  ids.flatMap(id => id.startsWith('ci-') ? [id, ...window.folioCI.eventsOf(id)] : [id]).forEach(id => { if (yes) state.dismissedAlerts[id] = now; else delete state.dismissedAlerts[id]; });
  StorageEngine.save();
}
window.removeAlerts = function removeAlerts(keys, word = 'Deleted') {
  const ids = noticeKeys(keys).filter(id => !pendingRemoval.has(id)), names = chatKeys(keys); if (!ids.length && !names.length) return;
  clearTimeout(bin.timer); bin.undo?.close?.(); keys.forEach(k => { bin.keys.add(k); alertInbox.sel.delete(k); });
  ids.forEach(id => pendingRemoval.add(id)); noteRemoved(ids, true); window.folioDM.drop(names); redrawAlerts();
  bin.undo = { label: 'Undo', run: undoRemoval }; bin.timer = setTimeout(emptyBin, UNDO_MS + 300);   // by then the Undo is gone
  const n = bin.keys.size; window.showToast(n === 1 ? names.length ? 'Conversation deleted for you.' : `${word}.` : `${n} ${word.toLowerCase()}.`, 'info', bin.undo);
};
function undoRemoval() {
  const keys = [...bin.keys], ids = noticeKeys(keys); clearTimeout(bin.timer); bin.keys.clear();
  ids.forEach(id => pendingRemoval.delete(id)); noteRemoved(ids, false); window.folioDM.drop(chatKeys(keys), false); redrawAlerts();
}
async function emptyBin() {
  const keys = [...bin.keys], ids = noticeKeys(keys); clearTimeout(bin.timer); bin.undo?.close?.(); if (!keys.length) return;
  bin.keys.clear(); noteRemoved(ids, true);   // trades that came in meanwhile, too
  const [ok] = await Promise.all([window.folioCI?.removeAlerts?.(ids) ?? true, ids.length < keys.length && window.folioDM.load(true)]);
  ids.forEach(id => pendingRemoval.delete(id));
  if (!ok) { noteRemoved(ids, false); window.showToast('Couldn’t delete that. Try again.', 'error'); }
  redrawAlerts();
}
// Leaving the page: what's waiting on its Undo is for good now.
window.addEventListener('pagehide', emptyBin);

function bindAlertsInbox() {
  const list = document.getElementById('notif-list'), again = () => keepFocus(renderInbox), sel = alertInbox.sel, pick = (key) => { if (!sel.delete(key)) sel.add(key); again(); };
  // While picking, a row is one big checkbox.
  list.addEventListener('click', (e) => {
    const row = alertInbox.picking && e.target.closest('[data-alert-row]'); if (!row) return;
    e.stopPropagation(); if (!e.target.closest('label')) pick(row.dataset.alertRow);
  });
  document.addEventListener('change', (e) => {
    const c = e.target.closest?.('[data-alert-check]'); if (c) return pick(c.dataset.alertCheck);
    if (e.target.closest?.('[data-alert-all]')) { const keys = [...list.querySelectorAll('[data-alert-row]')].map(r => r.dataset.alertRow); if (sel.size === keys.length) sel.clear(); else keys.forEach(k => sel.add(k)); again(); }
  });
  // With a finger.
  inboxSwipe = swipeRows(list, { rows: '[data-alert-row]', nameOf: (row) => row.dataset.alertRow, off: () => alertInbox.picking,
    offers(row) {
      const key = row.dataset.alertRow, isNew = row.classList.contains('is-new');
      const does = (label, k, cls, leaves, run) => ({ label, icon: alertIcon(k), cls, leaves, run() { if (!hasSwiped) { hasSwiped = true; try { localStorage.setItem('folio_swiped', '1'); } catch { /* storage is off */ } } run(); } });
      return { left: does('Delete', 'trash', 'is-delete', true, () => window.removeAlerts([key])), right: row.matches('.is-open:not(.is-new)') ? null : does(isNew ? 'Read' : 'Unread', isNew ? 'read' : 'unread', 'is-mark', isNew && alertInbox.view === 'unread', () => setAlertsRead([key], isNew)) };
    },
    held(row) { alertInbox.picking = true; sel.add(row.dataset.alertRow); again(); } });
  document.addEventListener('click', (e) => {
    const f = e.target.closest('[data-alert-view]');
    if (f) {   // the messages have an address of their own
      alertInbox.view = f.dataset.alertView; again(); if (location.hash === routeFor('inbox')) return;
      writeRoute('inbox', false); return trackPageView(visitPath('inbox'));
    }
    const o = e.target.closest('[data-alert-open]'); if (o) return window.handleNotifAction(o.dataset.alertOpen, o.dataset.tab);
    const b = e.target.closest('[data-alert-act]');
    if (!b) return;
    const keys = [...sel], done = () => { sel.clear(); alertInbox.picking = false; }, markSome = (read) => { done(); const undo = setAlertsRead(keys, read); window.showToast(`${keys.length === 1 ? 'Marked' : `${keys.length} marked`} ${read ? 'read' : 'unread'}.`, 'info', { label: 'Undo', run: undo }); };
    switch (b.dataset.alertAct) {
      case 'pick': alertInbox.picking = true; return again();
      case 'pick-end': done(); return again();
      case 'no-push': window.folioPush.noOffer(); return drawAlertNotes();
      case 'read-one': return void setAlertsRead([b.dataset.id], true);
      case 'unread-one': return void setAlertsRead([b.dataset.id], false);
      case 'remove-one': return window.removeAlerts([b.dataset.id], list.contains(b) ? 'Deleted' : 'Removed');
      case 'read-sel': return markSome(true);
      case 'unread-sel': return markSome(false);
      case 'remove-sel': done(); return window.removeAlerts(keys);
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
