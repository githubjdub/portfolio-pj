// ---- Settings: notifications for everyone, and for whoever leads it the name, the crest and who can join ----
// The name, the description and the crest, in the steps to start one and in the window that changes them. v holds what was picked.
const SYN_PICKS = { symbol: 'Symbol', shape: 'Shape', color: 'Color' };
function synFields(v, locked = false) {
  const pic = (kind, [, x]) => kind === 'symbol' ? `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${x}"/></svg>` : kind === 'shape' ? `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="${x}" fill="currentColor"/></svg>` : `<i style="background:${x}"></i>`;
  const picks = (kind) => `<fieldset class="sy-picks"${locked ? ' disabled' : ''}><legend>${SYN_PICKS[kind]}</legend><div>${Object.entries(CREST[kind]).map(([id, one]) => `<button type="button" data-kind="${kind}" data-id="${id}" aria-pressed="${v[kind] === id}" aria-label="${one[0]}" title="${one[0]}">${pic(kind, one)}</button>`).join('')}</div></fieldset>`;
  return `<label class="sy-label" for="sy-name">Name</label><input id="sy-name" type="text" class="fx-input" maxlength="24" autocomplete="off" placeholder="Like “Kitchen Table”" value="${escapeHtml(v.name)}" /><p role="alert" class="ck-say" data-wrong="name"></p>
    <label class="sy-label" for="sy-bio">What is it about? <span>Optional</span></label><textarea id="sy-bio" class="fx-input" rows="2" maxlength="140" placeholder="Like “Old friends comparing notes. We hold for years.”">${escapeHtml(v.bio)}</textarea><p role="alert" class="ck-say" data-wrong="bio"></p>
    <p class="sy-fine is-tight">${SYN_PLEDGE}</p>${Object.keys(SYN_PICKS).map(picks).join('')}`;
}
function synFieldsOn(root, v, changed) {
  root.addEventListener('input', (e) => { const k = { 'sy-name': 'name', 'sy-bio': 'bio' }[e.target.id]; if (!k) return; v[k] = e.target.value; synWrong(root, k, ''); changed(); });
  root.addEventListener('click', (e) => { const b = e.target.closest('[data-kind]'); if (!b) return; v[b.dataset.kind] = b.dataset.id; b.parentElement.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); changed(); });
}
// What's wrong with the name or the description, under its field.
function synWrong(root, k, text) { const el = root.querySelector(`[data-wrong="${k}"]`); if (!el) return false; el.textContent = text; if (text) root.querySelector(`#sy-${k}`).focus(); return true; }

// Who can join. The public list isn't there yet, and the last row says so.
function synEntries(entry) {
  const pick = (k, icon, title, text) => `<label class="sy-pick"><input type="radio" name="sy-entry" value="${k}"${entry === k ? ' checked' : ''} />${lineIcon(icon)}<span><b>${title}</b><small>${text}</small></span></label>`;
  return `<div role="radiogroup" aria-label="Who can join">${pick('link', 'lock', 'Friends with the link', 'They join right away. Nobody else can find it.')}${pick('ask', 'door', 'People you say yes to', 'Anyone with the link can ask. You or a co-lead decides.')}</div>
    <div class="sy-pick is-later">${lineIcon('globe')}<span><b>Anyone on Folio <i class="sy-role">Later</i></b><small>A public list opens once there are enough syndicates to choose from.</small></span></div>`;
}

