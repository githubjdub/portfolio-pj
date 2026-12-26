// ---- The monthly check-in: is this still what you own? Then how the month went, and a few Coins ----
// check_in() pays once a month. It asks whether the list is current and never rewards buying or selling.
function openCheckIn() {
  const M = window.folioMonth, c = M.check(); if (!c) return;
  const name = fullMonth(c.month), month = checkedMonth(), d = monthDialog(`${name} check-in`, ''), box = d.querySelector('.mo-in');
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-ck]')?.dataset.ck; if (b === 'yes') return confirm(e.target.closest('button')); if (b === 'fix') { d.close(); window.switchTab('transactions'); window.scrollTo(0, 0); window.showToast('Update your trades, then check in from the Overview.'); } else if (b) { d.close(); M.open(b); } });
  const show = async (done) => { box.innerHTML = checkedHtml(done, null); const x = await month; if (d.open) box.innerHTML = checkedHtml(done, x); };
  if (c.done) return show(c);
  const held = computePortfolio(null, 'all').openHoldings.sort((a, b) => b.marketValue - a.marketValue), some = held.slice(0, held.length > 7 ? 6 : 7), more = held.length - some.length;
  const last = state.transactions.reduce((m, t) => t.date > m ? t.date : m, '');
  box.innerHTML = `<h2 class="mo-h">${name} check-in</h2><p class="mo-p">Is this still what you own?</p>
    <ul class="ck-list">${some.map(h => `<li><b>${escapeHtml(h.ticker)}</b><span>${escapeHtml(h.name)}</span><i>${fmtNum(h.shares)} share${h.shares === 1 ? '' : 's'}</i></li>`).join('')}${more ? `<li class="is-more">and ${fmtCount(more)} more</li>` : ''}</ul>
    ${last ? `<p class="fx-muted">The newest trade here is from ${fullDate(last)}.</p>` : ''}
    <p data-ck-say role="alert" class="ck-say"></p>
    <div class="mo-acts"><button type="button" data-ck="yes" class="btn btn-main btn-md">Yes, that’s everything</button><button type="button" data-ck="fix" class="btn btn-md">Something changed</button></div>
    ${c.coins ? `<p class="ck-pay">${coinIcon('w-4 h-4')}${fmtCount(c.coins)} Coins for checking in${c.run ? `. ${fmtCount(c.run)} month${c.run === 1 ? '' : 's'} in a row so far` : ''}.</p>` : ''}`;
  box.querySelector('[data-ck="yes"]').focus({ preventScroll: true });
  async function confirm(yes) {
    const say = box.querySelector('[data-ck-say]'); say.textContent = ''; yes.disabled = true; yes.textContent = 'Checking in…';
    await Promise.resolve(window.cloudSync.flush()).catch(() => {});   // the list being confirmed is the saved one
    const { data, error } = await supabaseClient.rpc('check_in').then(r => r, (err) => ({ error: err }));
    if (error || !data) { yes.disabled = false; yes.textContent = 'Yes, that’s everything'; say.textContent = error?.code === 'P0001' && error.hint ? error.hint : 'That didn’t go through. Check your connection and try again.'; return; }
    show(data); M.checked(data); if (data.got) refreshCoins(true);
  }
}
// The month to look back on: the last full one during the first two weeks, then the running one. Worked out in this browser.
async function checkedMonth() {
  const M = window.folioMonth, now = TODAY_STR.slice(0, 7), full = Number(TODAY_STR.slice(8)) <= 14, ym = full ? M.addMonths(now, -1) : now;
  const line = await M.ownLine(); return { ym, full, ...(line && M.monthOf(line.pts, ym)) };
}
// x: that month's returns; null while they're being worked out.
function checkedHtml(c, x) {
  const M = window.folioMonth, p = M.prize(), r = M.rival(), duel = x && M.duel()?.months.find(e => e.m === x.ym), has = Number.isFinite(x?.p), beat = has && r1(x.p) > r1(x.b);
  const row = (label, value, cls = '', act = '') => act ? `<li><button type="button" data-ck="${act}"><span>${label}</span><b class="${cls}">${value}</b></button></li>` : `<li><span>${label}</span><b class="${cls}">${value}</b></li>`;
  const up = (v) => v >= 0 ? 'fx-up' : 'fx-down';
  return `<div class="ck-top">${fooPic(beat ? 'trophy' : 'hello')}<div><h2 class="mo-h">You’re checked in</h2>
      ${c.got ? `<p class="ck-got">${coinIcon('w-5 h-5')}+${fmtCount(c.got)} Coins</p>` : ''}${c.run > 1 ? `<p class="mo-p">${fmtCount(c.run)} months in a row.</p>` : `<p class="mo-p">See you in ${fullMonth(M.addMonths(c.month, 1))}.</p>`}</div></div>
    <h3 class="sec-title">${x ? `Your ${fullMonth(x.ym)}${x.full ? '' : ' so far'}` : 'Your month'}</h3>
    <ul class="ck-rows">${!x ? '<li><span class="fx-muted">Working it out…</span></li>' : has ? row('You', signPct(x.p), up(x.p)) + row('S&amp;P 500', signPct(x.b)) : '<li><span class="fx-muted">Shows up once your trades cover a full month.</span></li>'}
      ${duel ? row(`${escapeHtml(r.name)}, your rival`, `${duel.est ? '≈' : ''}${signPct(duel.them)}`, '', 'rival') : ''}${SHOW_RANKS && p?.place ? row('Your place on the leaderboard', `#${fmtCount(p.place)} of ${fmtCount(p.total)}`, '', 'board') : ''}</ul>
    ${beat ? '<p class="mo-p">Ahead of the S&amp;P 500. Nicely done.</p>' : ''}
    <div class="mo-acts"><button type="button" data-mo-close class="btn btn-main btn-md">Done</button></div>`;
}
