// ---- "Bring a friend": the member's own link, and how many friends came with it. Numbers only, never who. ----
function openBringFriend() {
  const share = typeof navigator.share === 'function', d = monthDialog('Bring a friend', `<div class="bf-pic"><img src="${giftPic('duo')}" alt="Two Foos talking on a tin-can phone" width="1080" height="560" /></div>
    <h2 class="mo-h" data-bf-title></h2><p class="mo-p" data-bf-text></p>
    <div class="bf-link"><input type="text" readonly aria-label="Your link" value="Getting your link…" class="fx-input" /><button type="button" data-bf="copy" class="btn${share ? '' : ' btn-main'}" disabled>Copy</button></div>
    ${share ? '<button type="button" data-bf="share" class="btn btn-main btn-md w-full mt-2" disabled>Send it to a friend</button>' : ''}
    <div class="bf-score" data-bf-score></div><p class="bf-rules" data-bf-rules></p><p class="sr-only" role="status" data-bf-say></p>`, 'bf');
  const field = d.querySelector('input'), score = d.querySelector('[data-bf-score]'), link = () => window.folioFriends.on(`https://${SHARE_SITE}/`);
  const count = (n, one, many) => `<b>${fmtCount(n)}</b> ${n === 1 ? one : many}`, stock = 'added a first stock', put = (what, html) => { d.querySelector(`[data-bf-${what}]`).innerHTML = html; };
  function offer() {   // what a friend is worth right now, set in Studio
    const n = window.folioFriends.coins(), most = window.folioFriends.most(), c = fmtCount(n);
    put('title', n ? `Bring a friend, get ${c}\u00a0Coins` : 'Bring a friend');
    put('text', n ? `Your friend gets ${c} too, once they add their first stock. The first time, a tin-can phone for your Foos comes with it.` : 'When they add their first stock, you both get a tin-can phone for your Foos.');
    put('rules', n && most ? `For friends who are new to Folio, up to ${fmtCount(most)} a ${window.folioFriends.per()}.` : '');
  }
  function paint(m) {   // the badge counts friends who have added a first stock
    const level = badgeInfo(myBadges.earned?.plus_one)?.level || (m.done ? 1 : 0), full = m.coins && m.used >= m.most;
    score.innerHTML = `${badgeArt('plus_one', { size: 46, locked: !level, level: level || 1 })}<p>${m.joined ? `${count(m.joined, 'friend has', 'friends have')} joined with your link${!m.done ? '' : m.done === m.joined ? ` and ${stock}` : `, and ${count(m.done, 'has', 'have')} ${stock}`}. ` : ''}${m.earned ? `That’s <b>${fmtCount(m.earned)}</b> Coins for you. ` : ''}${full ? `This ${m.per}’s ${fmtCount(m.most)} are in${m.per === 'week' ? ', and it starts over on Monday' : ''}. More friends still get their Coins and count toward your Plus One badge.` : level ? 'Each friend counts toward your Plus One badge.' : 'Your first friend also earns you the Plus One badge.'}</p>`;
  }
  async function start() {
    const m = await window.folioFriends.load(true); if (!d.isConnected) return;
    if (!m) { field.value = 'Your link couldn’t load'; score.innerHTML = '<button type="button" data-bf="again" class="fx-link">Try again</button>'; return; }
    field.value = link().replace('https://', ''); d.querySelectorAll('[data-bf]').forEach(b => { b.disabled = false; }); offer(); paint({ joined: 0, done: 0, ...m });
  }
  d.addEventListener('click', async (e) => {
    if (e.target === field) field.select();
    const b = e.target.closest('[data-bf]'), act = b?.dataset.bf;
    if (act === 'again') { field.value = 'Getting your link…'; score.innerHTML = ''; start(); }
    if (act === 'copy') {
      if (!await copyText(link())) { field.focus(); field.select(); return window.showToast('Couldn’t copy in this browser. The link is selected, so you can copy it yourself.', 'error'); }
      noteAction('invite'); b.textContent = 'Copied'; d.querySelector('[data-bf-say]').textContent = 'Link copied'; setTimeout(() => { b.textContent = 'Copy'; }, 2200);
    }
    if (act === 'share') try { await navigator.share({ title: 'Join me on Folio', text: `I use Folio to see my real return next to the S&P 500. Join with my link and add your first stock, and we both get ${window.folioFriends.coins() ? `${fmtCount(window.folioFriends.coins())} Folio Coins` : 'a gift'}.`, url: link() }); noteAction('invite'); }
    catch (err) { if (err?.name !== 'AbortError') window.showToast('Sharing was blocked. Copy the link instead.', 'error'); }
  });
  offer(); start();
}
