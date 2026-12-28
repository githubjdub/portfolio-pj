// ---- The card that asks whether they'd like to be shown around ----
// It sits in the corner and nothing waits for it. "Not now" puts it away for the day.
const TOUR_ASKS = {
  ask: ['Want me to show you around?', 'A quick look at this page now, and at the others when you first open them. You can skip any time.'],
  back: ['Welcome back!', 'It’s been a while. Want a quick look at where everything is?']
};
function tourOffer(kind, answer) {
  const el = document.createElement('section'), [title, text] = TOUR_ASKS[kind];
  el.className = 'gt-ask'; el.setAttribute('aria-label', 'A tour of Folio');
  el.innerHTML = `<img src="avatar/poses/${kind === 'back' ? 'cheer' : 'ask'}.webp?v=17" alt="" width="420" height="412" /><div class="gt-say"><div role="status"></div>
    <div class="gt-acts"><button type="button" data-ask="no" class="btn btn-md">Not now</button><button type="button" data-ask="yes" class="btn btn-go btn-md">Show me around</button></div></div>`;
  document.body.append(el); setTimeout(() => { el.querySelector('[role="status"]').innerHTML = `<h2>${title}</h2><p>${text}</p>`; el.classList.add('is-in'); }, 60);   // written into a part that's already there, so it's read out
  const close = () => { el.classList.add('is-out'); setTimeout(() => el.remove(), 220); };
  el.addEventListener('click', (e) => { const b = e.target.closest('[data-ask]'); if (!b) return; close(); answer(b.dataset.ask === 'yes'); });
  return { close };
}