function synSettings() {
  const d = folioDialog('Settings', '<h2 class="mo-h">Settings</h2><div data-set></div><p role="status" class="ck-say"></p>', 'sy-win'), box = d.querySelector('[data-set]'), status = d.querySelector('.ck-say');
  const draw = () => { const s = SYN.get(); if (!s?.people) return d.close(); keepFocus(() => talkPut(box, synSettingsHtml(s))); };
  const act = async (name, args, done) => { status.textContent = ''; const { error } = await SYN.act(name, args); if (!d.isConnected) return; box.was = ''; draw(); status.textContent = error ? SYN.why(error) : done; };
  draw();
  d.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.name === 'sy-entry') return act('syndicate_edit', { p_entry: t.value }, t.value === 'ask' ? 'From now on, people ask first.' : 'Friends with the link can join right away.');
    if (t.dataset.set === 'list') return act('syndicate_edit', { p_list: t.checked }, t.checked ? 'Noted. Folio asks you again before anything is listed.' : 'Okay, not on the list.');
    if (t.dataset.set !== 'push') return;
    const on = t.checked, wrong = on ? await window.folioPush.forRecap() : ''; if (!d.isConnected) return;
    if (wrong) { t.checked = false; status.textContent = wrong; return; }
    return act('syndicate_share', { p_what: 'push', p_on: on }, on ? 'You’ll hear about new messages on this device.' : 'No more notifications from the chat.');
  });
  d.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-do]'), what = b?.dataset.do; if (!what) return;
    if (what === 'allow') return act('syndicate_allow', { p_name: b.dataset.u }, `@${b.dataset.u} can join with the link again.`);
    d.close();
    if (what === 'edit') return synEdit();
    if (what === 'hand') return synHandPick();
    if (!await window.folioAsk({ title: 'Make a new link?', body: '<p>The old one stops working right away, also for friends who haven’t used it yet. Everyone who’s in stays in.</p>', confirm: 'Make a new link' })) return;
    const { error } = await SYN.act('syndicate_new_link'); if (error) return synFailed(error); synInvite();
  });
}
function synSettingsHtml(s) {
  const row = (act, icon, title, text) => `<button type="button" data-do="${act}" class="is-plain">${lineIcon(icon)}<span><b>${title}</b><small>${text}</small></span></button>`, flip = (k, on, title, text) => `<label class="sy-set"><span><b>${title}</b><small>${text}</small></span><input type="checkbox" role="switch" data-set="${k}"${on ? ' checked' : ''} class="fx-switch" /></label>`;
  return `<div class="sy-sets">${flip('push', s.push, 'Notify me about new messages', 'At most once an hour, without the text')}</div>
    ${SYN.leads() ? `<div class="rows">${row('edit', 'pen', 'Name, description and crest', 'How it looks to everyone')}${row('link', 'link', 'Make a new link', 'The old one stops working')}${s.role === 'founder' && s.people.length > 1 ? row('hand', 'flag', 'Hand the syndicate over', 'Someone else becomes the founder') : ''}</div>
      <h3>Who can join</h3>${synEntries(s.entry)}<div class="sy-sets">${flip('list', s.list, 'I’d want ours on the public list', 'Folio asks you again before anything is listed')}</div>
      ${s.removed?.length ? `<h3>Removed</h3><p class="sy-fine">They can’t come back with the link until you allow it.</p><ul class="sy-gone">${s.removed.map(u => `<li><span>@${escapeHtml(u)}</span><button type="button" data-do="allow" data-u="${escapeHtml(u)}" class="btn">Allow</button></li>`).join('')}</ul>` : ''}` : ''}`;
}

// The name, the description and the crest. While there are more people than there's room for, a new crest has to wait.
function synEdit() {
  const s = SYN.get(), locked = s.people.length > s.room, v = { name: s.name, bio: s.bio || '', symbol: s.symbol, shape: s.shape, color: s.color };
  const d = folioDialog('Name, description and crest', `<h2 class="mo-h">Name, description and crest</h2><div class="sy-preview" data-look></div><form>${synFields(v, locked)}${locked ? '<p class="sy-fine">A new crest has to wait until the founder has Pro.</p>' : ''}<p role="alert" class="ck-say" data-wrong="all"></p><div class="mo-acts"><button type="submit" class="btn btn-main btn-md">Save</button></div></form>`, 'sy-win'), look = () => talkPut(d.querySelector('[data-look]'), synLook(v));
  look(); synFieldsOn(d, v, look);
  d.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault(); const but = d.querySelector('[type="submit"]'), name = v.name.trim();
    if (name.length < 2) return synWrong(d, 'name', 'A name has 2 to 24 characters.');
    but.disabled = true; synWrong(d, 'name', ''); synWrong(d, 'bio', ''); d.querySelector('[data-wrong="all"]').textContent = '';
    const { error } = await SYN.act('syndicate_edit', { p_name: name, p_bio: v.bio.trim(), ...(locked ? {} : { p_symbol: v.symbol, p_shape: v.shape, p_color: v.color }) });
    if (!d.isConnected) return; but.disabled = false;
    if (error) { if (!['name', 'bio'].includes(error.message) || !synWrong(d, error.message, SYN.why(error))) d.querySelector('[data-wrong="all"]').textContent = SYN.why(error); return; }
    d.close(); window.showToast('Saved.', 'success');
  });
}
// What it looks like so far. The fine print is right under the description they're writing, so it isn't here too.
const synLook = (v) => `${crestHtml(v)}<b>${escapeHtml(v.name.trim() || 'Your syndicate')}</b>${v.bio.trim() && `<p>${escapeHtml(v.bio.trim())}</p>`}`;

