// Start from the real portfolio value until someone types their own figure.
const typedValue = new Set();
function seedStartValue(id, value) {
  const el = document.getElementById(id);
  if (typedValue.has(id) || !(value > 0)) return;
  el.value = Math.round(value);
}

// Motion for questions: the old one fades out, the next eases in (Foo's words, then the answers), and Back turns it around.
const qMotion = {
  reduce: () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  wait: (ms) => new Promise(r => setTimeout(r, ms)),
  async leave(card, dir = 1) {
    if (!card || qMotion.reduce()) return;
    card.classList.toggle('fx-q-rev', dir < 0); card.classList.add('fx-q-leave');
    await qMotion.wait(150);
  },
  enter(card, dir = 1, first = false) {
    clearTimeout(card.qDone); card.classList.remove('fx-q-enter', 'fx-q-leave', 'fx-q-rev', 'fx-q-first'); void card.offsetWidth;   // starts over when the last one is still moving
    card.classList.add('fx-q-enter'); card.classList.toggle('fx-q-rev', dir < 0); if (first) card.classList.add('fx-q-first');
    card.qDone = setTimeout(() => card.classList.remove('fx-q-enter', 'fx-q-rev', 'fx-q-first'), 1100);
  },
  async pick(btn) { btn?.classList.add('fx-q-picked'); await qMotion.wait(qMotion.reduce() ? 60 : 200); }
};

