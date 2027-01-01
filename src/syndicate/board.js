// ---- The board: this month, quarter or year, next to the S&P 500 over the same days ----
// Percent only, never money: only members who turned their return on, and only results that count on the public board too. The database works
// it out (syndicate_board), from the last market close it has seen.
const SYN_SPANS = { M: ['Month', 'month'], Q: ['Quarter', 'quarter'], YTD: ['Year', 'year'] };
const synBoard = { who: '', stamp: '', data: null, at: 0, busy: false, span: 'Q' };

async function loadSynBoard(force = false) {
  const s = SYN.get(), who = `${accountPlan.user?.id}|${s.made}`, wait = synBoard.data ? 10 * 60e3 : 30e3;
  if (synBoard.who !== who) Object.assign(synBoard, { who, stamp: '', data: null, at: 0, busy: false });
  if (synBoard.busy || (!force && synBoard.stamp === s.stamp && Date.now() - synBoard.at < wait)) return;
  Object.assign(synBoard, { busy: true, stamp: s.stamp });
  const { data } = await SYN.rpc('syndicate_board');
  if (synBoard.who !== who) return;
  Object.assign(synBoard, { busy: false, at: Date.now(), data: data || synBoard.data });
  if (synEl('sy-board') && SYN.view() === 'main') drawSynBoard();
}
function drawSynBoard() { loadSynBoard(); keepFocus(() => talkPut(synEl('sy-board'), synBoardHtml(SYN.get()))); }

function synBoardHtml(s) {
  const d = synBoard.data, [, span] = SYN_SPANS[synBoard.span], head = `<div class="sy-h"><h2>Board</h2><div class="fx-seg" role="group" aria-label="Over">${Object.entries(SYN_SPANS).map(([k, [l]]) => `<button type="button" data-syn-span="${k}" aria-pressed="${k === synBoard.span}">${l}</button>`).join('')}</div></div>`;
  if (!d) return head + (synBoard.at ? '<p class="sy-p">That didn’t load. <button type="button" data-syn="board-again" class="fx-link">Try again</button></p>' : skeletonHtml('people', 3));
  const p = d.periods?.[synBoard.span] || {}, rows = (p.rows || []).map(r => ({ ...r, ret: Number(r.ret) })), bench = p.bench == null ? null : Number(p.bench), rest = synRest(s, d, p, span);
  if (!rows.length) return `${head}${synNobody(s, d, span)}${rest}`;
  // Everyone's bar on one scale, with the S&P 500 in between, where its result belongs.
  const all = [...rows, ...(bench == null ? [] : [{ spx: true, ret: bench }])].sort((a, b) => b.ret - a.ret || Boolean(a.spx) - Boolean(b.spx)), low = Math.min(0, ...all.map(r => r.ret)), wide = Math.max(0, ...all.map(r => r.ret)) - low || 1;
  const bar = (v) => `<i class="sy-bar" aria-hidden="true">${low < 0 ? `<i class="sy-zero" style="left:${(-low / wide * 100).toFixed(1)}%"></i>` : ''}<i style="left:${((Math.min(0, v) - low) / wide * 100).toFixed(1)}%;width:${Math.max(1.5, Math.abs(v) / wide * 100).toFixed(1)}%"></i></i>`;
  const val = (v) => `<b class="${Math.abs(v) < .05 ? '' : v > 0 ? 'fx-up' : 'fx-down'}">${signPct(v)}</b>`;
  let n = 0;
  const list = all.map(r => r.spx ? `<li class="is-spx"><span class="sy-no"></span><span class="sy-face is-tile">${lineIcon('trend')}</span><div><span>S&amp;P 500</span>${bar(r.ret)}</div><b>${signPct(r.ret)}</b></li>`
    : `<li${r.u === accountPlan.username ? ' class="is-me"' : ''}><span class="sy-no">${++n}</span>${synFace(r.u)}<div><button type="button" data-syn-person="${escapeHtml(r.u)}">${r.u === accountPlan.username ? 'You' : escapeHtml(SYN.nameOf(r.u))}</button>${r.to ? `<small>until ${nearDay(r.to)}</small>` : ''}${bar(r.ret)}</div>${val(r.ret)}</li>`).join('');
  return `${head}${synTogether(p, bench)}<ol class="sy-board">${list}</ol>${rest}`;
}
// "Together you're at +4.6%, 1.5 points ahead of the S&P 500."
function synTogether(p, bench) {
  if (p.avg == null) return '<p class="sy-sum">Your average shows here once three people share their return.</p>';
  const avg = Number(p.avg), gap = bench == null ? null : r1(r1(avg) - r1(bench));
  return `<p class="sy-sum">Together you’re at <b>${signPct(avg)}</b>${gap == null ? '.' : gap === 0 ? ', <b>level with</b> the S&amp;P 500.' : `, <b>${fmtPoints(gap)} ${gap > 0 ? 'ahead of' : 'behind'}</b> the S&amp;P 500.`}</p>`;
}
// Nobody is on it yet: because nobody shows their return, or because no result counts yet.
function synNobody(s, d, span) {
  const shown = s.people.length - (d.off || 0);
  return shown ? `<p class="sy-p">${shown === 1 && d.on ? 'You show your return. It’s here' : 'Results are here'} after the next market close that counts for this ${span}.</p>`
    : '<p class="sy-p">Nobody shows their return yet. Once you do, it’s here next to the S&amp;P 500: in percent, never in dollars.</p>';
}
// Under it: what's in the way of theirs, who else is missing, and what the numbers are.
function synRest(s, d, p, span) {
  const line = (text, act = '') => `<div class="sy-why"><p>${text}</p>${act}</div>`, open = '<button type="button" data-page="profile" data-ptab="sharing" class="btn">Open Sharing</button>', m = d.mine || {};
  const mine = !d.on ? line('Your return isn’t on the board. Only you decide.', '<button type="button" data-syn="show-return" class="btn">Show mine</button>') : !p.why ? '' : {
    soon: line('Your result shows up after the next market close.'),
    new: line(`Your record doesn’t go back to the start of this ${span} yet.${m.since ? ` Folio has recorded your portfolio since ${nearDay(m.since)}.` : ''}`),
    broker: line('Results count once your portfolio matches a linked brokerage. Yours doesn’t yet.', open),
    big: line(`${m.big && Number(m.big) > Number(d.max_one) ? `${escapeHtml(m.big_in || 'One stock')} was ${Number(m.big)}% of your portfolio, on average.` : 'One stock was a large part of your portfolio.'} The limit is ${Number(d.max_one)}%, so no single bet decides the board.`),
    risky: line('High-risk positions were over the limit: stocks under $5 and leveraged funds.')
  }[p.why] || line('Your result doesn’t count for this one.');
  const wait = (p.wait || []).filter(u => u !== accountPlan.username).map(u => SYN.nameOf(u)), off = (d.off || 0) - (d.on ? 0 : 1);
  const say = [wait.length ? `No checked result yet: ${andMore(wait)}.` : '', off > 0 ? `${off === 1 ? 'One person keeps' : `${off} people keep`} their return private.` : '', d.as_of && p.rows?.length ? `Up to the market close on ${nearDay(d.as_of)}.` : '', 'Percent only, never dollars, and only results Folio could check. Past returns don’t predict future ones.'].filter(Boolean);
  return `${mine}<p class="sy-fine">${escapeHtml(say.join(' '))}</p>`;
}
