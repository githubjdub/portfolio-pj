// ---- The chat of a syndicate: the conversation of talk.js with more than one other person, and lines Folio adds itself ----
// Who joined, a badge someone earned, and the trades of whoever shares them come in as notes (20270331000000_syndicates.sql).
// Words that sound like putting money together. Under such a message there's the rule everyone agreed to.
const POOL_WORDS = new RegExp(['\\bpool(ing)? (our |your |the |some |all |everyone.?s )?(money|cash|savings|capital)\\b', '\\bpool(ing)? (it |this |our \\w+ )?together\\b', '\\bpool in\\b', '\\b(let.?s|we|everyone|everybody|you|all) (can |could |should |all |each )?chips? in\\b',
  '\\b(everyone|everybody|each of us|we (all|each))\\b.{0,16}\\b(puts?|throws?|pays?|sends?)\\b.{0,16}(\\bin together\\b|\\$\\s?\\d)', '\\b(open|start|make|create|set up) (a|an|one|our) (joint|shared|group|common) (brokerage |trading |investment )?(account|pot)\\b',
  '\\bi(.ll| will| can|.m going to) (invest|trade|manage) ((your|our|the|everyone.?s) money|(it )?for (you|us|everyone))\\b'].join('|'), 'i');
// "You and Theo own it too.": who else owns it, of those who show what they own. u: whoever shared it, bought: they just bought it themselves.
function alsoOwn(t, ticker, u, bought) {
  const who = [...(u !== accountPlan.username && talkOwns(ticker) ? ['You'] : []), ...(t.own[ticker] || []).filter(x => x !== u).map(x => window.folioSyndicate.nameOf(x))];
  return who.length ? `${andMore(who)} ${who.length > 1 || who[0] === 'You' ? 'own' : 'owns'} it${bought ? ' too' : ''}.` : '';
}
const GROUP = {
  calls: { open: 'syndicate_open', say: 'syndicate_say', remove: 'syndicate_unsay' }, to: () => ({}), gone: 'It’s gone for everyone.',
  title: (t) => `${talkName(t)}, chat`, from: (m) => m.note ? `note ${m.id}` : m.me ? 'me' : m.u, who: (t, m) => m.name || window.folioSyndicate.nameOf(m.u), stock: (t, m, traded) => alsoOwn(t, m.share.t, m.u, traded && m.share.s !== 'sell'),
  took(t, data) {
    const S = window.folioSyndicate; Object.assign(t.own, data.own);
    Object.entries(data.gone_by || {}).forEach(([id, by]) => { const m = t.rows.find(r => r.id === Number(id)); if (m) m.by = by; });
    if (data.stamp && data.stamp !== S.get()?.stamp) S.load(true);   // someone joined, left or pinned something
    // New messages push the oldest ones out (20270403000000_chat_limit.sql). They leave the screen too, but not while someone is reading further up.
    if (!data.from) return;
    t.keep = data.keep; if (talkAtEnd()) t.rows = t.rows.filter(r => r.id >= data.from);
    t.whole = t.rows[0]?.id <= data.from; if (t.whole) t.more = false;   // the oldest one the chat still has is here
  },
  said: (t, m) => window.folioSyndicate.said({ id: m.id, u: m.u, name: m.name, at: m.at, text: m.text?.slice(0, 160), share: m.share, note: m.note, gone: m.gone }),
  opened() {},
  // They were removed, or it was closed: the page says so.
  lost(t, error) { if (!['not_in', 'closed', 'barred'].includes(error.message)) return false; window.folioSyndicate.load(true); return true; },
  gate: (t) => window.folioDM.gateHtml(t.gate || window.folioSyndicate.get()?.ready),
  head: () => '', none: () => '',
  intro(t) {
    const S = window.folioSyndicate, s = S.get(), me = S.me(), late = me && !t.whole && Date.parse(me.joined) - Date.parse(s.made) > 60e3;
    return `<div class="tk-intro">${crestHtml(s)}<b>${escapeHtml(s.name)}</b>${synAbout(s.bio)}${late ? `<p>You joined on ${nearDay(me.joined.slice(0, 10))}. What was written before that isn’t shown.</p>` : ''}${t.keep ? `<small>The chat keeps its newest ${t.keep} messages.</small>` : ''}
      ${s.people.length < 2 ? '<button type="button" data-syn="invite" class="btn btn-main">Invite friends</button>' : ''}</div>`;
  },
  // Their own, or as the founder or a co-lead anyone's. A co-lead can't take away what the founder wrote.
  mayDelete(t, m) { const S = window.folioSyndicate; return Boolean(m.me) || (S.leads() && (S.get().role === 'founder' || S.person(m.u)?.role !== 'founder')); },
  goneText: (t, m) => m.by ? `Deleted by ${m.by === accountPlan.username ? 'you' : window.folioSyndicate.nameOf(m.by)}` : 'Message deleted',
  care: (m) => POOL_WORDS.test(m.text || '') ? SYN_PLEDGE : '',
  report: (t, m) => reportSyndicate({ message: m }),
  // Whose message it is, once at the start of what they wrote in one go.
  start: (t, m) => { const name = escapeHtml(GROUP.who(t, m)); return `<button type="button" data-syn-person="${escapeHtml(m.u)}" class="tk-face" aria-label="${name}">${avatarImg(m.u, 'w-full h-full')}</button><b class="tk-from">${name}</b>`; },
  note(t, m) {
    const n = m.note, who = m.me ? 'You' : GROUP.who(t, m), name = escapeHtml(who), list = n.list || [], line = (text) => `<li class="tk-time is-note" data-row="${m.id}">${text}</li>`;
    if (n.k === 'made') return line(`${name} started the syndicate`);
    if (n.k === 'joined') return line(`${name} joined`);
    if (n.k === 'lead') return line(`${name} ${m.me ? 'lead' : 'leads'} the syndicate now`);
    if (!list.length) return '';
    const said = (x) => `${x.s === 'sell' ? 'sold' : 'bought'} ${escapeHtml(x.t)}`, one = list.length === 1;
    const rows = n.k === 'trades' ? list.map(x => `<button type="button" data-feed-stock="${escapeHtml(x.t)}">${tickHtml(x.t)}<span><b>${one ? `${name} ${said(x)}` : capital(said(x))}</b><small>${escapeHtml([nearDay(x.d), alsoOwn(t, x.t, m.u, x.s !== 'sell')].filter(Boolean).join(' · '))}</small></span></button>`)
      : list.map(x => { const b = BADGES.find(y => y.id === x.b); return b ? `<div>${badgeArt(b.id, { size: 40, level: x.l || 1 })}<span><b>${one ? `${name} earned ${escapeHtml(b.name)}` : escapeHtml(b.name)}</b><small>${escapeHtml(b.earned)}</small></span></div>` : ''; }).filter(Boolean);
    if (!rows.length) return '';
    return `<li class="tk-note" data-row="${m.id}">${one ? '' : `<p>${name} ${n.k === 'trades' ? `shared ${list.length} trades` : `earned ${rows.length} badges`}</p>`}${rows.slice(0, 5).join('')}${rows.length > 5 ? `<small>and ${rows.length - 5} more</small>` : ''}</li>`;
  }
};
