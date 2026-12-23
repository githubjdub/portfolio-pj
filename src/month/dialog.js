// ---- The window the year card and the check-in open in. The page stays where it was behind it. ----
function monthDialog(label, html, cls = '') {
  const d = document.createElement('dialog'); d.className = `mo ${cls}`; d.setAttribute('aria-label', label);
  d.innerHTML = `<button type="button" data-mo-close aria-label="Close" class="mo-x"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg></button><div class="mo-in">${html}</div>`;
  const shut = () => d.close(); window.addEventListener('hashchange', shut);
  d.addEventListener('close', () => { window.removeEventListener('hashchange', shut); d.remove(); });
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-mo-close]')) d.close(); });
  document.body.appendChild(d); d.showModal();
  return d;
}