// ---- Foo asks: one question at a time ----
// On the pages that need a few answers (askFirst, below) and in the Share window.
// cfg: { steps, answers, foo, intro: said before the first one, doneLabel, skipLabel, onSkip(a), onDone(a), focus: they asked for it }
// A step: { id, q, type, hint, lead: a short line before the question, foo: how Foo stands, when(a): whether to ask it }, and by type below.
// when(a) says yes until an answer rules it out, so the count goes down along the way, never up (unless Foo says there are more).
//   choice  opts [[value, title, line under it]]. Without lines they go side by side
//   money   chips [[amount, label]], need: what to say when it's left blank. Without it, blank is 0
//   num     min, max, unit, chips, check(v, a): what's wrong with it
//   select  opts [[value, label]], none: the first line, for no answer
//   custom  html(a), read(host, a): what's wrong with it
// q, hint, lead, foo, chips and opts can each be a function of the answers so far.
let askCount = 0;
// "250,000", "$250k" and "1.2m" all read as amounts.
const amountIn = (text) => { const m = String(text).replace(/[\s,$]/g, '').match(/^(\d+\.?\d*|\.\d+)([km]?)$/i); return m ? Number(m[1]) * ({ k: 1e3, m: 1e6 }[m[2].toLowerCase()] || 1) : NaN; };
window.stepFlow = function stepFlow(host, cfg) {
  const f = { i: 0, a: cfg.answers || {}, shown: null, busy: false }, id = `ask-${++askCount}`;
  const steps = () => cfg.steps.filter(st => !st.when || st.when(f.a)), val = (v) => (typeof v === 'function' ? v(f.a) : v) ?? '', esc = (v) => escapeHtml(String(v));
  host.innerHTML = `<div data-sf-card class="ask"><div class="ask-top"><div class="ask-bar" aria-hidden="true"><i></i></div><span class="ask-count"></span><button type="button" data-sf-skip class="ask-skip"></button></div>
    <div class="ask-talk"><img class="ask-foo" alt="" /><div class="ask-say" data-q style="--q-i:0"></div></div>
    <div class="ask-rest"><div class="ask-body"></div><p data-sf-error class="ask-error" role="alert"></p><div class="ask-end"></div></div></div>`;
  const card = host.firstElementChild, part = (name) => card.querySelector(`.ask-${name}`), box = () => card.querySelector('[data-sf-input]');
  const typed = (st, now, money) => {
    const chips = [].concat(val(st.chips) || []).map(c => Array.isArray(c) ? c : [c, c]);
    return `<div class="ask-num">${money ? '<i aria-hidden="true">$</i>' : ''}<input data-sf-input type="text" inputmode="${money ? 'decimal' : 'numeric'}" autocomplete="off" maxlength="15" value="${esc(now ?? '')}" placeholder="0" aria-labelledby="${id}" />${st.unit ? `<span>${esc(st.unit)}</span>` : ''}${money ? '<output data-sf-echo aria-hidden="true"></output>' : ''}</div>
      ${chips.length ? `<div class="ask-chips">${chips.map(([v, t]) => `<button type="button" data-sf-chip="${esc(v)}" class="ask-chip">${esc(t)}</button>`).join('')}</div>` : ''}`;
  };
  const body = {
    choice: (st, now) => { const opts = val(st.opts); return `<div class="ask-opts${opts.some(o => o[2]) ? '' : ' is-short'}" role="group" aria-labelledby="${id}">${opts.map(([v, t, d], k) => `<button type="button" data-q style="--q-i:${1 + k}" data-sf-choice="${esc(v)}" aria-pressed="${String(now ?? '') === String(v)}" class="ask-opt"><b>${esc(t)}</b>${d ? `<span>${esc(d)}</span>` : ''}</button>`).join('')}</div>`; },
    money: (st, now) => typed(st, now || '', true), num: (st, now) => typed(st, now), custom: (st) => st.html(f.a),
    select: (st, now) => `<select data-sf-input class="ask-pick" aria-labelledby="${id}"><option value="">${esc(st.none)}</option>${val(st.opts).map(([v, t]) => `<option value="${esc(v)}" ${now === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`
  };
  // How the amount being typed reads, so a zero too many shows.
  const echo = () => { const out = card.querySelector('[data-sf-echo]'), v = out && amountIn(box().value); if (out) out.textContent = v >= 1000 ? `$${v.toLocaleString('en-US')}` : ''; };
  function draw(dir = 1) {
    const list = steps(); f.i = Math.min(f.i, list.length - 1);
    const st = list[f.i], n = list.length, first = f.shown === null, last = f.i === n - 1, lead = first || !f.i ? cfg.intro : val(st.lead) || (last && n > 2 ? 'Last one.' : ''), hint = val(st.hint);
    const pose = `avatar/poses/${val(st.foo) || cfg.foo || 'ask'}.webp?v=17`, foo = part('foo'); if (foo.getAttribute('src') !== pose) foo.src = pose;
    card.classList.toggle('is-one', n === 1);
    part('bar').firstElementChild.style.width = `${Math.round((f.i + (first ? 0 : 1)) / n * 100)}%`; if (first) requestAnimationFrame(() => { part('bar').firstElementChild.style.width = `${Math.round(100 / n)}%`; });
    part('count').innerHTML = `<span class="sr-only">Question </span>${f.i + 1} of ${n}`; part('skip').textContent = cfg.skipLabel || (f.i ? 'Skip the rest' : 'Skip');
    part('say').innerHTML = `${lead ? `<p class="ask-lead">${esc(lead)}</p>` : ''}<h3 id="${id}" tabindex="-1">${esc(val(st.q))}</h3>${hint ? `<p class="ask-hint">${esc(hint).replace(/\/(?=\w)/g, '/<wbr>')}</p>` : ''}`;
    part('body').innerHTML = `<div ${st.type === 'choice' ? '' : 'data-q style="--q-i:1"'}>${body[st.type](st, f.a[st.id])}</div>`; part('error').textContent = '';
    part('end').innerHTML = `${f.i ? '<button type="button" data-sf-back class="btn btn-md">Back</button>' : '<span></span>'}${st.type === 'choice' ? '' : `<button type="button" data-sf-next class="btn btn-go btn-md">${esc(last ? cfg.doneLabel || 'Done' : 'Next')}</button>`}`;
    echo(); qMotion.enter(card, dir, first); f.shown = st.id;
    if (first && !cfg.focus) return;   // the page just opened: no keyboard popping up on a phone
    if (card.getBoundingClientRect().top < 0) card.scrollIntoView({ block: 'start' });
    // On a phone the keyboard would cover answers that can be pressed.
    const press = matchMedia('(pointer: coarse)').matches && card.querySelector('.ask-chip'); (!press && card.querySelector('.ask-body input, .ask-body select') || card.querySelector('h3')).focus({ preventScroll: true });
  }
  // Fades this one out, then draws the next (dir 1) or the one before (dir -1).
  async function go(dir) { f.busy = true; try { await qMotion.leave(card, dir); f.i = Math.max(0, f.i + dir); draw(dir); } finally { f.busy = false; } }
  // Takes the answer in the box, or says what's wrong with it.
  async function take(st) {
    if (st.type === 'choice') return '';
    if (st.type === 'custom') return st.read ? st.read(host, f.a) : '';
    const raw = box().value.trim(), money = st.type === 'money', v = money ? (raw === '' && !st.need ? 0 : amountIn(raw)) : Number(raw || NaN);
    if (st.type === 'select') { f.a[st.id] = raw; return ''; }
    const wrong = money ? (!(v >= 0) || st.need && !v ? st.need || 'Type an amount, or leave it blank for 0.' : '') : !(v >= st.min && v <= st.max) ? `Type a number from ${st.min} to ${st.max}.` : st.check?.(v, f.a);
    if (!wrong) f.a[st.id] = money ? v : Math.round(v);
    return wrong || '';
  }
  async function next() {
    if (f.busy) return; f.busy = true; const btn = card.querySelector('[data-sf-next]'); if (btn) btn.disabled = true;
    let wrong = ''; try { wrong = await take(steps()[f.i]); } finally { f.busy = false; if (btn) btn.disabled = false; }
    if (wrong) { part('error').textContent = wrong; box()?.focus(); return; }
    if (f.i >= steps().length - 1) cfg.onDone(f.a); else go(1);
  }
  host.onclick = (e) => {
    const at = (name) => e.target.closest(`[data-sf-${name}]`); if (f.busy) return;
    if (at('choice')) { const b = at('choice'); f.a[steps()[f.i].id] = b.dataset.sfChoice; f.busy = true; qMotion.pick(b).then(() => { f.busy = false; next(); }); }
    else if (at('chip')) { box().value = at('chip').dataset.sfChip; echo(); next(); }
    else if (at('next')) next(); else if (at('back')) go(-1); else if (at('skip')) cfg.onSkip(f.a);
  };
  host.oninput = () => { part('error').textContent = ''; echo(); };
  host.onkeydown = (e) => { if (e.key === 'Enter' && e.target.matches('input, select')) { e.preventDefault(); next(); } };
  draw();
};

// ---- Pages that need a few answers: Foo asks for them the first time someone opens one ----
// Once, and not when there are answers already. Skipping counts too. "Answer the questions again" on the page brings them back.
// pageAsks[page]: a cfg for stepFlow, with known(): there are answers already, now(): what they are, save(a): puts them on the page (only the ones
// given, when the rest is skipped), and show: the result to bring into view. In src/tools/questions.js, and the screener's in 12-research.js.
// Kept with their settings: asked { page: true }.
const pageAsks = {}, ASKED_BEFORE = { retirement: 'retIntroDone', 'net-worth': 'nwIntroDone' };   // the names two of them were saved under
const askPanel = (id) => document.getElementById(`panel-${id}`), isAsking = (id) => Boolean(askPanel(id)?.classList.contains('is-asking'));
// True while the page is asking. Its answers may still be on their way from the account: it looks again on every update, and puts the questions away.
function askFirst(id) {
  const q = pageAsks[id], panel = askPanel(id), who = accountPlan.user?.id || null; if (!q) return false;
  if (q.on && q.who !== who) closeAsk(id);   // someone else logged in: these aren't their answers
  if (!q.again && (state.settings.asked?.[id] || state.settings[ASKED_BEFORE[id]] || q.known())) { if (isAsking(id)) { closeAsk(id); window.folioTours.opened(id); } return false; }
  if (q.on) return true;
  panel.classList.add('is-asking'); q.since ||= performance.now();
  if (!q.again && (planPending() || !window.prefSync.settled()) && performance.now() - q.since < 5000) { clearTimeout(q.timer); q.timer = setTimeout(() => { if (state.activeTab === id) updateAll(); }, 250); return true; }
  let host = panel.querySelector(':scope > .ask-host'); if (!host) { host = document.createElement('div'); host.className = 'ask-host'; panel.querySelector('.page-head').after(host); }
  const first = !q.again, count = (how) => first && noteTour(`ask:${id}`, how);
  const end = (done) => (a) => {
    count(done ? 'done' : 'skipped'); q.save(a); state.settings = { ...state.settings, asked: { ...state.settings.asked, [id]: true } }; StorageEngine.save();
    closeAsk(id); updateAll(); window.scrollTo(0, 0);
    if (done) { [...document.querySelectorAll(q.show)].find(x => x.getClientRects().length)?.scrollIntoView({ block: 'center' }); window.folioTours.opened(id); } else window.folioTours.rest();
  };
  q.on = true; q.who = who; count('began'); window.stepFlow(host, { ...q, answers: q.again ? q.now() : {}, focus: q.again, onSkip: end(false), onDone: end(true) });
  return true;
}
function closeAsk(id) { const q = pageAsks[id]; q.on = q.again = false; askPanel(id).classList.remove('is-asking'); askPanel(id).querySelector(':scope > .ask-host')?.replaceChildren(); }
function askAgain(id) { closeAsk(id); pageAsks[id].again = true; updateAll(); window.scrollTo(0, 0); }
document.addEventListener('click', (e) => { const id = e.target.closest?.('[data-ask-again]')?.dataset.askAgain; if (pageAsks[id]) askAgain(id); });
