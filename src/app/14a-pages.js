// =========================================================================
// PAGES LOADED ON DEMAND
// Tax, planning, simulator, Arena, member and Studio code is only downloaded when someone opens one of those
// pages. The files are ordinary scripts that share this file's names, so once one has loaded its functions
// can be called as usual. Anything called before that must go through needPage().
// =========================================================================
const PAGE_FILES = __PAGE_FILES__; // { tools: '<version>', ... }, filled in by scripts/build-web.mjs
const PAGE_NEEDS = {
  ...Object.fromEntries(['net-worth', 'retirement', 'tax-estimator', 'tax-harvester', 'drip-sim', 'retrospective', 'backtester', 'risk-corr', 'mc-lab'].map(t => [t, ['tools']])),
  arena: ['arena'], member: ['arena', 'member'], 'cred-guide': ['member'], 'coins-guide': ['member'], leaderboard: ['member'], post: ['member'], studio: ['studio'], syndicate: ['talk', 'syndicate']
};
const pageLoads = new Map(), pagesLoaded = new Set();
// Each built file calls this first. False means the site was updated while this tab was open: the old and new
// files don't belong together, so reload once to get matching ones.
window.folioFile = function folioFile(name, version) {
  if (PAGE_FILES[name] === version) return true;
  return !reloadForUpdate(version);
};
function loadPageFile(name) {
  if (!pageLoads.has(name)) {
    pageLoads.set(name, new Promise((done, fail) => {
      const s = document.createElement('script');
      s.src = `app/${name}.js?v=${PAGE_FILES[name]}`;
      s.onload = () => { pagesLoaded.add(name); done(); };
      s.onerror = () => { s.remove(); pageLoads.delete(name); fail(new Error(`${name} did not load`)); };
      document.head.appendChild(s);
    }));
  }
  return pageLoads.get(name);
}
const needPage = (...names) => Promise.all(names.map(loadPageFile));

// True while the open page's code is still on its way. The page redraws itself when it lands.
function waitForPage(tab) {
  const missing = (PAGE_NEEDS[tab] || []).filter(n => !pagesLoaded.has(n));
  const panel = document.getElementById(`panel-${tab}`);
  if (!missing.length) return false;
  if (panel.dataset.wait === 'on') return true;
  panel.dataset.wait = 'on';
  let note = panel.querySelector(':scope > .page-wait');
  if (!note) { note = document.createElement('div'); note.className = 'page-wait'; note.setAttribute('role', 'status'); panel.prepend(note); }
  note.innerHTML = '<span class="page-wait-dot"></span><span class="sr-only">Loading</span>';
  needPage(...missing).then(() => {
    delete panel.dataset.wait; note.remove();
    if (state.activeTab === tab) updateAll();
  }, () => {
    panel.dataset.wait = 'failed';
    note.innerHTML = '<p>This page didn’t load. Check your connection.</p><button type="button" class="fx-chip">Try again</button>';
    note.querySelector('button').addEventListener('click', () => { if (state.activeTab === tab) updateAll(); });
  });
  return true;
}
// The average well-known hedge fund and the average member of Congress for every period (fund_vs_congress()), for the Arena
// and the Congress board. Never next to anything that promotes Pro: reports of members of Congress may not be used to sell.
let versusAsked = null;
function fundVsCongress() {
  if (versusAsked && Date.now() - versusAsked.at < 10 * 60e3) return versusAsked.got;
  const got = supabaseClient ? supabaseClient.rpc('fund_vs_congress').then(r => { if (r.error) versusAsked = null; return r.data || []; }, () => { versusAsked = null; return []; }) : Promise.resolve([]);
  versusAsked = { at: Date.now(), got };
  return got.then(rows => rows.map(r => ({ ...r, average: Number(r.average), middle: Number(r.middle) })));
}
// The rankings are off the menus for now: links to them, and "#3 of 12", only show when this is true. Their addresses keep working,
// and so do the Coins for the top half of a month.
const SHOW_RANKS = false;
// Opens the leaderboard on one board, and one period if given. Its file may still be on the way, so the choice waits here.
let boardWanted = null;
window.openBoard = function openBoard(board, period) { boardWanted = { board, period }; window.switchTab('leaderboard'); window.scrollTo(0, 0); };

// Fetch the common ones in the background once the first page has settled, so opening them feels instant.
// Skipped on slow or metered connections.
function warmPages() {
  const c = navigator.connection;
  if (c?.saveData || /2g|3g/.test(c?.effectiveType || '')) return;
  ['tools', 'arena', 'member'].forEach(n => {
    if (pageLoads.has(n)) return;
    const l = document.createElement('link');
    l.rel = 'prefetch'; l.as = 'script'; l.href = `app/${n}.js?v=${PAGE_FILES[n]}`;
    document.head.appendChild(l);
  });
}

