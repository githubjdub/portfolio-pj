// ---- Starting one: the name and the crest, who can join, and the house rules ----
// What they picked stays while this page is open, also when they look at something else in between.
const synNew = { step: 1, name: '', bio: '', symbol: 'mug', shape: 'shield', color: 'emerald', entry: 'link', busy: false }, SYN_STEPS = 3;

function drawSynStart(box) {
  const ready = SYN.get().ready, key = ready === 'ok' ? `start ${synNew.step}` : `start ${ready}`;
  if (box.dataset.html === key) return;
  const moved = box.dataset.html?.startsWith('start '); box.dataset.html = key;
  if (ready !== 'ok') { box.innerHTML = synBlank(fooPic('friends'), 'One thing first', window.folioDM.gateHtml(ready)); return; }
  const step = { 1: synStepLook, 2: synStepWho, 3: synStepRules }[synNew.step];
  box.innerHTML = `<form class="sy-flow"><header><button type="button" data-syn="start-back" class="round-btn" aria-label="Back">${lineIcon('back')}</button><h1 tabindex="-1">Start a syndicate</h1><span>${synNew.step} of ${SYN_STEPS}</span></header>
    <div class="sy-body">${step()}</div><footer><p role="alert" class="ck-say" data-wrong="all"></p><button type="submit" class="btn btn-main">${synNew.step === SYN_STEPS ? 'Agree and start' : 'Next'}</button></footer></form>`;
  const form = box.firstChild, look = () => { const el = form.querySelector('[data-look]'); if (el) talkPut(el, synLook(synNew)); };
  look(); synFieldsOn(form, synNew, look);
  form.addEventListener('change', (e) => { if (e.target.name === 'sy-entry') synNew.entry = e.target.value; });
  form.addEventListener('submit', (e) => { e.preventDefault(); synStartNext(form); });
  if (moved) { window.scrollTo({ top: 0, behavior: 'instant' }); form.querySelector('h1').focus({ preventScroll: true }); }
}
const synStepLook = () => `<div class="sy-preview" data-look></div>${synFields(synNew)}`;
const synStepWho = () => `<h2>Who can join?</h2><p class="sy-p">You can change this at any time.</p>${synEntries(synNew.entry)}`;
const synStepRules = () => `<h2>Three house rules</h2><p class="sy-p">Everyone agrees to them before they join.</p>${synList(SYN_RULES)}<p class="sy-fine">Someone breaking a rule? Report it, and the Folio team takes a look. A syndicate that breaks them gets closed.</p>`;

const synToStep = (n) => { synNew.step = n; renderSyndicate(); };
function synStartBack() { if (synNew.step > 1) return synToStep(synNew.step - 1); if (history.state?.n > 0) history.back(); else SYN.go('chat', { push: false }); }
async function synStartNext(form) {
  if (synNew.busy) return;
  if (synNew.step === 1 && synNew.name.trim().length < 2) return synWrong(form, 'name', 'Give it a name of 2 to 24 characters.');
  if (synNew.step < SYN_STEPS) return synToStep(synNew.step + 1);
  const but = form.querySelector('[type="submit"]'), say = form.querySelector('[data-wrong="all"]');
  synNew.busy = but.disabled = true; say.textContent = '';
  const { error } = await SYN.act('syndicate_start', { p_name: synNew.name.trim(), p_symbol: synNew.symbol, p_shape: synNew.shape, p_color: synNew.color, p_entry: synNew.entry, p_bio: synNew.bio.trim(), p_agree: true });
  synNew.busy = but.disabled = false;
  if (error) {   // about a word in the name or the description: back to where those are
    if (!['name', 'bio'].includes(error.message)) return void (say.textContent = SYN.why(error));
    synToStep(1); return synWrong(synEl('syndicate'), error.message, SYN.why(error));
  }
  Object.assign(synNew, { step: 1, name: '', bio: '' });
  if (state.activeTab === 'syndicate') { SYN.go('chat', { push: false }); synInvite(true); }
}
