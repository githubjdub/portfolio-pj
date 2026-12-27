// ---- The weekly recap by email or as a notification: the offer under the recap itself, and the switches in Profile ----
// Off until a member turns it on. It goes out on Saturdays from 9 in the morning where they are (recaps_due), so this device's time zone goes
// along with the choice. Email is offered once Folio can send it. On a database without my_recap none of this shows.
window.folioRecap = (() => {
  const NO = 'folio_recap_no', ADDRESS = `${SUPABASE_URL}/functions/v1/weekly-recap`;
  const WAY = { email: { ask: 'Email me', by: 'by email', off: 'Weekly recap emails are off.' }, push: { ask: 'Notify me', by: 'as a notification', off: 'Weekly recap notifications are off.' } };
  // data: { email, push, tz, phones, can_email, can_push }. busy: being saved. note: why a notification can't reach this device.
  // chose: turned on since the page opened, so the recap says when the next one comes. no: they said no thanks.
  // open: Profile was opened for these switches before they were known.
  const R = { uid: null, data: null, at: 0, ask: null, busy: false, note: '', chose: false, no: false, open: false };
  const me = () => accountPlan.user?.id || null, mine = () => R.uid === me() ? R.data : null, ways = (d) => ['email', 'push'].filter(how => d[`can_${how}`] || d[how]);
  const rpc = (name, args) => supabaseClient.rpc(name, args).then(r => r, (error) => ({ error }));
  const zone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { return null; } };
  const settings = () => { R.open = !mine(); window.openProfileCard(mine() ? 'prof-recap' : 'profile-account-card'); };
  const saidNo = () => { try { return R.no || Boolean(localStorage.getItem(NO)); } catch { return R.no; } };

  function load(force = false) {
    const id = me(); if (!id || !supabaseClient) return;
    if (R.uid !== id) Object.assign(R, { uid: id, data: null, at: 0, ask: null, busy: false, note: '', chose: false });
    if (R.ask || (!force && (R.data || Date.now() - R.at < 60e3))) return;
    const ask = R.ask = rpc('my_recap').then(({ data }) => {
      if (R.ask !== ask) return;
      Object.assign(R, { ask: null, at: Date.now() }); if (!data) return;
      R.data = data; paint();
      if (R.open) { R.open = false; if (state.activeTab === 'profile') window.openProfileCard('prof-recap'); }
      if ((data.email || data.push) && zone() && data.tz !== zone()) rpc('set_my_recap', { p_tz: zone() });   // they've moved, or are away
    });
  }
  // Under the recap on the Overview and in Profile, wherever they're on screen. When the button that was pressed goes, the focus moves next to it.
  function paint() {
    const held = document.activeElement?.closest?.('button[data-recap]'); window.folioMonth.draw(); row();
    if (held && !held.isConnected) (held.closest('.wk-news') ? document.querySelector('.wk-news button') : [...document.querySelectorAll('#prof-recap input[data-recap="push"], [data-recap-row] input[data-recap="push"]')].find(i => i.offsetParent))?.focus({ preventScroll: true });
  }

  // The next one: Saturday at 9 where they are, and never before Friday's closing prices are in.
  function next(now = new Date()) {
    const d = new Date(now); d.setDate(d.getDate() + 6 - d.getDay()); d.setHours(9, 0, 0, 0);
    if (now >= Math.max(d, Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 1))) d.setDate(d.getDate() + 7);
    return d.toDateString() === now.toDateString() ? 'today' : d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  }

  // ---- under the recap: an offer until it's on or they say no, then once when it comes ----
  function strip() {
    load(); const d = mine(), can = d ? ways(d) : [], on = can.filter(how => d[how]), off = can.filter(how => !d[how]);
    if (!can.length || (on.length ? !R.chose : saidNo())) return '';
    const by = (list, word) => capital(list.map(how => WAY[how].by).join(` ${word} `)), title = on.length ? 'Your week comes every Saturday' : 'Get your week every Saturday';
    const text = R.note || (on.length ? `${by(on, 'and')}. The next one is ${next()}.` : `${by(off, 'or')}. One a week, nothing else.`);
    return `<div class="wk-news"><img src="avatar/items/one/hand-newspaper.webp?v=16" alt="" width="40" height="40" decoding="async" /><div><b>${title}</b><span role="status">${escapeHtml(text)}</span></div>
      <div class="wk-news-acts">${off.map(how => `<button type="button" data-recap="${how}" class="btn btn-sm"${R.busy ? ' aria-disabled="true"' : ''}>${WAY[how].ask}${on.length ? ' too' : ''}</button>`).join('')}${on.length ? '<button type="button" data-recap="settings" class="btn btn-sm">Change</button>' : ''}</div>
      <button type="button" data-recap="no" class="wk-x" aria-label="${on.length ? 'Close' : 'No thanks'}" title="${on.length ? 'Close' : 'No thanks'}">×</button></div>`;
  }

  // ---- in Profile and Alert settings: one switch each ----
  function row() {
    load(); const d = mine(), can = d ? ways(d) : [];
    document.querySelectorAll('#prof-recap, [data-recap-row]').forEach(el => {
      el.classList.toggle('hidden', !can.length); if (!can.length) return;
      if (!el.childElementCount) el.innerHTML = `<div class="font-semibold text-slate-900 dark:text-white">Weekly recap</div><div class="fx-muted mt-0.5">How your week went next to the S&amp;P 500, every Saturday morning.</div>
        ${can.map(how => `<label class="flex items-center justify-between gap-3 mt-2.5 cursor-pointer"><span>${capital(WAY[how].by)}</span><input type="checkbox" data-recap="${how}" /></label>`).join('')}<p role="status" class="fx-muted mt-2 empty:hidden"></p>`;
      el.querySelectorAll('input').forEach(i => { i.checked = R.busy === i.dataset.recap ? i.checked : Boolean(d[i.dataset.recap]); });
      const said = el.querySelector('p'), none = d.push && !d.phones; said.textContent = R.note || (none ? 'No device gets notifications yet. ' : '');
      if (none && !R.note) said.insertAdjacentHTML('beforeend', '<button type="button" data-recap="here" class="fx-link">Turn them on here</button>');
    });
  }

  // ---- choosing ----
  async function pick(how, want, toast) {
    const id = me(), d = mine(); if (!d || R.busy) return row();
    Object.assign(R, { busy: how, note: '' }); paint();
    if (how === 'push' && want && !d.phones) R.note = await window.folioPush.forRecap();   // a device that already gets notifications is enough
    if (!R.note) {
      const { data, error } = await rpc('set_my_recap', { [`p_${how}`]: want, p_tz: zone() });
      if (R.uid !== id) return;
      if (data) {
        R.data = data; if (want) R.chose = true;
        if (toast) window.showToast(!want ? WAY[how].off : viewTransactions('all').some(t => t.date) ? `On. The next one is ${next()}.` : 'On. It starts once you’ve added a trade with its date.');
      } else { console.warn('Weekly recap:', error?.message); window.showToast('That didn’t save. Check your connection and try again.', 'error'); }
    }
    R.busy = false; paint();
  }
  document.addEventListener('click', (e) => {
    const how = e.target.closest?.('button[data-recap]')?.dataset.recap; if (!how) return;
    if (how === 'settings') return settings();
    if (how === 'no') { if (!R.chose) { R.no = true; try { localStorage.setItem(NO, '1'); } catch { /* storage is off */ } } Object.assign(R, { chose: false, note: '' }); paint(); return document.querySelector('#ov-foo button')?.focus({ preventScroll: true }); }
    pick(how === 'here' ? 'push' : how, true, how === 'here');
  });
  document.addEventListener('change', (e) => { if (e.target.matches?.('input[data-recap]')) pick(e.target.dataset.recap, e.target.checked, true); });

  // ---- "Turn it off" at the bottom of the email: ?recap-off=<member>.<signature>, which also works without logging in ----
  document.addEventListener('DOMContentLoaded', async () => {
    const q = new URLSearchParams(location.search), mark = q.get('recap-off'); if (!mark) return;
    q.delete('recap-off'); try { history.replaceState(null, '', `${location.pathname}${String(q) && `?${q}`}${location.hash}`); } catch { /* file:// previews */ }
    const [u, t] = [mark.slice(0, 36), mark.slice(37)], res = await fetch(`${ADDRESS}?u=${encodeURIComponent(u)}&t=${encodeURIComponent(t)}`, { method: 'POST' }).then(r => r.ok ? 'off' : r.status < 500 ? 'wrong' : '', () => '');
    window.showToast({ off: 'Weekly recap emails are off. You can turn them on again on your Profile.', wrong: 'That link didn’t work. You can turn the weekly recap off on your Profile.' }[res] || 'That didn’t go through. Check your connection and open the link again.', res === 'off' ? 'info' : 'error');
    if (accountPlan.user) { load(true); settings(); }
  });

  return {
    // Asked for early, so the offer is there together with the recap. Someone who came from the recap but isn't logged in here is asked to.
    auth(user) { if (user) { if (state.activeTab === 'you' && window.folioWeek.due()) load(); } else if (window.folioWeek.wanted()) window.openAuthModal('login'); },
    // A link in the email or the notification. "Email settings" goes to Profile, to these switches.
    came() { const to = location.hash.slice(2).split('?')[0]; window.folioWeek.show(['you', 'top-holdings'].includes(to)); if (to === 'profile') setTimeout(settings); },
    load, strip, row, next
  };
})();
