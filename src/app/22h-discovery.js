// Rank the public directory locally. We never send a visitor's holdings to browse it.
function matchPortfolios(members, holdings, income) {
  const mine = new Map(holdings.map(h => [h.ticker, h]));
  return members.filter(m => m.top?.length).map(m => {
    const shared = m.top.filter(h => mine.has(h.t));
    const dividends = income && shared.some(h => mine.get(h.t).annualDiv > 0);
    const overlap = shared.reduce((sum, h) => sum + Math.min(mine.get(h.t).weight, Number(h.w) || 0), 0);
    return { m, shared, dividends, overlap };
  }).sort((a, b) => b.shared.length - a.shared.length || Number(b.dividends) - Number(a.dividends)
    || b.overlap - a.overlap || (b.m.filings || 0) - (a.m.filings || 0));
}

window.folioDiscovery = (() => {
  const esc = escapeHtml;
  const display = m => m.display_name || '@' + m.username;
  const date = iso => /^\d{4}-\d\d-\d\d/.test(iso || '') ? fullDate(iso.slice(0, 10)) : '';
  function members() {
    const blocked = new Set(window.folioDM.blocked().map(b => b.u));
    return (hfMembers.data?.members || []).filter(m => m.username !== accountPlan.username && !blocked.has(m.username));
  }

  function card({ m, shared, dividends }, canCompare) {
    const user = esc(m.username), top = shared.length ? shared : m.top.slice(0, 3);
    const about = shared.length ? dividends ? 'Dividend holdings in common' : 'In both portfolios' : canCompare ? 'Different top holdings' : 'Top holdings';
    const reports = m.filings ? fmtCount(m.filings) + (m.filings === 1 ? ' report' : ' reports') : 'Shared holdings';
    const pace = m.delay_days === 90 ? 'Quarterly' : m.delay_days ? `Delayed ${Number(m.delay_days)} days` : 'Updates as shared';
    const chip = h => `<button type="button" class="fx-chip" data-discover-stock="${esc(h.t)}">${esc(h.t)}${Number.isFinite(h.w) ? ' ' + pctTxt(h.w) : ''}</button>`;
    return `<article class="discover-card">
      <div class="discover-person">${avatarImg(m.username, 'w-10 h-10')}
        <button type="button" data-hfm-open="${user}"><b>${esc(display(m))}</b><small>${reports} · ${pace}</small></button>
        ${trustTag(m.username)}</div>
      <small>${about}${date(m.as_of) ? ' · ' + esc(date(m.as_of)) : ''}</small>
      <div class="discover-actions">${top.map(chip).join('')}</div>
      <div class="discover-actions"><button type="button" class="fx-link" data-discover-posts="${user}">Recent posts</button>
        ${canCompare ? `<button type="button" class="fx-link" data-compare-directory="${user}">Compare with mine</button>` : `<button type="button" class="fx-link" data-hfm-open="${user}">View portfolio</button>`}</div>
    </article>`;
  }

  function draw() {
    const landing = !document.getElementById('welcome').classList.contains('hidden') && state.activeTab === 'home' && !state.transactions.length;
    const search = state.activeTab === 'search';
    const home = state.activeTab === 'home' && !landing && !accountPlan.user && state.transactions.length && homeView !== 'news';
    const target = landing ? 'wl-investors' : search ? 'find-fit' : 'home-fit';
    if (!home && !search && !landing) { document.getElementById('home-fit').classList.add('hidden'); return; }
    const held = landing ? [] : computePortfolio(null, 'all').selectedOpen.filter(h => h.weight > 0);
    const ranked = matchPortfolios(members(), held, state.settings.focus === 'income');
    const picked = held.length ? ranked.filter(x => x.shared.length).slice(0, 2) : ranked.slice(0, 3);
    const other = held.length && ranked.find(x => !x.shared.length && x.m.filings >= 2);
    if (other && search) picked.push(other);
    const title = held.length ? 'Investors to explore' : 'From public portfolios';
    const sub = held.length ? 'These are their reported weights. Compare them with your holdings across all accounts.' : 'Explore the holdings and posts members have chosen to share.';
    const html = picked.length ? `<div class="discover fx-card"><h2 class="sec-title">${title}</h2><p class="fx-muted">${sub}</p>
      <div class="discover-grid">${picked.map(x => card(x, held.length > 0)).join('')}</div></div>` : '';
    putHtml(target, html).classList.toggle('hidden', !html);
  }
  function show() {
    draw();
    if (state.activeTab === 'home' && !accountPlan.user && !hfMembers.error && homeView !== 'news') loadHfMembers();
  }

  // Ask the service for visible posts on demand, and let post_thread recheck access on open.
  async function posts(name) {
    const uid = accountPlan.user?.id;
    const d = folioDialog('Recent posts', `<h2 class="mo-h">Recent posts by @${esc(name)}</h2><div data-recent role="status"><p class="mo-p">Loading posts…</p></div>
      <div class="mo-acts"><button type="button" class="btn btn-main" data-hfm-open="${esc(name)}">View portfolio</button></div>`);
    d.addEventListener('click', e => {
      if (e.target.closest('[data-hfm-open]')) d.close();
      const id = e.target.closest('[data-recent-id]')?.dataset.recentId;
      if (id) { d.close(); window.openPost(Number(id)); }
    });
    const { data, error } = await supabaseClient.rpc('member_activity', { name, lim: 6 }).then(r => r, error => ({ error }));
    if (!d.open || uid !== accountPlan.user?.id) return d.close();
    const rows = (data?.posts || []).map(p => {
      const i = p.items?.[0];
      if (!i || !['report', 'buy', 'sell'].includes(i.k)) return '';
      const report = i.k === 'report', day = date(report ? i.p : i.d);
      const what = report ? 'Holdings report' : (i.k === 'buy' ? 'Bought ' : 'Sold ') + esc(i.t);
      const shown = report ? (i.top || []).map(h => esc(h.t) + (Number.isFinite(h.w) ? ' ' + pctTxt(h.w) : '')).join(' · ') : '';
      return `<button type="button" class="discover-post" data-recent-id="${Number(p.id)}"><b>${what}${day ? ' · ' + esc(day) : ''}</b>
        ${shown ? `<span>${shown}</span>` : ''}<small>${date(p.created_at) ? 'Shared ' + esc(date(p.created_at)) + ' · ' : ''}Open discussion</small></button>`;
    }).join('');
    d.querySelector('[data-recent]').innerHTML = rows || `<p class="mo-p">${error ? 'Couldn’t load posts. Try again in a moment.' : 'No posts available to you right now.'}</p>`;
  }

  document.addEventListener('click', e => {
    const hit = selector => e.target.closest?.(selector)?.dataset;
    const stock = hit('[data-discover-stock]')?.discoverStock;
    if (stock) return window.openStock(stock);
    const name = hit('[data-discover-posts]')?.discoverPosts;
    if (name) return posts(name);
    const user = hit('[data-compare-directory]')?.compareDirectory;
    if (user) {
      const m = members().find(x => x.username === user);
      if (m) window.folioCompare.snapshot(user, display(m), m.top, { top: true, asOf: m.as_of });
    }
  });
  return { show, draw };
})();
