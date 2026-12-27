// ---- "Compare with mine": their public portfolio next to yours. Facts and questions, never what to do ----
// x: from folioCompare.withUser(): { both: [{t, them, you}], theirs, mine, same, top, asOf }
function openCompare(username, name, x) {
  const who = escapeHtml(name), short = 6, max = Math.max(1, ...x.both.flatMap(h => [h.them, h.you])), tk = (t) => `<button type="button" data-cp-stock="${escapeHtml(t)}" class="font-ticker">${escapeHtml(t)}</button>`;
  const more = (rows, html) => rows.slice(0, short).map(html).join('') + (rows.length > short ? `<li class="cp-more"><details><summary>Show ${fmtCount(rows.length - short)} more</summary><ul>${rows.slice(short).map(html).join('')}</ul></details></li>` : '');
  const pair = (h) => { const gap = h.them - h.you; return `<li>${tk(h.t)}${window.folioCompare.bars(h.them, h.you, max)}<span class="cp-nums"><b>${pctTxt(h.them)}</b><b>${pctTxt(h.you)}</b></span><span class="sr-only">${Math.abs(gap) < .1 ? 'about the same' : gap > 0 ? `more for ${who}` : 'more for you'}</span></li>`; };
  const only = (title, rows, empty) => `<section><h3 class="sec-title">${title}</h3>${rows.length ? `<ul class="cp-only">${more(rows, (h) => `<li>${tk(h.t)}<span>${escapeHtml(getMeta(h.t).name || '')}</span><b>${pctTxt(h.w)}</b></li>`)}</ul>` : `<p class="mo-p">${empty}</p>`}</section>`;
  // One question the numbers raise. It's about the difference, not about who is right.
  const widest = [...x.both].sort((a, b) => Math.abs(b.them - b.you) - Math.abs(a.them - a.you))[0], big = x.mine[0];
  const ask = widest && Math.abs(widest.them - widest.you) >= 3 ? `${escapeHtml(widest.t)} is ${pctTxt(widest.them)} of ${who}’s portfolio and ${pctTxt(widest.you)} of yours. What’s behind the size you chose?`
    : big && big.w >= 15 ? `${escapeHtml(big.t)} is ${pctTxt(big.w)} of your portfolio, and ${who} ${x.top ? 'doesn’t show it among their biggest' : 'doesn’t hold it'}. What made you pick it?` : '';
  const d = folioDialog(`You and ${name}`, `<h2 class="mo-h">You and ${who}</h2>
    <p class="mo-p">${x.both.length ? `You share ${fmtCount(x.both.length)} investment${x.both.length === 1 ? '' : 's'}. ${fmtCount(Math.round(x.same))}% of the two portfolios is the same.` : 'You don’t share an investment.'}</p>
    <div class="cp-meter" role="img" aria-label="${Math.round(x.same)}% the same"><i style="width:${Math.min(100, x.same).toFixed(1)}%"></i></div>
    ${x.both.length ? `<section><div class="cp-head"><h3 class="sec-title">You both hold</h3><span class="cp-key"><span><i class="is-them"></i>${who}</span><span><i class="is-you"></i>You</span></span></div><ul class="cp-both">${more(x.both, pair)}</ul></section>` : ''}
    ${only(`Only ${who}`, x.theirs, 'Nothing you don’t hold too.')}${only('Only you', x.mine, 'Nothing they don’t hold too.')}
    ${ask ? `<p class="cp-ask"><b>Worth a thought</b>${ask}</p>` : ''}
    <p class="cp-note">${x.top ? `${who} shows only their biggest holdings, so there may be more in common. ` : ''}Percentages of each portfolio${/^\d{4}-\d{2}-\d{2}$/.test(x.asOf) ? `, theirs as of ${fmtShortDate(`${x.asOf}T12:00:00`)}` : ''}. A fund counts as one investment. This isn’t advice.</p>
    <div class="mo-acts"><button type="button" data-cp-open class="btn btn-main btn-md">See ${who}’s portfolio</button></div>`, 'cp-win');
  d.addEventListener('click', (e) => {
    const t = e.target.closest('[data-cp-stock]')?.dataset.cpStock; if (t) { d.close(); return window.openStock(t); }
    if (e.target.closest('[data-cp-open]')) { d.close(); window.openMember(username); }
  });
}
