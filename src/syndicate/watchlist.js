// ---- The watchlist: stocks, funds and members of Congress everyone keeps an eye on, each with a reason ----
// Everyone can pin, up to 20 in all. A pin says what to watch, not what to buy.
// add: '' (closed), 'find' (looking for something) or 'why' (found: pick, and the reason for it).
const synPin = { add: '', pick: null, why: '', busy: false }, SYN_PINS = 20;
const synKinds = { members: null, asked: false };   // members of Congress, to search in. The funds are already in hf.list

const synPinPic = (p) => p.kind === 'stock' ? tickHtml(p.key) : synTile(p.kind === 'fund' ? 'fund' : 'dome');
const synPinName = (p) => p.label || (p.kind === 'stock' ? getMeta(p.key).name || p.key : p.key);

// The list changes on its own; the box to add one stays as it is while they type in it.
function drawSynWatch(s) {
  const el = synEl('sy-watch');
  if (!el.firstChild) el.innerHTML = '<div class="sy-h"><h2>Watchlist</h2><button type="button" data-syn="pin" class="btn"></button></div><div id="sy-add"></div><div id="sy-pins"></div>';
  const open = Boolean(synPin.add), but = el.querySelector('[data-syn="pin"]');
  talkPut(but, open ? 'Cancel' : `${lineIcon('pin')}Pin`); but.setAttribute('aria-expanded', String(open)); but.disabled = synPin.busy;
  drawSynAdd(); talkPut(synEl('sy-pins'), synPinsHtml(s));
}
function synPinsHtml(s) {
  const pins = s.pins || [];
  if (!pins.length) return `<p class="sy-p">Nothing pinned yet. Pin a stock, a fund or a member of Congress, and say why you’re watching.</p>`;
  return `<ul class="sy-pins">${pins.map(p => {
    const mine = p.u === accountPlan.username, name = escapeHtml(synPinName(p)), own = p.kind === 'stock' ? synOwners(s, p.key) : p.kind === 'fund' ? 'A fund, updated every quarter.' : 'Trades are reported to Congress.';
    const open = p.kind === 'stock' ? `data-feed-stock="${escapeHtml(p.key)}"` : p.kind === 'fund' ? `data-beat="${escapeHtml(p.key)}"` : `data-ci-member="${escapeHtml(p.key)}" data-ci-name="${escapeHtml(p.label || '')}"`;
    const can = [mine || SYN.leads() ? `<button type="button" role="menuitem" data-syn="pin-why" data-id="${p.id}">${p.why ? 'Change the reason' : 'Add a reason'}</button>` : '', mine || s.role !== 'member' ? `<button type="button" role="menuitem" data-syn="pin-off" data-id="${p.id}">Take it off</button>` : ''].join('');
    return `<li><button type="button" ${open} class="sy-pin">${synPinPic(p)}<span><b>${name}</b>${p.why ? `<span>${escapeHtml(p.why)}</span>` : ''}<small>Pinned by ${mine ? 'you' : escapeHtml(SYN.nameOf(p.u))}. ${escapeHtml(own)}</small></span></button>${can && `<span class="sy-more"><button type="button" data-dots aria-haspopup="menu" aria-expanded="false" aria-label="More about ${name}" class="round-btn">${lineIcon('dots')}</button><span role="menu" class="cm-menu cm-menu-left hidden">${can}</span></span>`}</li>`;
  }).join('')}</ul><p class="sy-fine">${pins.length > 10 ? `${pins.length} of ${SYN_PINS}. ` : ''}A pin says what to watch, not what to buy.</p>`;
}
// "You and Theo own it.", of those who show what they own.
function synOwners(s, ticker) {
  const who = [...(talkOwns(ticker) ? ['You'] : []), ...(s.owners?.[ticker] || []).map(u => SYN.nameOf(u))];
  return who.length ? `${andMore(who)} ${who.length > 1 || who[0] === 'You' ? 'own' : 'owns'} it.` : '';
}

