// ---- The windows around a conversation: who to write to, what to share, and a report ----

// "New message": the people who follow each other, and what the member has in common with them.
async function pickPerson() {
  const D = window.folioDM, d = folioDialog('New message', `<h2 class="mo-h">New message</h2><div class="tk-to">${skeletonHtml('people', 4)}</div><p class="tk-rule">${TALK_RULE}</p>`, 'tk-win'), el = d.querySelector('.tk-to');
  if (D.ready() !== 'ok') { el.innerHTML = D.gateHtml(D.ready()); el.addEventListener('click', (e) => { if (e.target.closest('button')) d.close(); }); return; }
  const { data, error } = await D.rpc('dm_people');
  if (!d.isConnected) return;
  if (!data) { el.innerHTML = `<p class="mo-p">${escapeHtml(D.why(error))}</p>`; return; }
  if (!data.length) { el.innerHTML = `<div class="blank-note">${blankHtml({ pic: 'friends', title: 'Nobody yet', text: 'You can write to people once you follow each other. Follow someone whose portfolio you like, and they may follow you back.', label: 'Find people', act: 'data-page="search" data-mo-close' })}</div>`; return; }
  el.innerHTML = `${data.length > 8 ? '<input type="search" class="fx-input" placeholder="Find someone" aria-label="Find someone" autocomplete="off" />' : ''}<div class="rows"></div>`;
  const list = el.querySelector('.rows'), find = el.querySelector('input'), paint = () => {
    const q = (find?.value || '').trim().toLowerCase().replace(/^@/, ''), shown = data.filter(p => !q || p.u.includes(q) || (p.name || '').toLowerCase().includes(q));
    list.innerHTML = shown.map(p => { const both = D.bothOwn(p.u); return `<button type="button" data-to="${escapeHtml(p.u)}" class="is-plain"><span class="fd-pic fd-face">${avatarImg(p.u, 'w-full h-full')}</span><span><b>${escapeHtml(p.name || `@${p.u}`)}</b><small>${escapeHtml(both.length ? `You both own ${andMore(both)}` : p.name ? `@${p.u}` : 'You follow each other')}</small></span></button>`; }).join('')
      || '<p class="mo-p py-4">Nobody by that name follows you back.</p>';
  };
  paint(); find?.addEventListener('input', paint); D.askBoth(data.map(p => p.u)).then(() => { if (d.isConnected) keepFocus(paint); });
  list.addEventListener('click', (e) => { const u = e.target.closest('[data-to]')?.dataset.to; if (u) { d.close(); D.open(u); } });
}

// "Share a stock or a trade": their latest trades, their stocks, or any other one. It waits above the field until the message is sent.
function shareWindow(t) {
  const good = (x) => /^[A-Z0-9^][A-Z0-9.^=-]{0,11}$/.test(x), once = new Set(), mine = !window.isExamplePortfolio();
  const trades = !mine ? [] : recentTrades('all').filter(x => { const k = `${x.t} ${x.s} ${x.d}`; return good(x.t) && x.d <= TODAY_STR && !once.has(k) && once.add(k); }).slice(0, 5);
  const own = !mine ? [] : computePortfolio(null, 'all').openHoldings.filter(h => good(h.ticker)).sort((a, b) => b.marketValue - a.marketValue).slice(0, 16);
  const d = folioDialog('Share a stock or a trade', `<h2 class="mo-h">Share a stock or a trade</h2><p class="mo-p">They see the stock, whether you bought or sold, and the day. Never how much.</p>
    <div class="tk-find"><input type="search" class="fx-input" placeholder="Search any stock" aria-label="Search any stock" autocomplete="off" /><div class="ac-list hidden"></div></div>
    ${trades.length ? `<h3>Your latest trades</h3><div class="rows">${trades.map(x => `<button type="button" class="is-plain" data-s="${x.s}" data-d="${x.d}" data-t="${escapeHtml(x.t)}">${tickHtml(x.t)}<span><b>You ${x.s === 'sell' ? 'sold' : 'bought'} ${escapeHtml(x.t)}</b><small>${escapeHtml(nearDay(x.d))}</small></span></button>`).join('')}</div>` : ''}
    ${own.length ? `<h3>Stocks you own</h3><div class="find-chips">${own.map(h => `<button type="button" class="fx-chip" data-t="${escapeHtml(h.ticker)}">${escapeHtml(h.ticker)}</button>`).join('')}</div>` : ''}`, 'tk-win');
  const share = (s) => { if (!good(s.t)) return; d.close(); t.share = s; if (talkOpen(t)) { drawTalk(); talkBox().querySelector('.tk-field')?.focus({ preventScroll: true }); } };
  if (deskTalk.matches) d.querySelector('input').focus();
  bindStockAutocomplete({ inputEl: d.querySelector('input'), dropdownEl: d.querySelector('.ac-list'), onSelect: (s) => share({ k: 'stock', t: s.toUpperCase() }) });
  d.addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (b) share(b.dataset.d ? { k: 'trade', t: b.dataset.t, s: b.dataset.s, d: b.dataset.d } : { k: 'stock', t: b.dataset.t }); });
}

// One message, or the last ones they wrote. The person isn't told, and only what's reported leaves the conversation.
async function reportTalk(t, m = null) {
  const D = window.folioDM, name = escapeHtml(talkName(t)), said = { why: 'spam', note: '', block: false };
  const opt = (k, l) => `<label class="flex items-center gap-2 py-1.5 cursor-pointer"><input type="radio" name="tk-why" value="${k}" ${k === said.why ? 'checked' : ''} /> ${l}</label>`;
  const note = (e) => { if (e.target.name === 'tk-why') said.why = e.target.value; else if (e.target.name === 'tk-note') said.note = e.target.value.trim(); else if (e.target.name === 'tk-block') said.block = e.target.checked; };
  document.addEventListener('input', note);
  const ok = await window.folioAsk({ title: m ? 'Report this message' : `Report ${name}`, confirm: 'Report', tone: 'danger',
    body: `<p>The Folio team sees ${m ? 'this message' : 'the last 10 messages they wrote to you'}, nothing else. ${name} won’t know it was you.</p><div class="mt-2">${opt('spam', 'Spam or advertising')}${opt('abuse', 'Hateful or harassing')}${opt('scam', 'A scam, or asks for money or passwords')}${opt('other', 'Something else')}</div>
      <textarea name="tk-note" rows="2" maxlength="500" class="fx-input mt-2" aria-label="Anything we should know" placeholder="Anything we should know? (optional)"></textarea>
      ${t.gate === 'blocked' ? '' : '<label class="flex items-center gap-2 mt-3 cursor-pointer"><input type="checkbox" name="tk-block" /> Block them too</label>'}` });
  document.removeEventListener('input', note);
  if (!ok) return;
  const { error } = await D.rpc('dm_report', { p_name: t.u, p_reason: said.why, p_note: said.note || null, p_message: m?.id ?? null });
  if (error) return window.showToast(D.why(error), 'error');
  window.showToast('Thanks. The Folio team will take a look.', 'success');
  if (said.block) D.block(t.u, true, talkName(t), true);
}
