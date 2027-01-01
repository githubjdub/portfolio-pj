window.updateAuthUI = function updateAuthUI(user) {
  if ((user?.id || null) !== (accountPlan.user?.id || null)) loadAccountPlan(user);
  trackAuthKnown = true;
  document.documentElement.classList.toggle('member-here', Boolean(user?.email));
  flushPageViews();
  settleProPage();
  window.cloudSync.setUser(user);
  window.prefSync.setUser(user);
  window.folioFounding.auth(user);
  window.folioGifts.auth(user);
  window.folioFirsts.auth(user);
  window.folioFriends.auth(user);
  window.folioMonth.auth(user);
  window.folioRecap.auth(user);
  window.folioSyndicate.auth(user);
  window.folioTours.auth();
};

// =========================================================================
// CLOUD SYNC — portfolios saved to the signed-in account (public.saved_portfolios)
// Free keeps 1 portfolio with up to 20 securities; Pro keeps 50 with up to 500 each.
// The database enforces the limits; the page explains them and keeps the rest on this device.
// Each portfolio carries: cloudId, owner (account id), syncedAt (server time of the last save),
// dirty/editedAt (changed since), localOnly (why it isn't in the account).
// =========================================================================
const CLOUD_LIMITS = { free: { portfolios: 1, securities: 20 }, pro: { portfolios: 50, securities: 500 } };
const SAVE_DELAY_MS = 1500;
const LOCAL_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

// Same rule as public.portfolio_security_count: tickers with shares still held.
function heldSecurities(tx) {
  const held = new Map();
  (tx || []).forEach(t => {
    const k = String(t?.ticker || '').toUpperCase().trim();
    const n = Number(t?.shares);
    if (!k) return;
    held.set(k, (held.get(k) || 0) + (Number.isFinite(n) && n > 0 ? (t.action === 'Sell' ? -n : n) : 0));
  });
  let count = 0;
  held.forEach(v => { if (v > 0.000001) count++; });
  return count;
}

// Account settings sync: last change wins. Runs beside the portfolio sync.
window.prefSync = (() => {
  const s = { user: null, pulled: false, tried: false, timer: null, busy: false, again: false, unavailable: false };
  const uid = () => s.user?.id || null;
  const missing = (err) => ['PGRST205', '42P01'].includes(err?.code) || /user_settings/.test(err?.message || '') && /does not exist|schema cache/.test(err?.message || '');
  const dirty = () => Boolean(state.prefsMeta.editedAt) && (!state.prefsMeta.syncedAt || state.prefsMeta.editedAt > state.prefsMeta.syncedAt);
  const t = (iso) => new Date(iso || 0).getTime() || 0;

  function saveLocal(meta) {
    state.prefsMeta = { ...state.prefsMeta, ...meta };
    lastPrefsJson = JSON.stringify(accountPrefs());
    StorageEngine.save();
  }

  function showRemote(data) {
    applyAccountPrefs(data);
    restorePrefsOnPage();
    updateAll();
  }

  async function pull(user) {
    const id = user.id;
    const { data: row, error } = await supabaseClient.from('user_settings').select('data, updated_at').eq('user_id', id).maybeSingle();
    if (uid() !== id) return;
    s.tried = true;
    if (error) { s.unavailable = missing(error); if (!s.unavailable) console.warn('Account settings not loaded:', error.message); return; }
    s.pulled = true;
    const meta = state.prefsMeta;
    const mine = meta.owner === id;
    if (row && isObj(row.data)) {
      const remoteMoved = row.updated_at !== meta.syncedAt;
      // Local edits made since the last sync win if they are newer than the account's copy.
      if (mine && dirty() && (!remoteMoved || t(meta.editedAt) > t(row.updated_at))) return push();
      if (!mine || remoteMoved) { showRemote(row.data); saveLocal({ owner: id, syncedAt: row.updated_at, editedAt: null }); }
      return;
    }
    if (meta.owner && !mine) {
      // This browser holds another account's tax return, net worth and notes: start this account fresh.
      state.netWorth = null; state.taxReturn = null; state.notes = {}; state.prefsMore = {};
      saveLocal({ owner: id, syncedAt: null, editedAt: new Date().toISOString() });
      updateAll();
    } else saveLocal({ owner: id });
    return push();
  }

  async function push() {
    if (!s.user || !s.pulled || s.unavailable) return;
    if (s.busy) { s.again = true; return; }
    s.busy = true; s.again = false;
    const id = uid(), sentAt = state.prefsMeta.editedAt;
    const { data: row, error } = await supabaseClient.from('user_settings')
      .upsert({ user_id: id, data: accountPrefs() }, { onConflict: 'user_id' }).select('updated_at').maybeSingle();
    s.busy = false;
    if (uid() !== id) return;
    if (error) { s.unavailable = missing(error); if (!s.unavailable) console.warn('Account settings not saved:', error.message); }
    else if (row?.updated_at) { saveLocal({ owner: id, syncedAt: row.updated_at, editedAt: state.prefsMeta.editedAt === sentAt ? null : state.prefsMeta.editedAt }); if (state.watchlist.length) window.folioFirsts.did('watch'); }
    refreshSaveChips();
    if (s.again) push();
  }

  return {
    // Where settings, net worth, tax answers and notes are right now: only in this browser, in the account too, or waiting to get there.
    // (editedAt is there as long as something typed hasn't been sent.)
    kept: () => !s.user ? 'browser' : s.pulled && !s.unavailable && !state.prefsMeta.editedAt ? 'account' : 'waiting',
    setUser(user) {
      if ((user?.id || null) === uid()) return;
      clearTimeout(s.timer);
      Object.assign(s, { user: user || null, pulled: false, tried: false, busy: false, again: false, unavailable: false });
      refreshSaveChips();
      if (user && supabaseClient) pull(user).catch(err => { if (uid() === user.id) s.tried = true; console.warn('Account settings not loaded:', err?.message || err); }).finally(refreshSaveChips);
    },
    changed() {
      if (!s.user || !s.pulled || s.unavailable) return;
      if (state.prefsMeta.owner && state.prefsMeta.owner !== uid()) return;
      clearTimeout(s.timer);
      s.timer = setTimeout(() => push().catch(() => { s.busy = false; }), 1500);
    },
    settled: () => !s.user || s.tried,   // the account's copy is in, or couldn't be had
    // On leaving the page, send what is waiting.
    flush() { if (s.timer) { clearTimeout(s.timer); s.timer = null; push().catch(() => {}); } }
  };
})();