// ---- Adding one ----
function drawSynAdd() {
  const el = synEl('sy-add'), key = `${synPin.add}|${synPin.pick ? `${synPin.pick.kind}${synPin.pick.key}` : ''}`;
  if (el.dataset.key === key) return void el.querySelectorAll('button').forEach(b => { b.disabled = synPin.busy; });
  el.dataset.key = key;
  if (synPin.add === 'find') {
    const own = window.isExamplePortfolio() ? [] : computePortfolio(null, 'all').openHoldings.filter(h => /^[A-Z0-9^][A-Z0-9.^=-]{0,11}$/.test(h.ticker)).sort((a, b) => b.marketValue - a.marketValue).map(h => h.ticker).filter(t => !(SYN.get().pins || []).some(p => p.kind === 'stock' && p.key === t)).slice(0, 8);
    el.innerHTML = `<div class="sy-box"><div class="tk-find"><input type="search" class="fx-input" placeholder="Stock, fund or member of Congress" aria-label="What to watch" autocomplete="off" /><div class="ac-list hidden"></div></div>
      ${own.length ? `<p class="sy-fine">From what you own</p><div class="find-chips">${own.map(t => `<button type="button" class="fx-chip font-mono" data-syn-own="${escapeHtml(t)}">${escapeHtml(t)}</button>`).join('')}</div>` : ''}</div>`;
    const field = el.querySelector('input'); synFind(field, el.querySelector('.ac-list')); field.focus({ preventScroll: true });
  } else if (synPin.add === 'why') {
    const p = synPin.pick;
    el.innerHTML = `<form class="sy-box"><div class="sy-pin">${synPinPic(p)}<span><b>${escapeHtml(synPinName(p))}</b></span></div><label for="sy-why" class="sy-label">Why are you watching? <span>Optional</span></label>
      <textarea id="sy-why" class="fx-input" rows="2" maxlength="140" placeholder="What would change your mind?">${escapeHtml(synPin.why)}</textarea><p role="alert" class="ck-say"></p><button type="submit" class="btn btn-main">${p.id ? 'Save' : 'Pin it'}</button></form>`;
    el.querySelector('textarea').focus({ preventScroll: true });
  } else el.innerHTML = '';
}
// Stocks from the usual search; funds and members of Congress under "In Folio".
function synFind(field, list) {
  const pick = (kind, key, label) => { Object.assign(synPin, { add: 'why', pick: { kind, key, label }, why: '' }); drawSynWatch(SYN.get()); };
  hfLoadList();
  if (!synKinds.asked && supabaseClient) { synKinds.asked = true; supabaseClient.from('congress_members').select('bioguide,name,chamber,state,party').order('last_name').limit(1000).then(({ data }) => { synKinds.members = data; synKinds.asked = Boolean(data); }, () => { synKinds.asked = false; }); }
  bindStockAutocomplete({ inputEl: field, dropdownEl: list, onSelect: (t) => pick('stock', t.toUpperCase()), findPlaces: (typed) => {
    const q = typed.toLowerCase().trim(); if (q.length < 2) return [];
    const fits = (...names) => names.some(n => (n || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).some((w, i, all) => all.slice(i).join(' ').startsWith(q)));
    const funds = (hf.list || []).filter(f => fits(f.name, f.manager)).slice(0, 4).map(f => ({ icon: lineIcon('fund'), name: escapeHtml(f.name), says: f.manager ? `Fund, ${f.manager}` : 'Fund', run: () => pick('fund', f.key, f.name) }));
    const people = (synKinds.members || []).filter(m => fits(m.name)).slice(0, 4).map(m => ({ icon: lineIcon('dome'), name: escapeHtml(m.name), says: `${m.chamber === 'senate' ? 'Senator' : 'Representative'}, ${m.state}`, run: () => pick('congress', m.bioguide, m.name) }));
    return [...funds, ...people].slice(0, 6);
  } });
}
async function synPinSave(form) {
  if (synPin.busy) return;
  const p = synPin.pick, why = form.querySelector('textarea').value.trim(), say = form.querySelector('.ck-say');
  synPin.busy = true; synPin.why = why; say.textContent = ''; drawSynAdd();
  const { error } = await SYN.act('syndicate_pin', { p_kind: p.kind, p_key: p.key, p_why: why });
  synPin.busy = false;
  if (error) { drawSynAdd(); say.textContent = SYN.why(error); return; }
  synPinShut(); window.showToast(p.id ? 'Saved.' : `${synPinName(p)} is on your watchlist.`, 'success');
}
function synPinShut() { Object.assign(synPin, { add: '', pick: null, why: '' }); if (synEl('sy-watch')) drawSynWatch(SYN.get()); }
// Takes it off, and puts it back if they change their mind.
async function synPinOff(id) {
  const p = (SYN.get().pins || []).find(x => x.id === id); if (!p) return;
  const { error } = await SYN.act('syndicate_unpin', { p_id: id });
  if (error) return synFailed(error);
  const back = p.u === accountPlan.username && { label: 'Undo', run: () => SYN.act('syndicate_pin', { p_kind: p.kind, p_key: p.key, p_why: p.why || '' }).then(({ error: e }) => e && synFailed(e)) };
  window.showToast(`${synPinName(p)} is off your watchlist.`, 'info', back || undefined);
}
