// ---- You vs Wall Street vs Washington (the top of the Arena): four columns on one zero line, best first ----
// You, the average well-known hedge fund, the average member of Congress and the S&P 500, all counted without dividends.
// Free for everyone, and never next to anything that sells Pro: what members of Congress report may not be used to promote anything.
// The number puts this file ahead of arena.js, which draws as soon as it's read.
const RACE_ICONS = {
  fund: 'M3.5 8h17v11.5h-17zM8.5 8V5h7v3M3.5 13h17M12 12v2.2',
  congress: 'M12 2.5v2.3M7.5 10.5a4.5 4.5 0 0 1 9 0M5.5 10.5h13M7 10.5V17M10.4 10.5V17M13.6 10.5V17M17 10.5V17M4.5 17h15M3 20.5h18',
  spy: 'M3 17l6-6 4 4 8-8M14 7h7v7'
};
const RACE_SPAN = { '3M': 'Over the past 3 months', YTD: 'So far this year', '1Y': 'Over the past year', '3Y': 'Over the past 3 years' };
const RACE_TITLE = '<h3 class="race-kick">You vs Wall Street vs Washington</h3>';

// Who's ahead, in words. The gaps come from the rounded numbers under the columns, so the two always agree.
function raceWords(you, fund, congress, period) {
  const funds = [r1(r1(you) - r1(fund)), 'Wall Street', 'the average hedge fund'], members = [r1(r1(you) - r1(congress)), 'Washington', 'the average member of Congress'], same = Math.sign(funds[0]) === Math.sign(members[0]);
  const [a, b] = [funds, members].sort((x, y) => same ? x[0] - y[0] : y[0] - x[0]);   // the order of the columns, or the one you're ahead of first
  const side = (n) => n > 0 ? 'ahead of' : n < 0 ? 'behind' : 'level with', made = ([n, , who]) => n ? `${fmtPoints(n)}${period === '3Y' ? ' a year' : ''} ${n > 0 ? 'more' : 'less'} than ${who}` : `the same as ${who}`;
  return { title: !same ? `You’re ${side(a[0])} ${a[1]}, ${side(b[0])} ${b[1]}` : a[0] > 0 ? 'You’re ahead of both' : a[0] < 0 ? 'They’re both ahead for now' : 'You’re level with both',
    text: `${RACE_SPAN[period]} you made ${made(a)} and ${made(b)}.` };
}
// What takes your place while there's no number for you: what to do, or when you join. [title, text, button]
function raceWait(me, period) {
  return {
    loading: ['Working out your return…', 'Your column shows up here in a moment.'],
    nodates: ['Where would you land?', 'Add buy dates to your trades and Folio puts you in. Only you see it.', '<button type="button" data-page="transactions" class="btn btn-main">See my trades</button>'],
    late: ['Your spot is waiting', `You’re at ${signPct(me.own || 0)} since your first trade on ${me.from ? nearDay(me.from) : ''}. Everyone here is measured over the whole period, so you join ${me.from ? joinWords(me, period) : 'later'}.`],
    new: ['Your spot is waiting', 'Your trades are brand new. Your return shows up here in a few days.'],
    short: ['Your spot is waiting', 'Your trades don’t go back far enough for this period yet.'],
    noprice: ['Prices aren’t available right now', 'Your column shows up here once they load. Try again in a minute.']
  }[me.why] || ['Where would you land?', 'Add what you own and when you bought it, and Folio puts you in. Only you see it.', '<button type="button" onclick="window.openHoldingModal()" class="btn btn-main">Add a holding</button>'];
}

// me: myReturn(). fund, congress: { average, middle, n } from fundVsCongress(). spy: the index over the same period, if it's known.
function raceHtml({ period, me, fund, congress, spy }) {
  const has = Number.isFinite(me.v), yr = period === '3Y', known = Number.isFinite(spy), of = (x) => yr ? 'a year' : `average of ${fmtCount(x.n)}`;
  const cols = [has && { k: 'you', v: me.v }, { k: 'fund', v: fund.average, est: true }, { k: 'congress', v: congress.average, est: true }, known && { k: 'spy', v: spy }]
    .filter(Boolean).map(c => ({ ...c, v: r1(c.v) })).sort((a, b) => b.v - a.v);
  const all = cols.map(c => c.v), lo = Math.min(0, ...all), span = Math.max(0, ...all) - lo || 1, who = { you: ['You', yr && has ? 'a year' : has ? 'no dividends' : 'your portfolio'], fund: ['Hedge funds', of(fund)], congress: ['Congress', of(congress)], spy: ['S&amp;P 500', yr ? 'a year' : 'the market'] };
  const face = (k) => k === 'you' ? avatarImg('@me', 'w-full h-full') : `<svg viewBox="0 0 24 24"><path d="${RACE_ICONS[k]}"/></svg>`;
  const col = (c) => `<li class="race-col is-${c.k}${c.v < 0 ? ' is-down' : ''}${c.wait ? ' is-waiting' : ''}" tabindex="0" data-race="${c.k}" style="--v:${((c.wait ? 0.34 : Math.abs(c.v) / span)).toFixed(4)}">
      <span class="race-plot" aria-hidden="true"><i></i><span class="race-face">${face(c.k)}</span></span>
      <b>${who[c.k][0]}</b><strong>${c.wait ? '?' : `${c.est ? '≈' : ''}${signPct(c.v)}`}</strong><small>${who[c.k][1]}</small></li>`;
  const say = has ? raceWords(me.v, fund.average, congress.average, period) : null, [title, text, act = ''] = say ? [say.title, say.text] : raceWait(me, period);
  return `<div class="race"><div class="race-say">${RACE_TITLE}<h4>${title}</h4><p>${text}</p>${act}</div>
      <p class="race-go">${SHOW_RANKS ? `<button type="button" onclick="window.openBoard('congress', '${period}')" class="fx-link">${has ? 'See where you’d rank in Congress' : 'See Congress ranked'}</button>` : ''}<button type="button" data-page="hedge-funds" class="fx-link">See what the winners own that you don’t</button></p>
      <ol class="race-cols" style="--n:${cols.length + (has ? 0 : 1)};--zero:${(-lo / span).toFixed(4)}">${[...(has ? [] : [{ k: 'you', wait: true }]), ...cols].map(col).join('')}</ol></div>
    <p class="race-note">≈ Estimated from public filings, which come out up to 45 days late: the US stocks ${fmtCount(fund.n)} well-known funds report owning, and the trades ${fmtCount(congress.n)} members of Congress report. A few big winners can lift an average: the middle fund made ${signPct(r1(fund.middle))} and the middle member ${signPct(r1(congress.middle))}${yr ? ' a year' : ''}. Everyone here is counted without dividends. Past returns don’t predict future ones.</p>`;
}
