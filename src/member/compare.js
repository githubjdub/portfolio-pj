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
  const positions = [...x.both.map(h => ({ t: h.t, w: h.you })), ...x.mine];
  const scenario = positions.length ? `<section class="cp-scenario">
    <h3 class="sec-title">What if a stock moves?</h3>
    <div class="cp-controls"><select aria-label="Your holding" class="fx-input" data-scenario-stock>${positions.map((h,i) => `<option value="${i}">${escapeHtml(h.t)} · ${pctTxt(h.w)}</option>`).join('')}</select>
      <b data-scenario-change></b></div>
    <input type="range" min="-30" max="30" value="-10" step="1" aria-label="Hypothetical price change in percent" data-scenario-move>
    <output aria-live="polite" data-scenario-output></output>
    <button type="button" class="fx-link mt-2 text-sm" data-scenario-note></button>
    <p class="cp-note">Assumes everything else stays flat. Uses your selected direct holdings across all accounts, excluding cash.</p>
  </section>` : '';
  const asOf = /^\d{4}-\d{2}-\d{2}$/.test(x.asOf) ? ' as of ' + fullDate(x.asOf) : '';
  const scope = x.fund ? `Reported 13F positions${asOf}${x.filed ? ', filed ' + fullDate(x.filed) : ''}. The filing may cover only part of the fund.`
    : `${x.top ? 'Only the largest shared holdings' : 'Shared holdings'}${asOf}. Weights can change with prices alone.`;
  const d = folioDialog(`You and ${name}`, `<h2 class="mo-h">You and ${who}</h2>
    <p class="mo-p">${x.both.length ? `${fmtCount(x.both.length)} shared investment${x.both.length === 1 ? '' : 's'} · ${pctTxt(x.same)} overlap in the holdings shown` : 'No overlap in the holdings shown.'}</p>
    <p class="cp-note">${escapeHtml(scope)} Your weights use selected holdings across all accounts.</p>
    <div class="cp-meter" role="img" aria-label="${pctTxt(x.same)} visible overlap"><i style="width:${Math.min(100, x.same).toFixed(1)}%"></i></div>
    ${x.both.length ? `<section><div class="cp-head"><h3 class="sec-title">You both hold</h3><span class="cp-key"><span><i class="is-them"></i>${who}</span><span><i class="is-you"></i>You</span></span></div><ul class="cp-both">${more(x.both, pair)}</ul></section>` : ''}
    ${scenario}
    ${only(`Other holdings shown by ${who}`, x.theirs, 'You hold all the investments shown.')}${only('Your other holdings', x.mine, 'All your selected holdings appear above.')}
    ${ask ? `<p class="cp-ask"><b>Worth a thought</b>${ask}</p>` : ''}
    <p class="cp-note">Overlap adds the smaller weight for each shared investment. Each fund counts as one investment. This isn’t advice.</p>
    <div class="mo-acts">${!username || state.activeTab === 'member' ? '<button type="button" data-mo-close class="btn btn-main btn-md">Done</button>' : `<button type="button" data-cp-open class="btn btn-main btn-md">See ${who}’s portfolio</button>`}</div>`, 'cp-win');
  const slider = d.querySelector('[data-scenario-move]'), select = d.querySelector('[data-scenario-stock]');
  if (slider) {
    const showImpact = () => {
      const h = positions[Number(select.value)], move = Number(slider.value);
      const impact = positionImpact(h.w, move);
      d.querySelector('[data-scenario-note]').textContent = 'My notes on ' + h.t;
      slider.setAttribute('aria-valuetext', signPct(move));
      d.querySelector('[data-scenario-change]').textContent = signPct(move);
      d.querySelector('[data-scenario-output]').textContent = `If ${h.t} moves ${signPct(move)}, your holdings would change by ${signPct(impact, 2)}.`;
    };
    d.querySelector('[data-scenario-note]').addEventListener('click', () => {
      d.close();
      window.openStock(positions[Number(select.value)].t, { notes: true });
    });
    select.addEventListener('change', showImpact);
    slider.addEventListener('input', showImpact);
    showImpact();
  }
  d.addEventListener('click', (e) => {
    const t = e.target.closest('[data-cp-stock]')?.dataset.cpStock; if (t) { d.close(); return window.openStock(t); }
    if (e.target.closest('[data-cp-open]')) { d.close(); window.openMember(username); }
  });
}

function positionImpact(weight, move) {
  return Number((weight * move / 100).toFixed(2));
}

document.addEventListener('click', e => {
  if (!e.target.closest?.('[data-compare-report]') || !memberView.showcase) return;
  const v = memberView, rep = memberReport(v.showcase, v.filings || []);
  window.folioCompare.snapshot(v.name, v.data.display_name || '@' + v.name, rep.rows, {
    top: rep.scope !== 'all', asOf: rep.snap.asOf || rep.pick?.period
  });
});
