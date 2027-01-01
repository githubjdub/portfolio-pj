// ---- The menu beside the page, on wide screens: the three tabs, their tools, and the stocks and people they opened last ----
// It folds to a narrow strip of icons. Which of the two they picked is remembered; otherwise it goes by the width of the window (styles.css).
const sideRoomy = window.matchMedia('(min-width:1440px)');
const sideOpen = () => { const s = document.documentElement.dataset.side; return s ? s === 'open' : sideRoomy.matches; };

// tab: the page being opened. Only one row is marked: the stock or person, else the tool or their syndicate, else the tab.
function drawSide(tab = state.activeTab) {
  const el = document.getElementById('side-menu'), box = document.getElementById('side-recent'), group = groupOf(tab);
  const at = tab === 'research' ? `s:${RS.sym}` : tab === 'member' ? `m:${memberView.name}` : '';
  const row = (key, attr, pic, name) => `<li><button type="button" ${attr} aria-current="${key === at ? 'page' : 'false'}">${pic}<span>${escapeHtml(name)}</span></button></li>`;
  const stocks = state.recents.slice(0, 4).map(t => row(`s:${t}`, `data-side-stock="${escapeHtml(t)}"`, `<i class="side-tick" aria-hidden="true">${escapeHtml(t.slice(0, 2))}</i>`, t));
  const people = state.recentPeople.filter(p => p.u !== accountPlan.username).slice(0, 3).map(p => row(`m:${p.u}`, `data-side-member="${escapeHtml(p.u)}"`, avatarImg(p.u, 'side-face'), p.name));
  const html = stocks.length + people.length ? `<h2>Recent</h2><ul class="side-set">${stocks.join('')}${people.join('')}</ul>` : '';
  if (box.dataset.html !== html) { const key = box.contains(document.activeElement) ? document.activeElement.closest('li') && [...box.querySelectorAll('li')].indexOf(document.activeElement.closest('li')) : -1; box.innerHTML = html; box.dataset.html = html; if (key >= 0) box.querySelectorAll('li button')[key]?.focus(); }
  const recent = Boolean(box.querySelector('[aria-current="page"]')), tool = !recent && group && group !== 'Markets';
  el.querySelectorAll('[data-page]').forEach(b => b.setAttribute('aria-current', tool && groupOf(b.dataset.page) === group ? 'page' : 'false'));
  const room = tab === 'syndicate' && document.getElementById('side-syndicate'), own = room && !room.classList.contains('hidden');   // their syndicate has a row of its own
  if (recent || tool || own) el.querySelectorAll('[data-nav]').forEach(b => b.setAttribute('aria-current', own && b === room ? 'page' : 'false'));
}
// Someone whose page they opened, or one that isn't there anymore (data empty).
function rememberMember(u, data) {
  const rest = state.recentPeople.filter(p => p.u !== u);
  state.recentPeople = data ? [{ u, name: data.display_name || `@${data.username}` }, ...rest].slice(0, 5) : rest;
  StorageEngine.save(); drawSide();
}
{
  const fold = document.getElementById('side-fold'), say = () => fold.setAttribute('aria-expanded', String(sideOpen()));
  say(); sideRoomy.addEventListener('change', say);
  fold.addEventListener('click', () => {
    const next = sideOpen() ? 'folded' : 'open';
    document.documentElement.dataset.side = next; say();
    try { localStorage.setItem('folio_side', next); } catch { /* not kept */ }
    window.dispatchEvent(new Event('resize'));   // charts take the new width
  });
  document.getElementById('side-recent').addEventListener('click', (e) => {
    const s = e.target.closest('[data-side-stock]')?.dataset.sideStock, m = e.target.closest('[data-side-member]')?.dataset.sideMember;
    if (s) window.openStock(s); else if (m) window.openMember(m);
  });
}
