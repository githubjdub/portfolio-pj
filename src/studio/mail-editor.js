// ---- Studio: the email, typed straight into a page that looks like what subscribers get ----
// It's kept in the marks the server reads (supabase/functions/newsletter/template.ts): ## heading, - list, **bold**,
// [text](link), {{first_name}}. mailHtml() draws them the way the server does, and mailMarks() reads them back.
const MAIL_PAGES = [['top-holdings', 'Overview'], ['leaderboard', 'Leaderboard'], ['avatar', 'Your Foo'], ['arena', 'In the Arena'], ['profile', 'Profile'], ['coins-guide', 'How Coins work'], ['membership', 'Membership']];
const mailPage = (page) => `https://${SHARE_SITE}/#/${page}`;
const MAIL_NAME = '<span data-name contenteditable="false">First name</span>\u200b';   // the empty character gives the cursor a place after it

// An address as the server accepts it, or '' when it isn't one. "folioanalyzer.com" and "me@example.com" work too.
function mailUrl(text) {
  const t = String(text || '').trim(), url = /^(https?:\/\/|mailto:)/i.test(t) ? t : /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(t) ? `mailto:${t}` : /^[\w-]+(\.[\w-]+)+([/?#]\S*)?$/.test(t) ? `https://${t}` : '';
  return /^(https?:\/\/|mailto:)[^\s"'<>]+$/i.test(url) ? url.replaceAll('(', '%28').replaceAll(')', '%29') : '';
}

const mailInline = (s) => escapeHtml(s)
  .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (all, text, href) => mailUrl(href) ? `<a href="${href}">${text}</a>` : all)
  .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>').replace(/(^|[\s(])_([^_\s][^_]*)_/g, '$1<i>$2</i>')
  .replace(/\{\{\s*first_name\s*\}\}/gi, MAIL_NAME);
function mailHtml(body) {
  const HEAD = /^\s*#{1,3}\s+/, para = (lines) => lines.length ? `<p>${lines.map(mailInline).join('<br>')}</p>` : '';
  return String(body || '').replace(/\r\n?/g, '\n').split(/\n\s*\n/).map(chunk => {
    const lines = chunk.split('\n').map(l => l.trimEnd()).filter(l => l.trim()), all = (re) => lines.every(l => re.test(l)), items = (re) => lines.map(l => `<li>${mailInline(l.replace(re, ''))}</li>`).join('');
    if (!lines.length) return '';
    if (lines.length === 1 && /^\s*(-{3,}|\*{3,})\s*$/.test(lines[0])) return '<hr>';
    if (HEAD.test(lines[0])) return `<h2>${mailInline(lines[0].replace(HEAD, ''))}</h2>${para(lines.slice(1))}`;
    if (all(/^\s*[-*•]\s+/)) return `<ul>${items(/^\s*[-*•]\s+/)}</ul>`;
    if (all(/^\s*\d+[.)]\s+/)) return `<ol>${items(/^\s*\d+[.)]\s+/)}</ol>`;
    if (all(/^\s*>/)) return `<blockquote>${mailInline(lines.map(l => l.replace(/^\s*>\s?/, '')).join(' '))}</blockquote>`;
    return para(lines);
  }).join('');
}

// The editor's content, or something pasted from another program, as marks. What an email can't show becomes plain text.
function mailMarks(root) {
  const BLOCKS = 'p,div,h1,h2,h3,h4,h5,h6,ul,ol,li,blockquote,hr,pre,table,tbody,thead,tr,td,th,section,article,header,footer,main,aside,figure,dl,dt,dd,address,form,center', out = []; let loose = '';
  const mark = (text, m) => text.split('\n').map(l => l.replace(/^(\s*)(.*?)(\s*)$/, (all, a, t, b) => t ? `${a}${m}${t}${m}${b}` : all)).join('\n');
  const words = (n, bold) => [...n.childNodes].map(c => word(c, bold)).join('');
  function word(c, bold = false) {
    if (c.nodeType === 3) return c.data.replace(/[\u200b\ufeff]/g, '').replace(/\s+/g, ' ');
    if (c.nodeType !== 1 || c.matches('script,style,template,title,meta,link')) return '';
    if (c.matches('br')) return '\n';
    if (c.hasAttribute('data-name')) return '{{first_name}}';
    const { fontWeight: w = '', fontStyle: st = '' } = c.style || {}, b = !bold && (w ? w === 'bold' || Number(w) >= 600 : c.matches('b,strong')), i = !bold && !b && (st ? st === 'italic' : c.matches('i,em'));
    let text = words(c, bold || b); const url = c.matches('a') ? mailUrl(c.getAttribute('href')) : '';
    if (url) text = text.replace(/^(\s*)([^]*?)(\s*)$/, (all, x, t, y) => t ? `${x}[${t.replace(/\s+/g, ' ').replace(/[[\]]/g, '')}](${url})${y}` : all);
    return b ? mark(text, '**') : i ? mark(text, '*') : text;
  }
  const line = (n, bold) => words(n, bold).replace(/\s+/g, ' ').trim(), add = (text) => { if (text) out.push(text); };
  const flush = () => { add(loose.split('\n').map(l => l.trim()).join('\n').replace(/^\n+|\n+$/g, '')); loose = ''; };
  const items = (list) => [...list.children].flatMap(c => { if (c.matches('ul,ol')) return items(c); const inner = [...c.children].filter(x => x.matches('ul,ol')), copy = c.cloneNode(true); copy.querySelectorAll(':scope > ul, :scope > ol').forEach(x => x.remove()); return [line(copy), ...inner.flatMap(items)]; }).filter(Boolean);
  (function walk(n) {
    n.childNodes.forEach(c => {
      const block = c.nodeType === 1 && c.matches(BLOCKS); if (!block && !(c.nodeType === 1 && c.querySelector(BLOCKS))) { loose += word(c); return; }
      flush();
      if (c.matches('h1,h2,h3,h4,h5,h6')) { const t = line(c, true); add(t && `## ${t}`); }
      else if (c.matches('ul,ol')) add(items(c).map((t, i) => c.matches('ol') ? `${i + 1}. ${t}` : `- ${t}`).join('\n'));
      else if (c.matches('blockquote')) { const t = line(c); add(t && `> ${t}`); }
      else if (c.matches('hr')) add('---');
      else { walk(c); flush(); }
    });
  })(root);
  flush(); return out.join('\n\n');
}

// The gray line after the subject in an inbox: the first thing the email says after hello.
function mailTeaser(body) {
  const plain = (s) => s.replace(/^\s*([-*•>]|\d+[.)])\s+/gm, '').replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1$2').replace(/\s+/g, ' ').trim();
  const parts = body.split(/\n\s*\n/).filter(b => !/^\s*(#|-{3,}\s*$)/.test(b)).map(plain).filter(Boolean), text = parts.slice(parts.length > 1 && /^(hi|hey|hello|dear|good \w+)\b.{0,40}$/i.test(parts[0]) ? 1 : 0).join(' ');
  return text.length > 140 ? text.slice(0, 141).replace(/\s+\S*$/, '').replace(/([^.!?…])$/, '$1…') : text;
}

// ---- typing and the buttons above it ----
const mailBox = () => document.getElementById('mail-body');
let mailAt = null;   // where the cursor was in the email
const mailIn = (sel) => { const n = window.getSelection().anchorNode, el = n?.nodeType === 1 ? n : n?.parentElement; return el && mailBox().contains(el) ? el.closest(sel) : null; };   // the part of the email the cursor is in
const mailDo = (command, value) => document.execCommand(command, false, value);
// Puts something in at the cursor. First-name tags are locked only afterwards: Chrome moves a locked one out of its line.
function mailInsert(html) { mailDo('insertHTML', html.replaceAll(' contenteditable="false"', '')); mailBox().querySelectorAll('[data-name]').forEach(n => { n.contentEditable = 'false'; }); }
function mailFocus() {
  const box = mailBox(), sel = window.getSelection(); if (document.activeElement === box && mailIn('#mail-body')) return;   // already there
  box.focus();
  if (mailAt && box.contains(mailAt.startContainer)) { sel.removeAllRanges(); sel.addRange(mailAt); }
  else { sel.selectAllChildren(box); sel.collapseToEnd(); }
}
function mailCursor() {
  const on = Boolean(mailIn('#mail-body')); if (on) mailAt = window.getSelection().getRangeAt(0).cloneRange();
  const is = { b: on && !mailIn('h2') && document.queryCommandState('bold'), h: mailIn('h2'), ul: mailIn('ul, ol'), link: mailIn('a') };
  document.querySelectorAll('#studio-mail-form [data-mail-fmt]').forEach(b => { if (b.dataset.mailFmt in is) b.setAttribute('aria-pressed', String(Boolean(is[b.dataset.mailFmt]))); });
}
function mailFormat(kind) {
  if (kind === 'link') return openMailLink();
  mailFocus();
  if (kind === 'b') mailDo('bold');
  if (kind === 'h') { if (mailIn('ul')) mailDo('insertUnorderedList'); if (mailIn('ol')) mailDo('insertOrderedList'); mailDo('formatBlock', mailIn('h2') ? 'p' : 'h2'); }
  if (kind === 'ul') { if (mailIn('h2')) mailDo('formatBlock', 'p'); mailDo(mailIn('ol') ? 'insertOrderedList' : 'insertUnorderedList'); }
  if (kind === 'name') mailInsert(MAIL_NAME);
  mailCursor();
}
function setMailBody(marks) { const box = mailBox(); box.innerHTML = mailHtml(marks) || '<p><br></p>'; mailAt = null; mailHint(); }
function mailHint() { const box = mailBox(); box.classList.toggle('no-text', !box.textContent.replace(/\u200b/g, '').trim() && !box.querySelector('ul, ol, hr, h2')); }
// Keeps every line in a paragraph, also after everything was deleted.
function mailTyped() {
  const box = mailBox(); if (!box.childNodes.length) { box.innerHTML = '<p><br></p>'; mailAt = null; if (document.activeElement === box) window.getSelection().collapse(box.firstChild, 0); }
  else if ([...box.childNodes].some(n => n.nodeType === 3 && n.data.trim()) && mailIn('#mail-body')) mailDo('formatBlock', 'p');
  mailHint();
}
// Marks typed by hand (**bold**, "- item") are drawn once the cursor leaves, so the page always shows what will be sent.
function mailSettle() {
  if (!document.getElementById('mail-link').classList.contains('hidden')) return;   // choosing a link: the cursor's place still counts
  const box = mailBox(), html = mailHtml(mailMarks(box)), tmp = document.createElement('div'), say = (n) => n.textContent.replace(/[\s\u200b]+/g, ''); tmp.innerHTML = html;
  if (say(tmp) !== say(box)) { box.innerHTML = html || '<p><br></p>'; mailAt = null; mailHint(); }
}
function mailPaste(e) {
  e.preventDefault(); const html = e.clipboardData.getData('text/html'), marks = html ? mailMarks(new DOMParser().parseFromString(html, 'text/html').body) : e.clipboardData.getData('text/plain').trim(), made = mailHtml(marks);
  const one = made.match(/^<p>((?:(?!<\/p>)[^])*)<\/p>$/);   // a single line joins the one it's pasted into
  if (made) mailInsert(one ? one[1] : made);
}

// ---- where a link or the button goes: a Folio page, or an address typed in ----
const mailGoes = (url) => { const own = url && !MAIL_PAGES.some(([p]) => mailPage(p) === url); return `<label>Goes to<select data-mail-goes class="fx-input">${MAIL_PAGES.map(([p, name]) => `<option value="${mailPage(p)}"${mailPage(p) === url ? ' selected' : ''}>${name}</option>`).join('')}<option value=""${own ? ' selected' : ''}>Another page…</option></select></label><label data-mail-own${own ? '' : ' class="hidden"'}>Address<input data-mail-url inputmode="url" maxlength="500" placeholder="https://" value="${own ? escapeHtml(url) : ''}" class="fx-input" /></label>`; };
const mailGoesTo = (el) => el.querySelector('[data-mail-goes]').value || mailUrl(el.querySelector('[data-mail-url]').value);
function openMailLink() {
  mailCursor(); const el = document.getElementById('mail-link'), a = mailIn('a'); if (a) { window.getSelection().selectAllChildren(a); mailCursor(); }
  el.innerHTML = `${mailGoes(a?.getAttribute('href') || mailPage('top-holdings'))}<div class="me-pop-acts"><button type="button" data-mail-link="add" class="btn btn-main btn-sm">${a ? 'Save link' : 'Add link'}</button>${a ? '<button type="button" data-mail-link="off" class="btn btn-sm">Remove link</button>' : ''}<button type="button" data-mail-link="close" class="fx-link">Cancel</button></div>`;
  el.classList.remove('hidden'); el.querySelector('select').focus();
}
function closeMailLink() { const el = document.getElementById('mail-link'); el.classList.add('hidden'); el.innerHTML = ''; }
function setMailLink(act) {
  const el = document.getElementById('mail-link'), url = act === 'add' ? mailGoesTo(el) : '', name = el.querySelector('select').selectedOptions[0].text;
  if (act === 'add' && !url) { const i = el.querySelector('[data-mail-url]'); setMailMsg('That address doesn’t look right.', 'error'); return i.focus(); }
  closeMailLink(); mailFocus();
  if (act === 'off') mailDo('unlink');
  else if (act === 'add' && window.getSelection().isCollapsed) mailInsert(`<a href="${escapeHtml(url)}">${escapeHtml(MAIL_PAGES.some(([p]) => mailPage(p) === url) ? name : url.replace(/^(https?:\/\/|mailto:)/, ''))}</a>\u200b`);
  else if (act === 'add') mailDo('createLink', url);
  mailCursor();
}
function paintMailButton(open = false) {
  const el = document.getElementById('mail-cta'), { label, url } = studioMail.cta;
  el.innerHTML = !label && !open ? '<button type="button" data-mail-cta="open" class="me-add">Add a button</button>'
    : `<button type="button" data-mail-cta="open" class="me-cta" title="Change the button">${escapeHtml(label || 'Button')}</button>${open ? `<div class="me-pop"><label>Button says<input data-mail-label maxlength="40" value="${escapeHtml(label)}" class="fx-input" /></label>${mailGoes(url)}<div class="me-pop-acts"><button type="button" data-mail-cta="done" class="btn btn-main btn-sm">Done</button><button type="button" data-mail-cta="off" class="btn btn-sm">Remove button</button></div></div>` : ''}`;
  if (open) el.querySelector('[data-mail-label]').select();
}

// ---- ready-made emails: only what's on right now, with today's amounts and dates ----
function mailTopics() {
  const D = studioGifts.data || {}, y = window.folioMonth.yearNow(), b = D.monthly?.board, c = D.monthly?.checkin, f = D.friends, list = [], ends = new Date(D.launch?.ends || 0);
  const by = new Date(ends - 1000).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'America/Los_Angeles' });
  if (ends > Date.now() && D.launch.coins > 0) list.push({ id: 'launch', name: 'Grand Opening gift', title: 'Your Grand Opening gift is waiting', cta: ['Open my gift', 'top-holdings'],
    text: `Folio’s Grand Opening is on, and every member gets a gift: **${fmtCount(D.launch.coins)} Coins** and the Founding 2026 badge. Log in at least once by ${by} to get it.`,
    more: `Already opened yours? Tell a friend. They get the same gift if they join by ${by}.` });
  if (y) list.push({ id: 'year', name: `Your ${y.year} card`, title: y.done ? `Your ${y.year} in Folio is ready` : `Your ${y.year} in Folio, so far`, cta: ['See my card', 'top-holdings'],
    text: 'Your return, your best holding, your dividends, your badges and your Foo, all on one card. Had a rough year? It starts with your best month instead.',
    more: `${y.done ? 'Show it off or keep it to yourself.' : 'The finished card is ready on January 1.'} Only percentages go on it, so your dollar amounts stay private.` });
  if (b?.enabled && b.coins > 0) list.push({ id: 'board', name: 'Leaderboard Coins', title: `${fmtCount(b.coins)} Coins for ${boardPart(b.share)}`, cta: ['See the leaderboard', 'leaderboard'],
    text: `${b.since > TODAY_STR.slice(0, 7) ? `The first month is ${fullMonth(b.since)}. Finish it` : 'Finish the month'} ${b.share >= 100 ? 'on the board' : `in ${topPart(b.share)}`} and you get **${fmtCount(b.coins)} Coins** to spend on Foo. It’s free to join.`,
    more: `How to get on it:\n\n${['Make your profile public.', 'Join the Returns board. People see a percentage, never dollar amounts.', b.broker_only && 'Link a brokerage. Your holdings and buy dates have to match it.', `Be ${b.share >= 100 ? 'on the board' : `in ${topPart(b.share)}`} when the month ends.`].filter(Boolean).map((t, i) => `${i + 1}. ${t}`).join('\n')}\n\nFolio confirms every return itself, from what each portfolio held at every market close.` });
  if (c?.enabled && c.coins > 0) list.push({ id: 'check', name: 'Monthly check-in', title: 'A quick check-in, once a month', cta: ['Check in', 'top-holdings'],
    text: `Confirm what you own, see how your month went and get **${fmtCount(c.coins)} Coins**. It takes a few seconds.`, more: 'You’ll find it at the top of your Overview.' });
  if (f?.coins > 0) list.push({ id: 'friend', name: 'Bring a friend', title: `Bring a friend, get ${fmtCount(f.coins)} Coins`, cta: ['Get my link', 'coins-guide'],
    text: `Send a friend your own Folio link. When they join and add their first stock, you get **${fmtCount(f.coins)} Coins** and so do they. The first time, a tin-can phone for your Foos comes with it.`,
    more: `Your link is in the account menu, under **Bring a friend**. It counts for people who are new to Folio, up to ${fmtCount(f.most)} friends a ${f.per || 'month'}.` });
  for (const s of (D.seasons || []).filter(s => s.open)) {
    const called = seasonCalled(s.id), until = monthDay(seasonDates(s).to), names = (s.items || []).slice(0, 3).map(i => i.name.replace(/'/g, '’')), like = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
    list.push(s.enabled && s.coins > 0 ? { id: s.id, name: `${seasonName(s.id)} gift`, title: `Your ${called} gift is waiting`, cta: ['Claim my gift', 'top-holdings'],
      text: `Log in at least once by ${until} and it’s yours. There are **${fmtCount(s.coins)} Coins** inside${like ? `, and things for your Foo like ${like}` : ''}.`, more: `What you claim is yours to wear all year. After ${until}, it’s gone until next year.` }
      : { id: s.id, name: `${seasonName(s.id)} items`, title: `The ${called} set is here until ${until}`, cta: ['Dress up my Foo', 'avatar'], text: 'Get this season’s things for your Foo before they go. What you pick up is yours to wear all year.', more: 'After that, they’re gone until next year.' });
  }
  return list;
}
function mailStarts() {
  const list = mailTopics(), hi = 'Hi {{first_name}},', one = (t) => ({ subject: t.title, body: [hi, t.text, t.more].join('\n\n'), cta: t.cta });
  return [...(list.length > 1 ? [{ id: 'news', name: 'What’s new', subject: 'What’s new in Folio', body: [hi, 'Here’s what’s going on in Folio right now.', ...list.flatMap(t => [`## ${t.title}`, t.text])].join('\n\n'), cta: ['Open Folio', 'top-holdings'] }] : []),
    ...list.map(t => ({ id: t.id, name: t.name, ...one(t) })), { id: 'blank', name: 'Blank', subject: '', body: '' }];
}
function paintMailStarts() {
  const el = document.getElementById('mail-starts'), html = mailStarts().map(s => `<button type="button" data-mail-start="${escapeHtml(s.id)}" class="fx-chip">${escapeHtml(s.name)}</button>`).join('');
  if (el.dataset.now !== html) { el.innerHTML = html; el.dataset.now = html; }
}
function startMail(id) {
  const s = mailStarts().find(x => x.id === id), before = mailDraft(), own = (before.subject || before.body) && JSON.stringify(before) !== studioMail.made; if (!s) return;
  fillMail({ subject: s.subject, body: s.body, ctaLabel: s.cta?.[0] || '', ctaUrl: s.cta ? mailPage(s.cta[1]) : '' });
  studioMail.made = JSON.stringify(mailDraft()); mailChanged();
  if (own) window.showToast('Your last draft was replaced.', 'info', { label: 'Undo', run: () => { if (!studioMail.sending) { fillMail(before); mailChanged(); } } });
  if (id === 'blank') document.getElementById('mail-subject').focus();
}
