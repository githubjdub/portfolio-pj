// ---- "Review my week": what happened, what changed, and one question to sit with. Finishing it counts toward the Look Back badge ----
// It's a look back, never a to-do: nothing here suggests a trade, and a week without one is as good as any other.
function openWeekReview() {
  const R = window.folioWeek, w = R.now(); if (!w || w === 'wait') return;
  const friday = w.days[4].d, trades = viewTransactions('all').filter(t => !t.dateUnknown && t.date >= w.from && t.date <= friday && t.ticker), up = (v) => v >= 0 ? 'fx-up' : 'fx-down';
  const row = (label, value, cls = '') => `<li><span>${label}</span><b class="${cls}">${value}</b></li>`, names = (side) => [...new Set(trades.filter(t => (t.action === 'Sell') === side).map(t => t.ticker.toUpperCase().trim()))];
  const some = (l) => escapeHtml(l.length > 4 ? `${l.slice(0, 3).join(', ')} and ${l.length - 3} more` : l.join(', ')), bought = names(false), sold = names(true);
  const d = folioDialog('Your week in review', `<h2 class="mo-h">Your week in review</h2><p class="mo-p">${weekSpan(w.from, friday)}</p>
    <section class="rv"><h3 class="sec-title">What happened</h3><ul class="ck-rows">${row('You', signPct(w.p, 2), up(w.p))}${row('S&amp;P 500', signPct(w.b, 2))}
      ${w.best ? row('Best holding', `${escapeHtml(w.best.t)} ${signPct(w.best.p)}`) : ''}${w.worst ? row('Weakest holding', `${escapeHtml(w.worst.t)} ${signPct(w.worst.p)}`) : ''}</ul></section>
    <section class="rv"><h3 class="sec-title">What you changed</h3>${trades.length ? `<ul class="ck-rows">${bought.length ? row('Bought', some(bought)) : ''}${sold.length ? row('Sold', some(sold)) : ''}</ul>` : '<p class="mo-p">No trades dated this week. A quiet week counts too.</p>'}</section>
    <section class="cp-ask"><b>One question</b>${reviewQuestion(w, trades)}</section>
    <section class="rv hidden" data-rv-posts></section>
    <p data-rv-say role="alert" class="ck-say"></p>
    <div class="mo-acts"><button type="button" data-rv="done" class="btn btn-main btn-md">Done</button></div>
    <p class="cp-note">Only you see your review. This isn’t advice.</p>`, 'rv-win');
  const box = d.querySelector('.mo-in');
  reviewSavedPosts(box.querySelector('[data-rv-posts]'));
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-rv]'); if (!b) return;
    if (b.dataset.rv === 'post') { d.close(); return window.openPost(b.dataset.id); }
    if (b.dataset.rv === 'notes') { d.close(); return window.openStock(b.dataset.symbol, { notes: true }); }
    if (b.dataset.rv === 'item') { d.close(); return window.openItem('eyewear', 'reading_navy'); }
    const say = box.querySelector('[data-rv-say]'); b.disabled = true; say.textContent = '';
    const { data, error } = await R.reviewed(); b.disabled = false; if (!d.open) return;
    if (error) { say.textContent = error.code === 'P0001' && error.hint ? error.hint : 'That didn’t save. Check your connection and try again.'; return; }
    box.innerHTML = reviewDoneHtml(data); box.querySelector('.btn-main').focus({ preventScroll: true });
  });
}
// A question the numbers raise, the most telling first. The same week always asks the same one.
function reviewQuestion(w, trades) {
  const held = computePortfolio(null, 'all').openHoldings.filter(h => h.weight > 0).sort((a, b) => b.weight - a.weight), big = held[0], gap = w.p - w.b;
  const first = trades.find(t => t.action !== 'Sell'), sold = trades.find(t => t.action === 'Sell'), t = (x) => escapeHtml(x.toUpperCase().trim());
  if (big?.weight >= 25 && held.length > 1) return `${t(big.ticker)} is ${pctTxt(big.weight)} of your portfolio. Is that what you intended?`;
  if (first) return `You bought ${t(first.ticker)} this week. In one sentence, why do you own it?`;
  if (sold) return `You sold ${t(sold.ticker)} this week. Would you make the same call today?`;
  if (Math.abs(gap) >= 1.5 && w.best && w.worst) return `You moved ${fmtPoints(Math.abs(gap))} ${gap > 0 ? 'more' : 'less'} than the S&amp;P 500. Do you know which holding did that?`;
  if (big && held.length > 1) return `${t(big.ticker)} is your biggest holding, at ${pctTxt(big.weight)}. What would have to happen for you to change your mind about it?`;
  return 'If you started over today, would you build the same portfolio?';
}
// x: { n, need }, how many weeks they've looked back on and how many bring the glasses.
function reviewDoneHtml({ n, need }) {
  const got = n >= need, left = need - n;
  return `<div class="rv-done">${got && n === need ? `<img class="rv-item" src="avatar/items/one/eyewear-reading_navy.webp?v=17" alt="Navy reading glasses" width="160" height="160" />` : `<span class="rv-foo">${fooPic('hello')}</span>`}<h2 class="mo-h">${got && n === need ? 'You earned Foo’s reading glasses' : 'That’s your week, looked back on'}</h2>
    ${got ? `<p class="mo-p">${n === need ? 'Three weekly reviews done. They’re yours to keep.' : `${fmtCount(n)} weekly reviews so far.`}</p>` : `<div class="rv-steps" role="img" aria-label="${n} of ${need} weekly reviews">${Array.from({ length: need }, (_, i) => `<i class="${i < n ? 'is-on' : ''}"></i>`).join('')}<img src="avatar/items/one/eyewear-reading_navy.webp?v=17" alt="" width="52" height="52" /></div>
    <p class="mo-p">${n} of ${need} weekly reviews. ${left === 1 ? 'One more' : 'Two more'} and Foo gets reading glasses. Weeks don’t have to be in a row.</p>`}
    <div class="mo-acts">${got && n === need ? '<button type="button" data-rv="item" class="btn btn-main btn-md">See the glasses</button><button type="button" data-mo-close class="btn btn-md">Done</button>' : '<button type="button" data-mo-close class="btn btn-main btn-md">Done</button>'}</div></div>`;
}