// Who leads from now on.
function synHandPick() {
  const s = SYN.get(), rest = s.people.filter(p => !p.me).sort((a, b) => Boolean(b.pro) - Boolean(a.pro));
  const d = folioDialog('Hand the syndicate over', `<h2 class="mo-h">Hand the syndicate over</h2><p class="mo-p">They become the founder, and you stay as a co-lead.${s.room === 5 && rest.some(p => p.pro) ? ' If they have Pro, there’s room for 50.' : ''}</p><div class="rows">${rest.map(p => `<button type="button" data-to="${escapeHtml(p.u)}" class="is-plain">${synFace(p.u, 'fd-pic')}<span><b>${synWho(p)}</b><small>${[p.role === 'member' ? '' : SYN_ROLES[p.role][0], p.pro ? 'Has Pro' : ''].filter(Boolean).join(', ') || synJoined(s, p)}</small></span></button>`).join('')}</div>`, 'sy-win');
  d.addEventListener('click', (e) => { const u = e.target.closest('[data-to]')?.dataset.to; if (u) { d.close(); synHandTo(u); } });
}

// ---- The founder's Pro has ended ----
// Everyone and everything stays. Only new people and a new crest wait, while there are more people than there's room for.
const SYN_ENDED = 'folio_syndicate_ended', synEnded = (s) => s.people.length > s.room;
function synKnows() { try { return localStorage.getItem(SYN_ENDED) === SYN.get().made; } catch { return false; } }   // they've seen it, on this device
function synEndedWindow() {
  const s = SYN.get(), next = s.people.filter(p => !p.me && p.pro).sort((a, b) => Boolean(b.role === 'lead') - Boolean(a.role === 'lead'))[0], li = (icon, text, on) => `<li${on ? ' class="is-on"' : ''}>${lineIcon(icon)}${text}</li>`;
  const d = folioDialog('Your Pro has ended', `<div class="sy-crest">${crestHtml(s)}</div><h2 class="mo-h">Your Pro has ended. Your syndicate carries on.</h2><p class="mo-p">All ${synPeople(s.people.length)} stay, and nothing is deleted.</p>
    <h3>Keeps working</h3><ul class="sy-marks">${li('check', 'Chat, board and watchlist', true)}${li('check', 'Its crest, name and roles', true)}</ul>
    <h3>Waits until you or whoever leads it has Pro</h3><ul class="sy-marks">${li('lock', 'Letting new people in')}${li('lock', 'A new crest')}</ul>
    <div class="mo-acts is-tall">${next ? `<button type="button" data-do="hand" class="btn btn-main btn-md">Hand it to ${synWho(next)}, who has Pro</button>` : '<button type="button" data-page="membership" data-mo-close class="btn btn-main btn-md">See Pro</button>'}<button type="button" data-mo-close class="btn btn-md">Keep it as it is</button></div>`, 'sy-win');
  d.addEventListener('close', () => { try { localStorage.setItem(SYN_ENDED, s.made); } catch { /* storage is off */ } if (state.activeTab === 'syndicate') renderSyndicate(); });
  d.addEventListener('click', (e) => { if (e.target.closest('[data-do="hand"]')) { d.close(); synHandTo(next.u); } });
}