window.cloudSync = (() => {
  const sync = { user: null, pulled: false, tried: false, pulling: null, timer: null, pending: new Set(), inflight: new Map(), again: new Set(), unavailable: false, error: null, lastPull: 0, lastTier: null };
  const me = () => sync.user?.id || null;
  const tier = () => isPro() ? 'pro' : 'free';
  const limits = () => CLOUD_LIMITS[tier()];
  const planKnown = () => accountPlan.status === 'ready' && accountPlan.user?.id === me();
  const inAccount = (p) => Boolean(p?.cloudId && p.owner === me());
  const cloudCount = () => Object.values(state.portfolios).filter(inAccount).length;
  const syncable = (p) => Boolean(p && !p.example && LOCAL_ID_RE.test(p.id) && (!p.owner || p.owner === me()));
  const payload = (p) => ({ ...p.more, version: DATA_VERSION, accounts: p.accounts, transactions: p.transactions || [], selectedTickers: p.selectedTickers || [], customSectors: p.customSectors || {}, targetWeights: p.targetWeights || {} });
  const cleanName = (n) => (String(n || '').trim() || DEFAULT_NAME).slice(0, 80);
  const limitKind = (err) => (/(portfolio_limit|security_limit|too_large|old_page)/.exec(err?.message || '') || [])[1] || null;
  const missingTable = (err) => ['PGRST205', '42P01', 'PGRST202'].includes(err?.code) || /saved_portfolios/.test(err?.message || '') && /does not exist|schema cache/.test(err?.message || '');
  const timeOf = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };

  function limitText(kind, p) {
    const L = limits();
    const plan = tier() === 'pro' ? 'Pro' : 'Free';
    if (kind === 'portfolio_limit') return tier() === 'pro' ? `Pro accounts keep up to ${L.portfolios} portfolios.` : 'Free accounts keep 1 portfolio.';
    if (kind === 'security_limit') return `${plan} portfolios hold up to ${L.securities} securities; this one has ${heldSecurities(p?.transactions)}.`;
    if (kind === 'old_page') return 'Folio was updated. Reload this page to save your changes.';
    if (kind === 'too_large') return 'It is too large to save to your account.';
    return '';
  }

  // A portfolio as this page keeps it, from the way the account stores it. Parts it doesn't know are carried in `more`.
  function fromAccount(id, name, data) {
    const { version, accounts, transactions, selectedTickers, customSectors, targetWeights, ...more } = isObj(data) ? data : { transactions: data };
    const trades = Array.isArray(transactions) ? transactions : [];
    return {
      id, name: name || DEFAULT_NAME, accounts: Array.isArray(accounts) && accounts.length ? accounts : defaultAccounts(), transactions: trades,
      selectedTickers: Array.isArray(selectedTickers) ? selectedTickers : [...new Set(trades.map(t => String(t.ticker || '').toUpperCase()).filter(Boolean))],
      customSectors: customSectors || {}, targetWeights: targetWeights || {}, ...(Object.keys(more).length ? { more } : {})
    };
  }

  // Puts an earlier version in place of a portfolio, or back on the list if that one is gone. Returns its id.
  function bringBack(localId, name, data) {
    StorageEngine.save();
    const now = state.portfolios[localId], mine = now && !now.example && syncable(now), id = mine ? localId : `back_${Date.now().toString(36)}`;
    state.portfolios[id] = { ...(mine ? now : {}), ...fromAccount(id, mine ? now.name : name, data) };
    if (mine && !state.portfolios[id].more) delete state.portfolios[id].more;
    state.activePortfolioId = id;
    reopenActive();
    queue([id]);
    return id;
  }

  // Moves a portfolio to a new id so a cloud row can use its old one. The page keeps showing it.
  function rekey(id) {
    const p = state.portfolios[id];
    const nid = `${id.slice(0, 48)}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    delete state.portfolios[id];
    p.id = nid;
    delete p.cloudId; delete p.cloudCreatedAt; delete p.syncedAt;
    state.portfolios[nid] = p;
    if (state.activePortfolioId === id) state.activePortfolioId = nid;
    return nid;
  }

  // Re-opens the active portfolio after its stored copy changed underneath the page.
  function reopenActive() {
    if (!state.portfolios[state.activePortfolioId]) {
      const first = Object.keys(state.portfolios)[0];
      if (!first) state.portfolios.main = blankPortfolio('main', DEFAULT_NAME);
      state.activePortfolioId = first || 'main';
    }
    openPortfolioData(state.portfolios[state.activePortfolioId]);
    state.btCustomWeights = null;
    state.harvestSelected?.clear?.();
    syncHeaderWithState(); // sets the name field that StorageEngine.save reads
    StorageEngine.save();
    updateAll();
    fetchLiveStockPrices(window.getTrackedTickers(), { silent: true });
  }

  function setUser(user) {
    if ((user?.id || null) === me()) return;
    clearTimeout(sync.timer);
    Object.assign(sync, { user: user || null, pulled: false, tried: false, pulling: null, timer: null, unavailable: false, error: null, lastPull: 0, lastTier: null });
    sync.pending.clear(); sync.again.clear();
    render();
    // Logged in from another tab, say by an emailed link: nothing here loads their portfolios, so this does.
    if (user) setTimeout(() => { if (me() === user.id && !sync.pulled && !sync.pulling) pull(user); }, 1500);
  }

  async function pull(user, { notify = false } = {}) {
    if (!supabaseClient || !user?.id) return null;
    setUser(user);
    if (sync.pulling) return sync.pulling;
    const uid = user.id;
    sync.pulling = (async () => {
      render();
      const { data: rows, error } = await supabaseClient.from('saved_portfolios')
        .select('id, local_id, name, data, updated_at, created_at').order('updated_at', { ascending: false });
      if (me() !== uid) return null;
      sync.lastPull = Date.now();
      if (error) {
        sync.unavailable = missingTable(error);
        sync.error = sync.unavailable ? null : error.message;
        if (!sync.unavailable) console.warn('Account portfolios not loaded:', error.message);
        if (notify) _folioNotify(sync.unavailable ? 'Saving to your account isn’t set up yet. Your portfolios are kept in this browser.' : `Couldn’t reach your account: ${error.message}`, 'error');
        render();
        return null;
      }
      sync.unavailable = false; sync.error = null;
      StorageEngine.save(); // capture the open portfolio before merging
      const startActive = state.activePortfolioId;
      const first = state.portfolios[startActive];
      // Nothing of theirs is open yet: a blank starter portfolio, or one another member left here.
      const startedBlank = Boolean(first && !first.example && (first.owner ? first.owner !== uid : !first.transactions?.length));
      const toPush = [];
      let activeReplaced = false;

      // Another member was logged in here and never logged out, say because this one opened an emailed link.
      // What's safe in that member's account leaves this browser, as when logging out.
      Object.values(state.portfolios).forEach(p => {
        if (p.owner === uid || !inAccountOf(p, p.owner)) return;
        delete state.portfolios[p.id];
        if (p.id === state.activePortfolioId) activeReplaced = true;
      });

      // Saved portfolios deleted from the account on another device.
      const rowIds = new Set(rows.map(r => r.id));
      Object.values(state.portfolios).forEach(p => {
        if (p.owner !== uid || !p.cloudId || rowIds.has(p.cloudId)) return;
        if (p.dirty) { delete p.cloudId; delete p.syncedAt; toPush.push(p.id); }
        else { delete state.portfolios[p.id]; if (p.id === state.activePortfolioId) activeReplaced = true; }
      });

      rows.forEach(row => {
        const id = row.local_id;
        let local = state.portfolios[id];
        if (local && (local.example || (local.owner && local.owner !== uid))) { rekey(id); local = null; }
        if (local && !local.owner) {
          // Unsaved portfolio with the same id: the same trades (or none) is this one; otherwise keep both.
          const same = !local.transactions?.length || tradeFingerprint(local.transactions) === tradeFingerprint(row.data?.transactions);
          if (!same) rekey(id);
          local = null;
        }
        if (local) {
          local.cloudId = row.id; local.cloudCreatedAt = row.created_at;
          if (local.syncedAt === row.updated_at) { if (local.dirty) toPush.push(id); return; }
          if (local.dirty && local.editedAt && Date.parse(local.editedAt) > Date.parse(row.updated_at)) { toPush.push(id); return; }
        }
        state.portfolios[id] = {
          ...fromAccount(id, row.name, row.data),
          cloudId: row.id, cloudCreatedAt: row.created_at, owner: uid, syncedAt: row.updated_at, dirty: false, updatedAt: row.updated_at
        };
        if (id === state.activePortfolioId) activeReplaced = true;
      });

      // Unsaved copies of portfolios already in the account (same trades) are dropped.
      const byPrint = new Map(rows.filter(r => r.data?.transactions?.length).map(r => [tradeFingerprint(r.data.transactions), r.local_id]));
      Object.values(state.portfolios).forEach(p => {
        if (p.owner || p.example || !p.transactions?.length) return;
        const match = byPrint.get(tradeFingerprint(p.transactions));
        if (!match || match === p.id) return;
        delete state.portfolios[p.id];
        if (p.id === state.activePortfolioId) { state.activePortfolioId = match; activeReplaced = true; }
      });

      // Opening on a blank starter portfolio, or someone else's: show the latest saved one instead.
      if (rows.length && startedBlank && state.activePortfolioId !== rows[0].local_id) {
        const blank = state.portfolios[state.activePortfolioId];
        if (blank && !blank.owner && !blank.transactions?.length && blank.id === 'main') delete state.portfolios.main;
        state.activePortfolioId = rows[0].local_id;
        activeReplaced = true;
      }

      // Portfolios made on this device before signing in join the account, the open one first.
      Object.values(state.portfolios)
        .filter(p => !p.owner && !p.example && p.transactions?.length && !toPush.includes(p.id))
        .sort((a, b) => (b.id === state.activePortfolioId) - (a.id === state.activePortfolioId))
        .forEach(p => { p.dirty = true; p.editedAt = p.editedAt || new Date().toISOString(); toPush.push(p.id); });

      sync.pulled = true;
      if (activeReplaced || state.activePortfolioId !== startActive || !state.portfolios[state.activePortfolioId]) reopenActive();
      else { StorageEngine.save(); populatePortfolioSelect(); }
      toPush.forEach(id => sync.pending.add(id));
      if (sync.pending.size) flushSoon(0);
      if (notify) _folioNotify(rows.length ? `Synced ${rows.length} portfolio${rows.length === 1 ? '' : 's'} from your account.` : 'Nothing saved to your account yet. Changes save automatically from now on.');
      render();
      return rows;
    })().finally(() => { if (me() === uid) { sync.pulling = null; sync.tried = true; } });
    return sync.pulling;
  }

  function flushSoon(delay = SAVE_DELAY_MS) {
    clearTimeout(sync.timer);
    sync.timer = setTimeout(() => { sync.timer = null; flush(); }, delay);
  }

  async function flush() {
    clearTimeout(sync.timer); sync.timer = null;
    const ids = [...sync.pending]; sync.pending.clear();
    await Promise.all(ids.map(push));
    await Promise.all([...sync.inflight.values()]);
  }

  async function push(id) {
    if (sync.inflight.has(id)) { sync.again.add(id); return sync.inflight.get(id); }
    const run = (async () => {
      const uid = me();
      if (!uid || !supabaseClient || sync.unavailable) return { skipped: true };
      if (!sync.pulled) { sync.pending.add(id); return { skipped: true }; } // sent once the account has loaded
      if (id === state.activePortfolioId) StorageEngine.save();
      const p = state.portfolios[id];
      if (!syncable(p)) return { skipped: true };
      // Clear cases are decided here; the database has the final say.
      if (planKnown() && !p.cloudId) {
        if (cloudCount() >= limits().portfolios) { p.localOnly = 'portfolio_limit'; return { kind: p.localOnly }; }
        if (heldSecurities(p.transactions) > limits().securities) { p.localOnly = 'security_limit'; return { kind: p.localOnly }; }
      }
      const editedAt = p.editedAt;
      const { data, error } = await supabaseClient.from('saved_portfolios')
        .upsert({ local_id: id, name: cleanName(p.name), data: payload(p) }, { onConflict: 'user_id,local_id' })
        .select('id, updated_at, created_at').single();
      if (me() !== uid) return { skipped: true };
      const cur = state.portfolios[id];
      if (!cur) { // deleted while it was saving
        if (data?.id) await supabaseClient.from('saved_portfolios').delete().eq('id', data.id);
        return { skipped: true };
      }
      if (error) {
        const kind = limitKind(error);
        if (kind) cur.localOnly = kind;
        else if (missingTable(error)) sync.unavailable = true;
        else { sync.error = error.message; console.warn('Account save failed:', error.message); }
        return { error, kind };
      }
      sync.error = null;
      window.folioBadges?.queue(); if (p.transactions?.length) { window.folioGifts.step('holding'); window.folioFirsts.did('holding'); }
      Object.assign(cur, { cloudId: data.id, cloudCreatedAt: cur.cloudCreatedAt || data.created_at, owner: uid, syncedAt: data.updated_at });
      delete cur.localOnly;
      if (cur.editedAt === editedAt) cur.dirty = false;
      return { ok: true };
    })().finally(() => {
      sync.inflight.delete(id);
      if (state.portfolios[id]) StorageEngine.save();
      render();
      if (sync.again.delete(id)) { sync.pending.add(id); flushSoon(); }
    });
    sync.inflight.set(id, run);
    render();
    return run;
  }

  // New, cloned or restored portfolios join the account straight away (within the plan).
  function queue(ids) {
    const now = new Date().toISOString();
    ids.forEach(id => { const p = state.portfolios[id]; if (p && !p.example) { p.dirty = true; p.editedAt = now; if (me() && syncable(p)) sync.pending.add(id); } });
    StorageEngine.save();
    if (sync.pending.size) flushSoon();
    render();
  }

  // Called by every edit to the open portfolio.
  function edited() {
    const p = state.portfolios[state.activePortfolioId];
    if (p && !p.example) { p.dirty = true; p.editedAt = new Date().toISOString(); }
    StorageEngine.save();
    if (me() && syncable(p)) { sync.pending.add(p.id); flushSoon(); }
    render();
  }

  async function saveNow({ notify = false } = {}) {
    if (!me()) return { error: new Error('Not signed in') };
    if (!sync.pulled) await pull(sync.user);
    StorageEngine.save();
    const p = state.portfolios[state.activePortfolioId];
    if (!p || p.example) return { error: new Error('Example portfolio') };
    if (sync.unavailable) { if (notify) _folioNotify('Saving to your account isn’t set up yet. Your portfolio is kept in this browser.', 'error'); return { error: new Error('unavailable') }; }
    if (!syncable(p)) { if (notify) _folioNotify('This portfolio was saved by another account. Make a copy to keep it in yours.', 'error'); return { error: new Error('Other account') }; }
    delete p.localOnly;
    p.dirty = true; p.editedAt = p.editedAt || new Date().toISOString();
    sync.pending.delete(p.id);
    const out = await push(p.id);
    if (notify) {
      if (out?.ok) _folioNotify('Saved to your account.');
      else if (out?.kind === 'old_page') _folioNotify(limitText(out.kind), 'error');
      else if (out?.kind) _folioNotify(`Kept on this device only. ${limitText(out.kind, p)}${tier() === 'pro' ? '' : ' Upgrade to Pro for more.'}`, 'error');
      else if (out?.error) _folioNotify(`Save failed: ${out.error.message}`, 'error');
    }
    return out?.error ? { error: out.error } : { error: null };
  }

  // Removes a deleted portfolio from the account as well.
  async function removed(p) {
    sync.pending.delete(p.id);
    if (!inAccount(p) || !supabaseClient) return;
    const { error } = await supabaseClient.from('saved_portfolios').delete().eq('id', p.cloudId);
    if (error) _folioNotify(`Deleted here, but not from your account: ${error.message}`, 'error');
    render();
  }

  async function beforeSignOut() {
    try { await flush(); } catch (_) {}
  }

  // On sign-out, portfolios safely in the account leave this browser; sign in to get them back.
  function afterSignOut(uid) {
    setUser(null);
    try { localStorage.removeItem(UNREAD_STORAGE_KEY); } catch { /* storage is off */ }
    if (!uid) return;
    const activeGone = inAccountOf(state.portfolios[state.activePortfolioId], uid);
    Object.values(state.portfolios).forEach(p => { if (inAccountOf(p, uid)) delete state.portfolios[p.id]; });
    if (activeGone) reopenActive(); else { StorageEngine.save(); populatePortfolioSelect(); }
    render();
  }
  const inAccountOf = (p, uid) => Boolean(p && p.owner === uid && p.cloudId && !p.dirty);

  function planChanged() {
    const t = me() && planKnown() ? tier() : null;
    if (t && sync.lastTier && t !== sync.lastTier && sync.pulled) {
      // New limits: try again with portfolios that were kept on this device.
      Object.values(state.portfolios).forEach(p => { if (p.localOnly && syncable(p)) { delete p.localOnly; sync.pending.add(p.id); } });
      if (sync.pending.size) flushSoon(0);
    }
    if (t) sync.lastTier = t;
    render();
  }

  function statusText(p) {
    if (!p) return { text: 'Saved in this browser' };
    if (p.example) return { text: 'Example portfolio · not saved' };
    if (!me()) return { text: 'Saved in this browser' };
    if (sync.unavailable) return { text: 'Saved in this browser' };
    if (p.owner && p.owner !== me()) return { text: 'Saved in this browser · from another account' };
    if (!sync.pulled) return { text: 'Connecting to your account…' };
    if (sync.inflight.has(p.id) || (sync.pending.has(p.id) && sync.timer)) return { text: 'Saving to your account…' };
    if (p.localOnly === 'old_page') return { text: limitText(p.localOnly), tone: 'warn' };
    if (p.localOnly) return { text: `On this device only · ${limitText(p.localOnly, p)}`, upgrade: tier() !== 'pro', tone: 'warn' };
    if (sync.error && p.dirty) return { text: 'Not saved to your account yet · will retry', tone: 'warn' };
    if (inAccount(p) && !p.dirty) return { text: `Saved to your account${timeOf(p.syncedAt) ? ` · ${timeOf(p.syncedAt)}` : ''}` };
    return { text: 'Saved in this browser' };
  }

  function render() {
    const p = state.portfolios[state.activePortfolioId];
    const s = statusText(p);
    const msg = document.getElementById('portfolio-status-msg');
    if (msg) {
      msg.className = s.tone === 'warn' ? 'text-amber-700 dark:text-amber-400' : '';
      msg.innerHTML = escapeHtml(s.text) + (s.upgrade ? ' <button type="button" data-cloud-upgrade class="font-semibold underline underline-offset-2 hover:text-slate-900 dark:hover:text-white">Upgrade</button>' : '');
    }
    renderChip(p);
    const usage = document.getElementById('cloud-usage');
    if (usage) {
      const L = limits();
      let html;
      if (!me()) html = `<button type="button" data-cloud-signup class="font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">Create a free account</button> to save portfolios to your account and open them on any device. Free keeps ${CLOUD_LIMITS.free.portfolios} portfolio with up to ${CLOUD_LIMITS.free.securities} securities; Pro keeps ${CLOUD_LIMITS.pro.portfolios} with up to ${CLOUD_LIMITS.pro.securities} each.`;
      else if (sync.unavailable) html = 'Saving to your account isn’t set up yet, so portfolios stay in this browser.';
      else if (!sync.pulled) html = 'Checking your account…';
      else {
        const held = p && !p.example ? heldSecurities(p.transactions) : 0;
        html = `<span class="font-medium text-slate-700 dark:text-slate-200">${tier() === 'pro' ? 'Pro' : 'Free'} account:</span> ${fmtCount(cloudCount())} of ${fmtCount(L.portfolios)} portfolio${L.portfolios === 1 ? '' : 's'} saved${p && !p.example ? ` · this one holds ${fmtCount(held)} of ${fmtCount(L.securities)} securities` : ''}.`
          + (tier() === 'pro' ? '' : ` <button type="button" data-cloud-upgrade class="font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">Pro keeps ${CLOUD_LIMITS.pro.portfolios} portfolios with ${CLOUD_LIMITS.pro.securities} securities each</button>`);
      }
      usage.innerHTML = html;
      usage.classList.remove('hidden');
    }
    populatePortfolioSelect();
  }

  const CHIP_ICONS = {
    ok: '<svg fill="none" stroke="currentColor" stroke-width="2.4" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>',
    busy: '<svg class="animate-spin" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"></path></svg>',
    warn: '<svg fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 9v4m0 4h.01M10.3 3.9L2.4 17.5A2 2 0 004.1 20.5h15.8a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z"/></svg>',
    device: '<svg fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/></svg>',
  };
  // One word or two for the header chip; the status line below the title carries the detail.
  function chipState(p) {
    const device = { tone: 'ok', icon: 'device', label: 'Saved on this device' };
    if (!p) return device;
    if (p.example) return { tone: 'muted', icon: 'device', label: 'Example · not saved', title: 'Example portfolios aren’t saved. Open your own portfolio to keep changes.' };
    if (!me()) return { ...device, title: 'Saved in this browser as you type. Click to create a free account and keep it on any device.' };
    if (sync.unavailable || (p.owner && p.owner !== me())) return { ...device, title: 'Saved in this browser as you type.' };
    if (!sync.pulled) return { tone: 'busy', icon: 'busy', label: 'Connecting…', title: 'Loading your account.' };
    if (sync.inflight.has(p.id) || (sync.pending.has(p.id) && sync.timer)) return { tone: 'busy', icon: 'busy', label: 'Saving…', title: 'Saving to your account.' };
    if (p.localOnly === 'old_page') return { tone: 'warn', icon: 'warn', label: 'Reload to save', title: limitText(p.localOnly) };
    if (p.localOnly) return { tone: 'warn', icon: 'warn', label: 'On this device only', title: `${limitText(p.localOnly, p)} Click to try saving to your account again.` };
    if (sync.error && p.dirty) return { tone: 'warn', icon: 'warn', label: 'Not saved · Retry', title: `Couldn’t save to your account (${sync.error}). It’s still saved in this browser. Click to retry.` };
    if (p.dirty) return { tone: 'warn', icon: 'warn', label: 'Unsaved · Save now', title: 'Click to save to your account now.' };
    const at = timeOf(p.syncedAt);
    return { tone: 'ok', icon: 'ok', label: 'Saved', title: `Saved to your account${at ? ` · ${at}` : ''}. Changes save automatically.` };
  }
  let chipPrev = '';
  function renderChip(p) {
    const btn = document.getElementById('btn-save-portfolio');
    if (!btn) return;
    const c = chipState(p);
    // All's well: the quiet line under the title says so. The chip only shows when a save needs attention.
    btn.classList.toggle('!hidden', c.tone !== 'warn');
    const key = c.icon + c.label;
    if (key === chipPrev) { btn.title = c.title || 'Changes save automatically'; return; }
    // A short pop when a save lands, so the change is noticed without a toast.
    const landed = chipPrev.startsWith('busy') && c.icon === 'ok';
    chipPrev = key;
    btn.dataset.saveTone = c.tone;
    btn.title = c.title || 'Changes save automatically';
    btn.setAttribute('aria-label', `${c.label}. ${btn.title}`);
    document.getElementById('save-chip-icon').innerHTML = CHIP_ICONS[c.icon];
    document.getElementById('save-portfolio-label').textContent = c.label;
    if (landed) { btn.classList.remove('save-chip-pop'); void btn.offsetWidth; btn.classList.add('save-chip-pop'); }
  }

  // Short note after each portfolio's name in the switcher.
  function optionNote(p) {
    if (!me() || p.example) return '';
    if (p.owner && p.owner !== me()) return ' (another account)';
    if (!sync.pulled || sync.unavailable || inAccount(p)) return '';
    return ' (this device only)';
  }

  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-cloud-upgrade]')) window.switchTab('membership');
    else if (e.target.closest('[data-cloud-signup]')) window.openAuthModal('signup');
  });
  // Coming back to the tab picks up changes made on another device.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && me() && sync.pulled && !sync.pending.size && !sync.inflight.size && Date.now() - sync.lastPull > 60000) pull(sync.user);
  });
  window.addEventListener('beforeunload', () => { if (sync.pending.size) flush(); });

  return { pull, saveNow, bringBack, flush, edited, queue, removed, setUser, beforeSignOut, afterSignOut, planChanged, render, optionNote, limits, heldSecurities, settled: () => !me() || sync.tried };
})();

window.markPortfolioUnsaved = function markPortfolioUnsaved() { window.cloudSync.edited(); window.folioShowcase?.edited(); };

function bindAuthEvents() {
  window.cloudSync.render();
  document.getElementById('btn-open-login').addEventListener('click', () => window.openAuthModal('login'));
  document.getElementById('btn-open-auth').addEventListener('click', () => window.openAuthModal('signup'));
  document.getElementById('btn-close-auth').addEventListener('click', window.closeAuthModal);
  document.getElementById('tab-auth-login').addEventListener('click', () => setAuthMode('login'));
  document.getElementById('tab-auth-signup').addEventListener('click', () => setAuthMode('signup'));

  // Close modal on backdrop click or Escape key
  document.getElementById('auth-modal').addEventListener('click', (e) => {
    if (e.target.id === 'auth-modal') window.closeAuthModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      window.closeAuthModal();
      ['import-modal', 'share-modal', 'stock-modal']
        .forEach(id => { const el = document.getElementById(id); if (el) el.classList.add('hidden'); });
    }
  });

  // Show/Hide password toggle
  document.getElementById('btn-toggle-pw').addEventListener('click', () => {
    const pw = document.getElementById('auth-password');
    const btn = document.getElementById('btn-toggle-pw');
    const showing = pw.type === 'text';
    pw.type = showing ? 'password' : 'text';
    btn.textContent = showing ? 'Show' : 'Hide';
  });

  // "Forgot password?" and the way back
  document.getElementById('btn-forgot-pw').addEventListener('click', () => {
    setAuthMode(authModalMode === 'reset' ? 'login' : 'reset');
    document.getElementById('auth-email').focus();
  });
  document.getElementById('auth-modal').addEventListener('click', (e) => {
    const step = e.target.closest('[data-auth-do]');
    if (step) authDo(step.dataset.authDo, step);
  });

  // Auth form submit
  document.getElementById('auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;
    const submitBtn = document.getElementById('btn-auth-submit');
    const spinner = document.getElementById('auth-submit-spinner');
    submitBtn.disabled = true;
    spinner.classList.remove('hidden');
    try {
      if (authModalMode === 'signup') await signUpUser(email, password);
      else if (authModalMode === 'login') await signInUser(email, password);
      else {
        const bad = await sendAuthEmail('reset', email);
        if (bad) window.setAuthMessage(bad.text, 'error', bad.step); else showAuthSent('reset', email);
      }
    } finally {
      submitBtn.disabled = false;
      spinner.classList.add('hidden');
    }
  });

  // Account actions
  document.getElementById('btn-logout').addEventListener('click', () => signOutUser());
  document.getElementById('btn-save-portfolio').addEventListener('click', () => saveUserPortfolio());
  // Ctrl/Cmd+S saves right away instead of opening the browser's "Save page" dialog.
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') { e.preventDefault(); saveUserPortfolio(); }
  });

  // Restore existing Supabase session & listen for auth changes
  if (supabaseClient && supabaseClient.auth) {
    supabaseClient.auth.getSession().then(({ data }) => {
      const user = data && data.session ? data.session.user : null;
      window.updateAuthUI(user);
      if (user) loadUserPortfolio(false);
      handleCheckoutReturn();
      openEmailLink();
    }).catch((err) => console.warn('Session check skipped:', err));

    supabaseClient.auth.onAuthStateChange((_event, session) => {
      const user = session ? session.user : null;
      // Their emailed link was opened in another tab: nothing left to do in this tab's log-in window.
      if (emailLink.ready && user && !accountPlan.user) window.closeAuthModal();
      window.updateAuthUI(user);
    });
  }
}

// =========================================================================
// 9. LIVE US MARKET CLOCK (NYSE / NASDAQ · CLIENT-SIDE + FINNHUB OVERRIDE)
// =========================================================================
let edgeMarketOverride = null; // Optional live verification from Finnhub Edge Function

// Anonymous Gregorian Easter algorithm (to compute Good Friday for any year)
function getEasterSundayUTC(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3=Mar, 4=Apr
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

function nthWeekdayOfMonth(year, monthIdx, weekday, nth) {
  const firstDow = new Date(Date.UTC(year, monthIdx, 1)).getUTCDay();
  const offset = (weekday - firstDow + 7) % 7;
  return 1 + offset + (nth - 1) * 7;
}

function lastWeekdayOfMonth(year, monthIdx, weekday) {
  const lastDate = new Date(Date.UTC(year, monthIdx + 1, 0));
  const diff = (lastDate.getUTCDay() - weekday + 7) % 7;
  return lastDate.getUTCDate() - diff;
}

function observedFixedHoliday(year, monthIdx, day, skipSaturday = false) {
  const dt = new Date(Date.UTC(year, monthIdx, day));
  const dow = dt.getUTCDay();
  if (dow === 6) return skipSaturday ? null : new Date(Date.UTC(year, monthIdx, day - 1));
  if (dow === 0) return new Date(Date.UTC(year, monthIdx, day + 1));
  return dt;
}

function ymdKey(year, month, day) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function getUSMarketHolidays(year) {
  const map = new Map();
  const add = (dt, name) => {
    if (!dt) return;
    map.set(ymdKey(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()), name);
  };
  // Standard NYSE / Nasdaq full-day market closures
  add(observedFixedHoliday(year, 0, 1, true), "New Year's Day");
  add(new Date(Date.UTC(year, 0, nthWeekdayOfMonth(year, 0, 1, 3))), 'MLK Jr. Day');
  add(new Date(Date.UTC(year, 1, nthWeekdayOfMonth(year, 1, 1, 3))), "Presidents' Day");
  const easter = getEasterSundayUTC(year);
  add(new Date(easter.getTime() - 2 * 86400000), 'Good Friday');
  add(new Date(Date.UTC(year, 4, lastWeekdayOfMonth(year, 4, 1))), 'Memorial Day');
  add(observedFixedHoliday(year, 5, 19, false), 'Juneteenth');
  add(observedFixedHoliday(year, 6, 4, false), 'Independence Day');
  add(new Date(Date.UTC(year, 8, nthWeekdayOfMonth(year, 8, 1, 1))), 'Labor Day');
  add(new Date(Date.UTC(year, 10, nthWeekdayOfMonth(year, 10, 4, 4))), 'Thanksgiving');
  add(observedFixedHoliday(year, 11, 25, false), 'Christmas Day');
  return map;
}

function isUSMarketEarlyClose(year, month, day, dow) {
  // Early close at 1:00 PM ET: Day after Thanksgiving, Jul 3 (Mon-Thu), Dec 24 (Mon-Thu)
  if (dow === 0 || dow === 6) return false;
  const thanksDay = nthWeekdayOfMonth(year, 10, 4, 4);
  if (month === 11 && day === thanksDay + 1) return true;
  if (month === 7 && day === 3 && dow >= 1 && dow <= 4) return true;
  if (month === 12 && day === 24 && dow >= 1 && dow <= 4) return true;
  return false;
}

function getEasternDateParts(now = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric', month: '2-digit', day: '2-digit',
    weekday: 'short', hour: '2-digit', minute: '2-digit',
    hourCycle: 'h23', timeZoneName: 'short'
  });
  const parts = {};
  fmt.formatToParts(now).forEach(p => { parts[p.type] = p.value; });
  const dowMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    dow: dowMap[parts.weekday] ?? 0,
    weekday: parts.weekday,
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    tzName: parts.timeZoneName || 'ET'
  };
}

function fmtDurationMinutes(mins) {
  const m = Math.max(1, Math.round(mins));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r}m`;
  return r === 0 ? `${h}h` : `${h}h ${r}m`;
}

function findNextTradingDayLabel(year, month, day) {
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  let cursor = new Date(Date.UTC(year, month - 1, day + 1));
  for (let i = 0; i < 10; i++) {
    const y = cursor.getUTCFullYear();
    const mo = cursor.getUTCMonth() + 1;
    const d = cursor.getUTCDate();
    const dow = cursor.getUTCDay();
    const hols = getUSMarketHolidays(y);
    if (dow !== 0 && dow !== 6 && !hols.has(ymdKey(y, mo, d))) {
      const targetTz = getEasternDateParts(new Date(Date.UTC(y, mo - 1, d, 14, 30))).tzName;
      return `${dayNames[dow]} 9:30 AM ${targetTz}`;
    }
    cursor = new Date(cursor.getTime() + 86400000);
  }
  return 'Next trading day 9:30 AM ET';
}

function computeUSMarketStatus(now = new Date()) {
  const et = getEasternDateParts(now);
  const mins = et.hour * 60 + et.minute;
  const key = ymdKey(et.year, et.month, et.day);
  const holidays = getUSMarketHolidays(et.year);
  const holidayName = holidays.get(key) || null;
  const isWeekend = et.dow === 0 || et.dow === 6;
  const earlyClose = isUSMarketEarlyClose(et.year, et.month, et.day, et.dow);
  const closeMin = earlyClose ? 13 * 60 : 16 * 60; // 1:00 PM or 4:00 PM ET
  const afterCloseMin = earlyClose ? 17 * 60 : 20 * 60; // 5:00 PM or 8:00 PM ET
  const clockStr = `${((et.hour + 11) % 12) + 1}:${String(et.minute).padStart(2, '0')} ${et.hour >= 12 ? 'PM' : 'AM'} ${et.tzName}`;

  // The headline always refers to regular trading. The detail explains extended hours.
  const nextDay = () => findNextTradingDayLabel(et.year, et.month, et.day);
  const age = edgeMarketOverride ? now.getTime() - edgeMarketOverride.fetchedAt : Infinity;
  const ov = age >= 0 && age < 600_000 && edgeMarketOverride.etDateKey === key ? edgeMarketOverride.status : null;
  const holiday = (ov && !ov.isOpen && !ov.session && ov.holiday) || holidayName;
  if (holiday || isWeekend) {
    const day = nextDay(), next = `Opens ${day}`;
    return { state: 'closed', label: 'US market closed', next, holiday,
      sub: holiday ? `${holiday} · Reopens ${day}` : `Weekend · ${next}`,
      tooltip: `NYSE and Nasdaq are closed for ${holiday || 'the weekend'}. Local exchange time is ${clockStr}.` };
  }
  if (mins >= 570 && mins < closeMin) {
    const hours = earlyClose ? '1:00 PM' : '4:00 PM';
    return { state: 'live', label: 'US market open', next: `${earlyClose ? 'Early close' : 'Closes'} ${hours} ${et.tzName}`,
      sub: `${earlyClose ? 'Early close' : 'Regular'} · Closes in ${fmtDurationMinutes(closeMin - mins)}`,
      tooltip: `Regular NYSE and Nasdaq trading runs from 9:30 AM to ${hours} ${et.tzName} today. Local exchange time is ${clockStr}.` };
  }
  const before = mins < 570, pre = before && mins >= 240, after = !before && mins < afterCloseMin;
  const next = before ? `Opens 9:30 AM ${et.tzName}` : `Opens ${nextDay()}`;
  return { state: pre || after ? 'extended' : 'closed', label: 'US market closed', next,
    sub: pre ? `Opens in ${fmtDurationMinutes(570 - mins)} (9:30 AM ${et.tzName})` : after ? `After-hours · ${clockStr}` : next,
    tooltip: `${pre ? 'Pre-market' : after ? 'After-hours' : 'Overnight'} in New York. Regular trading is closed. Local exchange time is ${clockStr}.` };
}

function renderMarketStatusPill() {
  const pill = document.getElementById('market-status-pill');
  const label = document.getElementById('market-status-label');
  const sub = document.getElementById('market-status-sub');
  if (!pill || !label || !sub) return;

  const info = computeUSMarketStatus(new Date());
  const schedule = document.querySelector('dialog.market-schedule[open]');
  if (schedule) schedule.querySelector('.mo-in').innerHTML = marketScheduleHtml(new Date());
  label.textContent = info.label;
  sub.textContent = info.next;

  pill.dataset.state = info.state;
}

// Calendar days are counted in New York. Stepping over UTC dates avoids a
// missing or duplicated day when daylight saving time changes on a Sunday.
function marketScheduleHtml(now) {
  const et = getEasternDateParts(now), info = computeUSMarketStatus(now);
  const stamp = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
  const days = [];
  for (let offset = 0; days.length < 5; offset++) {
    const day = new Date(Date.UTC(et.year, et.month - 1, et.day + offset)), dow = day.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    const y = day.getUTCFullYear(), m = day.getUTCMonth() + 1, d = day.getUTCDate();
    const holiday = offset === 0 ? info.holiday : getUSMarketHolidays(y).get(ymdKey(y, m, d));
    const early = isUSMarketEarlyClose(y, m, d, dow);
    const hours = holiday ? 'Closed' : early ? '9:30 AM – 1 PM' : '9:30 AM – 4 PM';
    const note = holiday || (early ? 'Early close' : '');
    days.push(`<li><span>${stamp.format(day)}</span><b>${hours}${note ? `<small>${escapeHtml(note)}</small>` : ''}</b></li>`);
  }
  return `<h2 class="mo-h">${info.label}</h2><p class="mo-p">${escapeHtml(info.tooltip)}</p>
    <p class="cp-ask">${escapeHtml(info.next)}${info.state === 'live' ? ' · ' + escapeHtml(info.sub) : ''}</p>
    <h3 class="sec-title mt-5">Regular hours · Eastern time</h3>
    <ul class="ck-rows">${days.join('')}</ul>
    <p class="cp-note">NYSE and Nasdaq stock schedules. Extended trading hours vary by broker. Quotes can be delayed and unexpected closures may take time to appear.</p>`;
}