// Recheck visibility for this review. The member may have stopped sharing
// since a post was saved. Notes stay in the existing private stock notebook.
async function reviewSavedPosts(box) {
  const uid = accountPlan.user?.id;
  if (!uid || !supabaseClient) return;
  const { data } = await supabaseClient.rpc('saved_posts', { lim: 3 }).then(r => r, () => ({}));
  if (!box.isConnected || accountPlan.user?.id !== uid || !Array.isArray(data) || !data.length) return;
  const owned = new Set(computePortfolio(null, 'all').selectedOpen.map(h => h.ticker));
  const rows = data.map(post => {
    const items = post.items || [];
    const tickers = items.flatMap(i => i.k === 'report' ? (i.top || []).map(h => h.t) : [i.t]).filter(Boolean);
    const stock = escapeHtml(tickers.find(t => owned.has(t)) || tickers[0] || '');
    const label = items[0]?.k === 'report' ? 'Holdings report' : stock || 'Post';
    return `<div class="rv-saved"><button type="button" class="fx-link" data-rv="post" data-id="${Number(post.id)}">${label} · @${escapeHtml(post.username)}</button>
      ${stock ? `<button type="button" class="fx-chip" data-rv="notes" data-symbol="${stock}">My ${stock} notes</button>` : ''}</div>`;
  });
  box.innerHTML = `<h3 class="sec-title">Revisit saved posts</h3>${rows.join('')}`;
  box.classList.remove('hidden');
}
