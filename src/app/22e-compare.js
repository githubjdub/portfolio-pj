// ---- Their portfolio next to yours: inside a post, in the "Compare with mine" window (src/member/compare.js), and who to meet. Saved posts too ----
// Server: 20270325000000_compare_review_talk.sql. Before it has run, posts look as they did and people come from feed_suggestions.
// Only what a member's profile shows is used, and only percentages of your own portfolio leave this browser, to be compared and not kept.
window.folioCompare = (() => {
  const C = { uid: null, got: new Map(), asked: new Set(), missing: false, saved: null, savedAt: '' };
  const me = () => accountPlan.user?.id || null, gone = (error) => error?.code === 'PGRST202';
  const rpc = (fn, args) => supabaseClient ? supabaseClient.rpc(fn, args).then(r => r, (error) => ({ error })) : Promise.resolve({ error: { code: 'offline' } });
  // On when there are real holdings to compare with.
  const on = () => Boolean(me()) && !C.missing && !window.isExamplePortfolio() && state.transactions.length > 0;
  const mine = () => computePortfolio(null, 'all').openHoldings.map(h => ({ t: h.ticker.toUpperCase(), w: Number(h.weight) || 0 })).filter(h => h.w > 0).sort((a, b) => b.w - a.w);
  function fresh() { if (C.uid !== me()) Object.assign(C, { uid: me(), got: new Map(), asked: new Set(), saved: null, savedAt: '' }); }

  // What these members show, asked for once per visit. True when something new came in.
  async function load(names) {
    fresh(); if (!on()) return false;
    const ask = [...new Set(names)].filter(n => n && n !== accountPlan.username && !C.asked.has(n)).slice(0, 40); if (!ask.length) return false;
    ask.forEach(n => C.asked.add(n));
    const uid = C.uid, { data, error } = await rpc('compare_with', { p_names: ask });
    if (C.uid !== uid || me() !== uid) return false;
    if (error || !data) { C.missing = gone(error); if (!C.missing) ask.forEach(n => C.asked.delete(n)); return false; }
    Object.entries(data).forEach(([n, x]) => C.got.set(n, x)); return Object.keys(data).length > 0;
  }
  // Two lists of { t, w } side by side. same: how much of the two is the same, in percent.
  function sides(theirs, own) {
    const a = new Map(theirs.map(h => [String(h.t).toUpperCase(), Number(h.w) || 0])), b = new Map(own.map(h => [h.t, h.w]));
    const both = [...a].filter(([t]) => b.has(t)).map(([t, w]) => ({ t, them: w, you: b.get(t) })).sort((x, y) => Math.max(y.them, y.you) - Math.max(x.them, x.you));
    return { both, theirs: [...a].filter(([t]) => !b.has(t)).map(([t, w]) => ({ t, w })), mine: [...b].filter(([t]) => !a.has(t)).map(([t, w]) => ({ t, w })), same: both.reduce((n, x) => n + Math.min(x.them, x.you), 0) };
  }
  const withUser = (name) => { const x = C.uid === me() && C.got.get(name); return on() && x ? { ...sides(x.list, mine()), top: x.top, asOf: String(x.as_of || '').slice(0, 10) } : null; };

  // A report already visible on this page. Keep its date and scope, even when a member
  // has since published a different mix. This path needs no login or additional data.
  async function snapshot(username, name, rows, meta) {
    const viewer = me(), portfolio = state.activePortfolioId;
    try { await needPage('member'); }
    catch { return window.showToast('Couldn’t load the comparison. Try again.', 'error'); }
    if (viewer !== me() || portfolio !== state.activePortfolioId) return;
    const own = mine(), shown = rows.filter(h => h.t && h.w != null && Number.isFinite(Number(h.w)));
    if (!own.length || !shown.length) return window.showToast('Both portfolios need a holding with a known weight.');
    openCompare(username, name, { ...sides(shown, own), ...meta });
  }

  // Two thin bars, theirs over yours, to the same scale.
  const bars = (them, you, max) => `<span class="cp-bars" aria-hidden="true"><i style="width:${Math.max(1, them / max * 100).toFixed(1)}%"></i><i style="width:${Math.max(you > 0 ? 1 : 0, you / max * 100).toFixed(1)}%"></i></span>`;
  const list = (l) => l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0] || '';
  // The part of a post about you. ticker: the stock it's about, or '' for a report, whose own list already shows both. day: the report's date.
  function inPost(p, ticker = '', day = '') {
    const x = p.username !== accountPlan.username && withUser(p.username); if (!x) return '';
    const t = ticker.toUpperCase(), hit = x.both.find(h => h.t === t), rest = x.both.filter(h => h.t !== t).map(h => h.t), n = rest.length, who = escapeHtml(p.display_name || `@${p.username}`), many = state.accounts.length > 1;
    const share = n ? `You ${hit ? 'also ' : ''}share ${n <= 3 ? escapeHtml(list(rest)) : `${fmtCount(n)} ${hit ? 'other ' : ''}investments`} with ${who}.` : hit ? '' : x.top ? 'No overlap in the holdings shown.' : `You and ${who} don’t share an investment yet.`;
    const open = (cls) => `<button type="button" data-compare="${escapeHtml(p.username)}" data-name="${escapeHtml(p.display_name || '')}" class="${cls}">Compare with mine</button>`;
    // Whose holdings, and from when: only what the post doesn't say already.
    const dated = /^\d{4}-\d{2}-\d{2}$/.test(x.asOf), theirs = !dated ? 'Theirs as last shared' : x.asOf === day ? '' : `Theirs as of ${nearDay(x.asOf)}`, note = [theirs, many && (theirs ? 'yours across all accounts' : 'Yours across all accounts')].filter(Boolean).join(', '), small = note && `<small>${note}</small>`;
    if (!ticker) return `<div class="cp-line"><p>${share} ${open('fx-link')}</p>${small}</div>`;
    const max = hit ? Math.max(hit.them, hit.you, 1) : 1, side = (label, w, cls) => `<div class="${cls}"><span>${label}</span><i aria-hidden="true"><i style="width:${Math.max(1, w / max * 100).toFixed(1)}%"></i></i><b>${pctTxt(w)}</b></div>`;
    return `<div class="cp">${hit ? `<div class="cp-two" role="group" aria-label="Share of each portfolio in ${escapeHtml(t)}">${side(who, hit.them, 'is-them')}${side('You', hit.you, 'is-you')}</div>` : ''}<div class="cp-say">${share ? `<p>${share}</p>` : ''}${open('btn')}</div>${small}</div>`;
  }
  // Your share next to each of a report's biggest holdings, as { ticker: percent }, or null when there's nothing to compare with.
  const beside = (name) => name && name !== accountPlan.username && C.got.has(name) && on() ? new Map(mine().map(h => [h.t, h.w])) : null;

  // ---- who to meet: people who invest like you, people who own your stocks, then the ones with the best results ----
  async function people() {
    fresh(); const own = on() ? mine() : [];
    const [alike, best] = await Promise.all([own.length ? rpc('people_like_you', { p_mine: own.slice(0, 200).map(h => ({ t: h.t, w: Number(h.w.toFixed(4)) })), lim: 8 }) : { data: [] }, rpc('feed_suggestions', { lim: 6 })]);
    const first = Array.isArray(alike.data) ? alike.data : [], known = new Set(first.map(u => u.username));
    return [...first, ...(best.data || []).filter(u => !known.has(u.username)).map(u => ({ ...u, kind: 'best' }))];
  }
  function whyMeet(u) {
    const names = (u.shared || []).map(String), more = Number(u.shared_n) - names.length, what = more > 0 ? `${names.join(', ')} and ${fmtCount(more)} more` : list(names), n = Number(u.shared_n), at = u.ret == null ? '' : ` Their return over the past year is ${signPct(Number(u.ret))}.`;
    if (u.kind === 'like') return { say: `You share ${fmtCount(n)} investments`, why: `You both hold ${what}. ${fmtCount(Math.round(Number(u.overlap)))}% of your two portfolios is the same.${at}` };
    if (u.kind === 'owns') return { say: n === 1 ? `Also owns ${names[0]}` : `Also owns ${what}`, why: `You both hold ${what}. The rest of the portfolio is different from yours.${at}` };
    return { say: u.ret != null ? '' : `${fmtCount(Number(u.followers))} follower${Number(u.followers) === 1 ? '' : 's'}`, why: u.ret != null ? `They share their portfolio with everyone, and their return over the past year is among the best here.` : 'They share their portfolio and trades with everyone.' };
  }

  // ---- saved posts ----
  async function loadSaved() {
    fresh(); if (!me() || C.saved || C.savedAt === 'wait') return; C.savedAt = 'wait';
    const uid = C.uid, { data, error } = await rpc('saved_posts', { lim: 100 }); if (C.uid !== uid || me() !== uid) return;
    C.savedAt = error ? gone(error) ? 'missing' : 'error' : 'ready'; const onMine = state.activeTab === 'member' && memberView.mine; if (error) { if (onMine) renderMember(); return; }
    C.saved = Array.isArray(data) ? data : [];
    if (state.activeTab === 'home') { drawFeed(); paintSaves(); } else if (onMine) renderMember();
    // A directly opened post renders before its Save button is available.
    if (state.activeTab === 'post' && threadView.status === 'ready') { threadView.version += 1; renderThread(); }
  }
  const saveMark = (on) => `<svg class="w-3.5 h-3.5" viewBox="0 0 16 16" fill="${on ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M4 2.5h8v11l-4-2.8-4 2.8z"/></svg>`;
  const isSaved = (id) => C.uid === me() && Boolean(C.saved?.some(p => Number(p.id) === Number(id)));
  const saveBtn = (id, cls) => C.uid !== me() || C.savedAt !== 'ready' || !me() ? '' : `<button type="button" data-post-save="${Number(id)}" aria-pressed="${isSaved(id)}" class="${cls}" ${tipAttrs('save', isSaved(id) ? 'Saved' : 'Save', 'Only you see what you saved. It’s under Following, in Saved.')}>${saveMark(isSaved(id))}<span>${isSaved(id) ? 'Saved' : 'Save'}</span></button>`;
  const paintSaves = () => document.querySelectorAll('[data-post-save]').forEach(b => { const yes = isSaved(b.dataset.postSave); b.setAttribute('aria-pressed', String(yes)); b.innerHTML = `${saveMark(yes)}<span>${yes ? 'Saved' : 'Save'}</span>`; });
  async function save(id) {
    const uid = me();
    if (!uid || uid !== C.uid || !C.saved) return;
    const yes = !isSaved(id), was = C.saved, post = feedView.posts.find(p => Number(p.id) === id) || ['hidden', 'upvoted'].map(k => memberView.mine?.[k]?.rows.find(x => Number(x.post?.id) === id)?.post).find(Boolean) || (threadView.id === id ? threadView.data?.post : null);
    C.saved = yes ? [post || { id, items: [] }, ...was] : was.filter(p => Number(p.id) !== id); paintSaves();
    const { error } = await rpc('post_save', { p_post: id, p_on: yes });
    if (C.uid !== uid || me() !== uid) return;
    if (error) { C.saved = was; paintSaves(); return window.showToast(error.hint || 'That didn’t save. Try again.', 'error'); }
    if (yes) window.showToast('Saved. Only you can see it.', 'success', { label: 'See saved', run: () => { homeView = 'following'; feedView.saved = true; window.switchTab('home'); updateAll(); window.scrollTo({ top: 0 }); } });
    if (!C.saved.length) feedView.saved = false; drawFeed(); if (state.activeTab === 'member' && memberView.main === 'saved') renderMember();
  }

  document.addEventListener('click', async (e) => {
    const s = e.target.closest?.('[data-post-save]'); if (s) return save(Number(s.dataset.postSave));
    const b = e.target.closest?.('[data-compare]'); if (!b) return;
    if (!me()) return window.openAuthModal('signup');
    b.disabled = true;
    const ok = await Promise.all([needPage('member'), load([b.dataset.compare])]).then(() => true, () => false); b.disabled = false;
    const x = ok && withUser(b.dataset.compare); if (!x) return window.showToast(ok ? 'There’s nothing to compare yet.' : 'That couldn’t load. Check your connection and try again.', ok ? 'info' : 'error');
    openCompare(b.dataset.compare, b.dataset.name || `@${b.dataset.compare}`, x);
  });
  return { on, load, sides, snapshot, withUser, inPost, beside, bars, people, whyMeet, loadSaved, saveBtn, saved: () => C.uid === me() && C.saved || [], savedState: () => C.uid === me() ? C.savedAt : '', known: (name) => C.got.has(name) };
})();
